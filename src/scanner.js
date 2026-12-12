// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {buildScanCommand, minimalEnvironment} from '../shared/command.js';
import {
    PRLIMIT_AS_BYTES,
    PRLIMIT_CPU_SECONDS,
    STDERR_CAP_BYTES,
    STDOUT_CAP_BYTES,
    TEXT_CAP_BYTES,
    TOTAL_TEXT_CAP_BYTES,
    clampTimeoutSeconds,
} from '../shared/limits.js';
import {redactOffers, redactTextFromReport} from '../shared/redact.js';
import {interpretReport} from '../shared/report.js';
import {syntheticPrivateKeySample} from '../shared/samples.js';

function failure(reason) {
    return {class: 'failure', reason, ruleIds: [], redactedText: null};
}

function concatChunks(chunks, total) {
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.length;
    }
    return out;
}

function readLimited(stream, cap) {
    return new Promise(resolve => {
        const chunks = [];
        let total = 0;
        const step = () => {
            stream.read_bytes_async(8192, GLib.PRIORITY_DEFAULT, null, (source, result) => {
                let slice;
                try {
                    slice = source.read_bytes_finish(result);
                } catch {
                    resolve({ok: false, data: null, truncated: false});
                    return;
                }
                const size = slice.get_size();
                if (size === 0) {
                    resolve({ok: true, data: concatChunks(chunks, total), truncated: false});
                    return;
                }
                if (total + size > cap) {
                    resolve({ok: false, data: null, truncated: true});
                    return;
                }
                chunks.push(new Uint8Array(slice.get_data()));
                total += size;
                step();
            });
        };
        step();
    });
}

function writeAll(stream, data) {
    return new Promise(resolve => {
        let offset = 0;
        const step = () => {
            if (offset >= data.length) {
                try {
                    stream.close(null);
                } catch {
                    resolve(false);
                    return;
                }
                resolve(true);
                return;
            }
            const slice = GLib.Bytes.new(new Uint8Array(data.subarray(offset)));
            stream.write_bytes_async(slice, GLib.PRIORITY_DEFAULT, null, (source, result) => {
                try {
                    const written = source.write_bytes_finish(result);
                    if (written <= 0) {
                        resolve(false);
                        return;
                    }
                    offset += written;
                    step();
                } catch {
                    resolve(false);
                }
            });
        };
        step();
    });
}

function removeDirectory(directory) {
    if (!directory)
        return;
    try {
        Gio.File.new_for_path(directory).delete(null);
    } catch {
        // An empty private directory holds no clipboard data.
    }
}

function processAlive(pid) {
    return Gio.File.new_for_path(`/proc/${pid}`).query_exists(null);
}

const activeSubprocesses = new Set();

export function forceExitScans() {
    for (const subprocess of activeSubprocesses) {
        try {
            subprocess.force_exit();
        } catch {
            // The child has already exited.
        }
    }
}

function closeQuietly(stream) {
    if (!stream)
        return;
    try {
        stream.close(null);
    } catch {
        // The pipe is already closed.
    }
}

export function scanBytes(bytes, options = {}) {
    const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
    if (input.byteLength > TEXT_CAP_BYTES)
        return Promise.resolve(failure('oversized-offer'));

    const timeoutSeconds = clampTimeoutSeconds(options.timeoutSeconds);
    const binary = options.binaryPath ?? GLib.find_program_in_path('gitleaks');
    if (!options.argv && !binary)
        return Promise.resolve(failure('missing-binary'));

    const prlimit = options.prlimitPath ?? GLib.find_program_in_path('prlimit');
    if (!prlimit)
        return Promise.resolve(failure('prlimit-unavailable'));

    const argv = options.argv ?? buildScanCommand(binary, timeoutSeconds);
    return runLimited(input, argv, prlimit, timeoutSeconds, options);
}

