// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import {buildReplaySteps} from '../shared/replay.js';

function keyvalFor(name) {
    if (typeof name !== 'string' || name.length === 0)
        return null;
    const symbol = Clutter[`KEY_${name}`];
    return typeof symbol === 'number' ? symbol : null;
}

export function heldModifiers() {
    try {
        const pointer = global.get_pointer();
        const mask = Array.isArray(pointer) ? pointer[2] : 0;
        const held = [];
        if (mask & Clutter.ModifierType.CONTROL_MASK)
            held.push('control');
        if (mask & Clutter.ModifierType.SHIFT_MASK)
            held.push('shift');
        if (mask & Clutter.ModifierType.MOD1_MASK)
            held.push('alt');
        if (mask & (Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.MOD4_MASK))
            held.push('super');
        return held;
    } catch {
        return [];
    }
}

export function pasteModifiersReleased() {
    return heldModifiers().every(modifier => modifier === 'shift');
}

export function queueChord(device, chord) {
    if (!device || !Array.isArray(chord?.modifiers) || typeof chord.key !== 'string')
        return false;
    const held = heldModifiers();
    if (held.some(modifier => modifier !== 'shift'))
        return false;
    const steps = buildReplaySteps({
        modifiers: chord.modifiers,
        key: chord.key,
        heldModifiers: held,
    });
    let time = GLib.get_monotonic_time();
    for (const step of steps) {
        const keyval = keyvalFor(step.key);
        if (keyval === null)
            return false;
        const state = step.phase === 'press' ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED;
        try {
            device.notify_keyval(time, keyval, state);
        } catch {
            return false;
        }
        time += 1000;
    }
    return true;
}

export function queuePaste(device) {
    return queueChord(device, {modifiers: ['shift'], key: 'Insert'});
}
