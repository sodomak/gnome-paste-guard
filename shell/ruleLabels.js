// SPDX-License-Identifier: GPL-2.0-or-later

const SAFE_RULE_ID = /^[A-Za-z0-9_.-]{1,80}$/;

export function describeRules(ruleIds) {
    const safe = [];
    for (const ruleId of ruleIds ?? []) {
        if (typeof ruleId === 'string' && SAFE_RULE_ID.test(ruleId) && !safe.includes(ruleId))
            safe.push(ruleId);
    }
    return safe;
}
