// SPDX-License-Identifier: GPL-2.0-or-later

import {clampTimeoutSeconds} from './limits.js';

export function buildScanArgv(timeoutSeconds) {
    const timeout = clampTimeoutSeconds(timeoutSeconds);
    return [
        'stdin',
        '--no-banner',
        '--no-color',
        '--log-level', 'error',
        '--redact=100',
        '--ignore-gitleaks-allow',
        '--report-format', 'json',
        '--report-path', '-',
        '--exit-code', '1',
        '--timeout', String(timeout),
        '--max-archive-depth', '0',
    ];
}

export function buildScanCommand(binaryPath, timeoutSeconds) {
    return [binaryPath, ...buildScanArgv(timeoutSeconds)];
}

export function commandContainsPayload(argv, payload) {
    const joined = argv.join('\0');
    return joined.includes(payload);
}

export function minimalEnvironment(homeDirectory) {
    return [
        'PATH=/usr/bin:/bin',
        'LANG=C.UTF-8',
        'LC_ALL=C.UTF-8',
        'GOMAXPROCS=2',
        `HOME=${homeDirectory}`,
        `TMPDIR=${homeDirectory}`,
    ];
}
