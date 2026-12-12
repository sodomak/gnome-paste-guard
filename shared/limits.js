// SPDX-License-Identifier: GPL-2.0-or-later

export const TEXT_CAP_BYTES = 256 * 1024;
export const TOTAL_TEXT_CAP_BYTES = 256 * 1024;
export const STDOUT_CAP_BYTES = 1024 * 1024;
export const STDERR_CAP_BYTES = 256 * 1024;
export const CLIPBOARD_TIMEOUT_MS = 2000;
export const TIMEOUT_MIN_SECONDS = 1;
export const TIMEOUT_MAX_SECONDS = 10;
export const TIMEOUT_DEFAULT_SECONDS = 3;
export const SUSPEND_MAX_SECONDS = 4 * 60 * 60;
export const PRLIMIT_AS_BYTES = 3 * 1024 * 1024 * 1024;
export const PRLIMIT_CPU_SECONDS = 15;
export const REPLAY_MODIFIER_POLL_MS = 10;
export const REPLAY_MODIFIER_WAIT_MS = 500;
export const REPLAY_UNBIND_MS = 50;

export function clampTimeoutSeconds(value) {
    const number = Number(value);
    if (!Number.isFinite(number))
        return TIMEOUT_DEFAULT_SECONDS;
    const truncated = Math.trunc(number);
    if (truncated < TIMEOUT_MIN_SECONDS)
        return TIMEOUT_MIN_SECONDS;
    if (truncated > TIMEOUT_MAX_SECONDS)
        return TIMEOUT_MAX_SECONDS;
    return truncated;
}

export function clampSuspendUntil(nowSeconds, requestedUntil) {
    const now = Math.trunc(Number(nowSeconds));
    const requested = Math.trunc(Number(requestedUntil));
    if (!Number.isFinite(now) || !Number.isFinite(requested) || requested <= now)
        return 0;
    const cap = now + SUSPEND_MAX_SECONDS;
    return Math.min(requested, cap);
}
