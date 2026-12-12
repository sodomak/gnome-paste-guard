// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import test from 'node:test';

import {buildScanArgv} from '../shared/command.js';
import {REDACTED_MARKER, redactTextFromReport} from '../shared/redact.js';
import {interpretReport} from '../shared/report.js';
import {
    issue2328Fixture,
    ordinaryTextSample,
    syntheticPrivateKeySample,
} from '../shared/samples.js';

function runGitleaks(text, args = [
    'stdin',
    '--no-banner',
    '--no-color',
    '--log-level', 'error',
    '--redact=100',
    '--ignore-gitleaks-allow',
    '--report-format', 'json',
    '--report-path', '-',
    '--exit-code', '1',
    '--max-archive-depth', '0',
]) {
    return new Promise((resolve, reject) => {
        const child = spawn('gitleaks', args, {stdio: ['pipe', 'pipe', 'pipe']});
        const stdout = [];
        const stderr = [];
        child.stdout.on('data', chunk => stdout.push(chunk));
        child.stderr.on('data', chunk => stderr.push(chunk));
        child.on('error', reject);
        child.on('close', code => {
            resolve({
                code,
                stdout: Buffer.concat(stdout).toString('utf8'),
                stderr: Buffer.concat(stderr).toString('utf8'),
            });
        });
        child.stdin.end(text);
    });
}

test('installed gitleaks reports clean text and a synthetic private key differently', async () => {
    const cleanRun = await runGitleaks(ordinaryTextSample());
    const cleanReport = interpretReport({exitCode: cleanRun.code, stdout: cleanRun.stdout});
    assert.equal(cleanReport.class, 'clean');

    const secretRun = await runGitleaks(syntheticPrivateKeySample());
    const secretReport = interpretReport({exitCode: secretRun.code, stdout: secretRun.stdout});
    assert.equal(secretReport.class, 'detection');
    assert.equal(secretReport.ruleIds.includes('private-key'), true);
    assert.equal(secretRun.stdout.includes('OPENSSH'), false);
    assert.equal(secretRun.stderr.length, 0);
});

test('a synthetic private key can be replaced without keeping the match', async () => {
    const sample = syntheticPrivateKeySample();
    const detected = await runGitleaks(`\n${sample}`, buildScanArgv(3));
    const redacted = redactTextFromReport(sample, detected.stdout);
    const report = interpretReport({exitCode: detected.code, stdout: detected.stdout});
    assert.equal(report.class, 'detection');
    assert.equal(typeof redacted, 'string');
    assert.equal(redacted.includes(REDACTED_MARKER), true);
    assert.equal(redacted.includes('OPENSSH'), false);
    assert.equal(redacted.includes('A'.repeat(40)), false);
    assert.equal(JSON.stringify(report).includes('OPENSSH'), false);
});

test('issue 2328 fixture stays a detection when a leading newline is scanned', async () => {
    const fixture = issue2328Fixture(125000);
    const raw = await runGitleaks(fixture.text);
    const rawReport = interpretReport({exitCode: raw.code, stdout: raw.stdout});
    assert.equal(rawReport.class, 'clean');
    assert.equal(raw.stdout.includes(fixture.token), false);

    const guarded = await runGitleaks(`\n${fixture.text}`);
    const guardedReport = interpretReport({exitCode: guarded.code, stdout: guarded.stdout});
    assert.equal(guardedReport.class, 'detection');
    assert.equal(guardedReport.ruleIds.includes('github-pat'), true);
    assert.equal(guarded.stdout.includes(fixture.token), false);
});

test('gitleaks --timeout does not stop a process blocked on open stdin', async () => {
    const child = spawn('gitleaks', [
        'stdin',
        '--timeout', '1',
        '--no-banner',
        '--log-level', 'error',
        '--report-format', 'json',
        '--report-path', '-',
    ], {stdio: ['pipe', 'pipe', 'pipe']});
    await new Promise(resolve => setTimeout(resolve, 1500));
    assert.equal(child.exitCode, null);
    child.kill('SIGKILL');
    await new Promise(resolve => child.on('close', resolve));
});
