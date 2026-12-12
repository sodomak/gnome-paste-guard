// SPDX-License-Identifier: GPL-2.0-or-later

import {TEXT_CAP_BYTES, TOTAL_TEXT_CAP_BYTES} from './limits.js';

export function decideInspection({classification, reads}) {
    if (!classification || classification.kind === 'empty' || classification.kind === 'non-text')
        return {action: 'passthrough'};
    if (classification.kind !== 'text')
        return {action: 'fail', reason: 'ambiguous-offer'};

    const parts = [];
    let total = 0;
    for (const mime of classification.textual) {
        const read = (reads ?? []).find(item => item.mime === mime);
        if (!read || !read.ok)
            return {action: 'fail', reason: read?.reason ?? 'unreadable-offer'};
        const size = read.bytes?.byteLength ?? 0;
        if (size > TEXT_CAP_BYTES)
            return {action: 'fail', reason: 'oversized-offer'};
        total += size;
        if (total > TOTAL_TEXT_CAP_BYTES)
            return {action: 'fail', reason: 'oversized-offer'};
        parts.push({mime, bytes: read.bytes});
    }
    return {action: 'scan', parts};
}

export function contextStillValid(start, now) {
    if (!start || !now)
        return false;
    return start.generation === now.generation &&
        start.workspaceIndex === now.workspaceIndex &&
        start.windowId === now.windowId &&
        start.fingerprint === now.fingerprint;
}

export function decideScanResult(scanClass) {
    if (scanClass === 'clean')
        return 'replay';
    if (scanClass === 'detection')
        return 'confirm';
    return 'fail';
}

export function decidePrompt({scanClass, passwordHint}) {
    const scan = decideScanResult(scanClass);
    if (scan === 'fail')
        return 'fail';
    if (scan === 'confirm' || passwordHint)
        return 'confirm';
    return 'replay';
}

export function decideConfirmation({choice, contextOk}) {
    if (!contextOk)
        return 'cancel';
    if (choice === 'replay' || choice === 'redact')
        return choice;
    return 'cancel';
}
