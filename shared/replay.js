// SPDX-License-Identifier: GPL-2.0-or-later

const MODIFIER_KEYS = {
    control: 'Control_L',
    shift: 'Shift_L',
    alt: 'Alt_L',
    super: 'Super_L',
};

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

export function deliveryPlan(parsed) {
    if (!parsed || !Array.isArray(parsed.modifiers) || parsed.modifiers.length === 0 || typeof parsed.key !== 'string' || parsed.key.length === 0)
        return null;
    const plainPaste = parsed.key === 'v' &&
        parsed.modifiers.length === 1 &&
        parsed.modifiers[0] === 'control';
    if (plainPaste)
        return {mode: 'insert', modifiers: ['shift'], key: 'Insert'};
    return {mode: 'trigger', modifiers: parsed.modifiers.slice(), key: parsed.key};
}
