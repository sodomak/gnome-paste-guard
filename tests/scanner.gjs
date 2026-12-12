// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

import {scanBytes, scanParts, runScannerSelfTest} from '../src/scanner.js';
import {REDACTED_MARKER} from '../shared/redact.js';
import {issue2328Fixture, ordinaryTextSample, syntheticPrivateKeySample} from '../shared/samples.js';
import {TEXT_CAP_BYTES} from '../shared/limits.js';

const failures = [];

function check(condition, message) {
    if (!condition)
        failures.push(message);
}

const encoder = new TextEncoder();

async function main() {
    const startedClean = Date.now();
    const clean = await scanBytes(encoder.encode(ordinaryTextSample()), {timeoutSeconds: 5});
    const cleanMs = Date.now() - startedClean;
    check(clean.class === 'clean', `ordinary text was ${clean.class}/${clean.reason}`);
    print(`ordinary-text-scan-ms ${cleanMs}`);

    const sample = syntheticPrivateKeySample();
    const detected = await scanBytes(encoder.encode(sample), {timeoutSeconds: 5});
    check(detected.class === 'detection', `synthetic key was ${detected.class}/${detected.reason}`);
    check(typeof detected.redactedText === 'string', 'synthetic key produced no redacted text');
    check(detected.redactedText?.includes(REDACTED_MARKER) === true, 'redacted text omitted the marker');
    check(detected.redactedText?.includes('OPENSSH') !== true, 'redacted text kept the key header');
    check(!JSON.stringify(detected).includes('OPENSSH'), 'scan result kept the key header');
    check(!JSON.stringify(detected).includes('A'.repeat(40)), 'scan result kept the key body');

    const selfTest = await runScannerSelfTest({timeoutSeconds: 5});
    check(selfTest.passed, `self-test failed: ${selfTest.reason}`);

    const fixture = issue2328Fixture(200000);
    const regression = await scanBytes(encoder.encode(fixture.text), {timeoutSeconds: 8});
    check(regression.class === 'detection', `issue 2328 was ${regression.class}/${regression.reason}`);
    check(regression.ruleIds.includes('github-pat'), 'issue 2328 did not report github-pat');
    check(!JSON.stringify(regression).includes(fixture.token), 'scanner result contained the fixture token');

    const hostileDir = GLib.dir_make_tmp('paste-guard-config-XXXXXX');
    const configPath = `${hostileDir}/weak.toml`;
    Gio.File.new_for_path(configPath).replace_contents(
        'title = "weak"\n[allowlist]\nregexes = [\'\'\'.*\'\'\']\n',
        null,
        false,
        Gio.FileCreateFlags.NONE,
        null);
    GLib.setenv('GITLEAKS_CONFIG', configPath, true);
    const isolated = await runScannerSelfTest({timeoutSeconds: 5});
    GLib.unsetenv('GITLEAKS_CONFIG');
    Gio.File.new_for_path(configPath).delete(null);
    Gio.File.new_for_path(hostileDir).delete(null);
    check(isolated.passed, `hostile parent config changed the result: ${isolated.reason}`);

    const missing = await scanBytes(encoder.encode('hello'), {
        binaryPath: '/does/not/exist/gitleaks',
        timeoutSeconds: 2,
    });
    check(missing.reason === 'spawn-failed' || missing.reason === 'missing-binary',
        `missing binary was ${missing.reason}`);

    const oversized = await scanBytes(new Uint8Array(TEXT_CAP_BYTES + 1));
    check(oversized.reason === 'oversized-offer', `oversized was ${oversized.reason}`);

    const plain = encoder.encode('alpha');
    const html = encoder.encode('<b>alpha</b>');
    const parts = await scanParts([
        {mime: 'text/plain', bytes: plain},
        {mime: 'text/html', bytes: html},
    ], {timeoutSeconds: 5});
    check(parts.class === 'clean', `multipart ordinary text was ${parts.class}/${parts.reason}`);

    const started = Date.now();
    const timed = await scanBytes(new Uint8Array(), {
        argv: ['/usr/bin/sleep', '30'],
        timeoutMs: 500,
        timeoutSeconds: 1,
    });
    const elapsed = Date.now() - started;
    check(timed.reason === 'timeout', `parent watchdog was ${timed.reason}`);
    check(elapsed < 3000, `watchdog took ${elapsed}ms`);

    if (failures.length > 0) {
        for (const message of failures)
            printerr(`FAIL ${message}`);
        return 1;
    }
    print('scanner integration tests passed');
    return 0;
}

const loop = GLib.MainLoop.new(null, false);
let exitCode = 1;
main().then(code => {
    exitCode = code;
    loop.quit();
}).catch(error => {
    printerr(error?.message ?? String(error));
    exitCode = 1;
    loop.quit();
});
loop.run();
// System.exit deadlocks while the main loop is running on this GJS build.
System.exit(exitCode);