function runLimited(input, argv, prlimit, timeoutSeconds, options) {
    return new Promise(resolve => {
        let directory;
        try {
            directory = GLib.dir_make_tmp('paste-guard-XXXXXX');
        } catch {
            resolve(failure('workdir-failed'));
            return;
        }

        const flags = Gio.SubprocessFlags.STDIN_PIPE |
            Gio.SubprocessFlags.STDOUT_PIPE |
            Gio.SubprocessFlags.STDERR_PIPE;
        const launcher = Gio.SubprocessLauncher.new(flags);
        launcher.set_cwd(directory);
        launcher.set_environ(minimalEnvironment(directory));

        let subprocess;
        try {
            subprocess = launcher.spawnv(argv);
        } catch {
            removeDirectory(directory);
            resolve(failure('spawn-failed'));
            return;
        }
        activeSubprocesses.add(subprocess);

        let settled = false;
        let timeoutId = 0;
        let timedOut = false;
        let prlimitFailed = false;
        let limitSettled = false;
        let pendingResult = null;
        let stdin = null;
        let stdout = null;
        let stderr = null;
        const finish = result => {
            if (settled)
                return;
            settled = true;
            if (timeoutId) {
                GLib.Source.remove(timeoutId);
                timeoutId = 0;
            }
            activeSubprocesses.delete(subprocess);
            closeQuietly(stdin);
            closeQuietly(stdout);
            closeQuietly(stderr);
            removeDirectory(directory);
            resolve(result);
        };
        const kill = () => {
            try {
                subprocess.force_exit();
            } catch {
                // The child has already exited.
            }
        };

        const timeoutMs = Math.max(1, Math.trunc(options.timeoutMs ?? (timeoutSeconds * 1000)));
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
            timeoutId = 0;
            timedOut = true;
            kill();
            return GLib.SOURCE_REMOVE;
        });

        const pid = subprocess.get_identifier();
        try {
            const limiter = Gio.Subprocess.new(
                [
                    prlimit,
                    `--pid=${pid}`,
                    `--as=${PRLIMIT_AS_BYTES}`,
                    `--cpu=${PRLIMIT_CPU_SECONDS}`,
                ],
                Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
            limiter.wait_check_async(null, (source, result) => {
                let limitOk = false;
                try {
                    limitOk = source.wait_check_finish(result);
                } catch {
                    limitOk = false;
                }
                if (!limitOk && processAlive(pid)) {
                    prlimitFailed = true;
                    kill();
                }
                limitSettled = true;
                if (pendingResult && !settled) {
                    const result = prlimitFailed ? failure('prlimit-failed') : pendingResult;
                    pendingResult = null;
                    finish(result);
                }
            });
        } catch {
            prlimitFailed = true;
            limitSettled = true;
            kill();
        }

        stdin = subprocess.get_stdin_pipe();
        stdout = subprocess.get_stdout_pipe();
        stderr = subprocess.get_stderr_pipe();
        // A leading newline keeps Gitleaks 8.30.1 from treating a later chunk of a
        // long first line as a binary file. See Gitleaks issue 2328.
        // The newline is not part of the clipboard and is not pasted.
        const prefixed = new Uint8Array(input.length + 1);
        prefixed[0] = 0x0a;
        prefixed.set(input, 1);
        writeAll(stdin, prefixed).then(wrote => {
            if (!wrote) {
                kill();
                finish(failure('stdin-failed'));
            }
        });

        Promise.all([
            readLimited(stdout, STDOUT_CAP_BYTES),
            readLimited(stderr, STDERR_CAP_BYTES),
        ]).then(([out, err]) => {
            if (timedOut) {
                finish(failure('timeout'));
                return;
            }
            if (prlimitFailed) {
                kill();
                finish(failure('prlimit-failed'));
                return;
            }
            if (out.truncated || err.truncated) {
                kill();
                finish(failure('truncated-output'));
                return;
            }
            if (!out.ok) {
                kill();
                finish(failure('output-failed'));
                return;
            }
            subprocess.wait_async(null, (source, result) => {
                let exitCode = -1;
                let killed = false;
                try {
                    source.wait_finish(result);
                    if (source.get_if_signaled())
                        killed = true;
                    else if (source.get_if_exited())
                        exitCode = source.get_exit_status();
                } catch {
                    killed = true;
                }
                if (timedOut) {
                    finish(failure('timeout'));
                    return;
                }
                if (prlimitFailed) {
                    finish(failure('prlimit-failed'));
                    return;
                }
                let text;
                try {
                    text = new TextDecoder('utf-8', {fatal: true}).decode(out.data ?? new Uint8Array());
                } catch {
                    finish(failure('malformed-output'));
                    return;
                }
                const report = interpretReport({
                    exitCode,
                    stdout: text,
                    killed,
                    truncated: false,
                });
                let redactedText = null;
                if (report.class === 'detection') {
                    try {
                        redactedText = typeof options.redactReport === 'function'
                            ? options.redactReport(text)
                            : redactTextFromReport(
                                new TextDecoder('utf-8', {fatal: true}).decode(input),
                                text);
                    } catch {
                        redactedText = null;
                    }
                }
                const completed = {...report, redactedText};
                if (!limitSettled) {
                    pendingResult = completed;
                    return;
                }
                finish(prlimitFailed ? failure('prlimit-failed') : completed);
            });
        }).catch(() => {
            kill();
            finish(failure('output-failed'));
        });
    });
}

export function scanParts(parts, options = {}) {
    let total = 0;
    const pieces = [];
    const texts = [];
    const mimes = [];
    let decoded = true;
    for (const part of parts) {
        const bytes = part.bytes instanceof Uint8Array ? part.bytes : new Uint8Array();
        total += bytes.byteLength;
        if (bytes.byteLength > TEXT_CAP_BYTES || total > TOTAL_TEXT_CAP_BYTES)
            return Promise.resolve(failure('oversized-offer'));
        if (pieces.length > 0) {
            total += 1;
            if (total > TOTAL_TEXT_CAP_BYTES)
                return Promise.resolve(failure('oversized-offer'));
            pieces.push(new Uint8Array([0x0a]));
        }
        pieces.push(bytes);
        mimes.push(part.mime);
        try {
            texts.push(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
        } catch {
            decoded = false;
            texts.push(null);
        }
    }
    return scanBytes(concatChunks(pieces, pieces.reduce((sum, piece) => sum + piece.length, 0)), {
        ...options,
        redactReport: decoded ? stdout => redactOffers(texts, mimes, stdout) : () => null,
    });
}

export function runScannerSelfTest(options = {}) {
    const sample = new TextEncoder().encode(syntheticPrivateKeySample());
    return scanBytes(sample, options).then(result => ({
        passed: result.class === 'detection' && result.ruleIds.includes('private-key'),
        reason: result.reason,
    }));
}
