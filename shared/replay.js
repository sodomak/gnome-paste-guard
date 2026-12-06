// SPDX-License-Identifier: GPL-2.0-or-later

const MODIFIER_KEYS = {
    control: 'Control_L',
    shift: 'Shift_L',
    alt: 'Alt_L',
    super: 'Super_L',
};

export function createPassthrough() {
    let armed = null;
    let dropHandler = false;
    return {
        arm(name) {
            armed = name;
            dropHandler = true;
        },
        clear() {
            armed = null;
            dropHandler = false;
        },
        filter(name) {
            if (armed !== null && armed === name) {
                armed = null;
                return true;
            }
            return false;
        },
        takeHandler() {
            if (!dropHandler)
                return false;
            dropHandler = false;
            return true;
        },
        releaseHandlerDrop() {
            dropHandler = false;
        },
        isArmed() {
            return armed !== null;
        },
    };
}

export function buildReplaySteps({modifiers, key, heldModifiers = []}) {
    const held = new Set(heldModifiers);
    const toPress = modifiers.filter(modifier => !held.has(modifier));
    const steps = [];
    for (const modifier of toPress)
        steps.push({key: MODIFIER_KEYS[modifier], phase: 'press', trigger: false});
    steps.push({key, phase: 'press', trigger: true});
    steps.push({key, phase: 'release', trigger: true});
    for (let index = toPress.length - 1; index >= 0; index--)
        steps.push({key: MODIFIER_KEYS[toPress[index]], phase: 'release', trigger: false});
    return steps;
}

export function triggerPressCount(steps) {
    return steps.filter(step => step.trigger && step.phase === 'press').length;
}
