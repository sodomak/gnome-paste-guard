// SPDX-License-Identifier: GPL-2.0-or-later

const MODIFIER_NAMES = {
    control: 'control',
    ctrl: 'control',
    ctl: 'control',
    primary: 'control',
    shift: 'shift',
    alt: 'alt',
    mod1: 'alt',
    super: 'super',
    mod4: 'super',
};

const NAMED_KEYS = new Set([
    'Return', 'KP_Enter', 'ISO_Enter', 'BackSpace', 'Delete', 'Insert', 'Tab',
    'space', 'Up', 'Down', 'Left', 'Right', 'Home', 'End', 'Page_Up', 'Page_Down',
    'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
]);

export const REPLAY_ACCELERATOR = '<Shift>Insert';

export function parseAccelerator(accelerator) {
    if (typeof accelerator !== 'string')
        return null;
    const trimmed = accelerator.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'disabled')
        return null;
    if (/[\0\r\n]/.test(trimmed))
        return null;

    const modifiers = [];
    let rest = trimmed;
    const pattern = /^<([^>]+)>/;
    while (pattern.test(rest)) {
        const match = pattern.exec(rest);
        const name = MODIFIER_NAMES[match[1].toLowerCase()];
        if (!name || modifiers.includes(name))
            return null;
        modifiers.push(name);
        rest = rest.slice(match[0].length);
    }
    if (modifiers.length === 0 || rest.length === 0)
        return null;
    if (rest.length === 1) {
        return {modifiers, key: rest.toLowerCase()};
    }
    if (!NAMED_KEYS.has(rest))
        return null;
    return {modifiers, key: rest};
}

export function acceleratorsConflict(left, right) {
    if (!left || !right)
        return false;
    return left.trim().toLowerCase() === right.trim().toLowerCase();
}

export function acceleratorsEquivalent(left, right) {
    if (acceleratorsConflict(left, right))
        return true;
    const first = parseAccelerator(left);
    const second = parseAccelerator(right);
    if (!first || !second || first.key !== second.key)
        return false;
    if (first.modifiers.length !== second.modifiers.length)
        return false;
    return first.modifiers.every(modifier => second.modifiers.includes(modifier));
}

export function isReservedReplayAccelerator(accelerator) {
    return acceleratorsEquivalent(accelerator, REPLAY_ACCELERATOR);
}
