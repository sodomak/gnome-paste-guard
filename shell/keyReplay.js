// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import {buildReplaySteps} from '../shared/replay.js';

export function keyvalFor(name) {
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

export function modifierMask(modifiers) {
    let mask = 0;
    for (const modifier of modifiers ?? []) {
        if (modifier === 'control')
            mask |= Clutter.ModifierType.CONTROL_MASK;
        else if (modifier === 'shift')
            mask |= Clutter.ModifierType.SHIFT_MASK;
        else if (modifier === 'alt')
            mask |= Clutter.ModifierType.MOD1_MASK;
        else if (modifier === 'super')
            mask |= Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.MOD4_MASK;
    }
    return mask;
}

export function queueReplay(device, parsed) {
    if (!device || !parsed)
        return false;
    const steps = buildReplaySteps({
        modifiers: parsed.modifiers,
        key: parsed.key,
        heldModifiers: heldModifiers(),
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
