// SPDX-License-Identifier: GPL-2.0-or-later

export function describeStatus({enabled, suspended, scanner, shortcuts}) {
    if (!enabled)
        return {state: 'disabled', reason: 'disabled'};
    if (suspended)
        return {state: 'suspended', reason: 'suspended'};
    if (scanner !== 'passed') {
        return {
            state: 'unavailable',
            reason: scanner === 'failed' ? 'scanner-failed' : 'scanner-pending',
        };
    }
    const configured = (shortcuts ?? []).filter(shortcut => shortcut.configured);
    if (configured.length === 0)
        return {state: 'not-configured', reason: 'not-configured'};
    if (configured.some(shortcut => shortcut.conflict))
        return {state: 'degraded', reason: 'shortcut-conflict'};
    if (configured.some(shortcut => !shortcut.registered))
        return {state: 'degraded', reason: 'shortcut-failed'};
    if (configured.some(shortcut => !shortcut.verified))
        return {state: 'degraded', reason: 'shortcut-unverified'};
    return {state: 'operational', reason: 'ready'};
}

export function isOperational(status) {
    return status.state === 'operational';
}
