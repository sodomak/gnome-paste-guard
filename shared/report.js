// SPDX-License-Identifier: GPL-2.0-or-later

const SAFE_RULE_ID = /^[A-Za-z0-9_.-]{1,80}$/;

function safeRuleIds(findings) {
    const ids = [];
    for (const item of findings) {
        const ruleId = item && typeof item.RuleID === 'string' ? item.RuleID : '';
        if (SAFE_RULE_ID.test(ruleId) && !ids.includes(ruleId))
            ids.push(ruleId);
    }
    return ids;
}

export function interpretReport({exitCode, stdout, killed = false, truncated = false}) {
    if (killed)
        return {class: 'failure', reason: 'killed', ruleIds: []};
    if (truncated)
        return {class: 'failure', reason: 'truncated-output', ruleIds: []};
    if (typeof stdout !== 'string' || stdout.trim() === '')
        return {class: 'failure', reason: 'empty-output', ruleIds: []};

    let parsed;
    try {
        parsed = JSON.parse(stdout);
    } catch {
        return {class: 'failure', reason: 'malformed-output', ruleIds: []};
    }
    if (!Array.isArray(parsed))
        return {class: 'failure', reason: 'malformed-output', ruleIds: []};
    if (parsed.length > 0) {
        return {
            class: 'detection',
            reason: 'findings',
            ruleIds: safeRuleIds(parsed),
        };
    }
    if (exitCode === 0)
        return {class: 'clean', reason: 'no-findings', ruleIds: []};
    return {class: 'failure', reason: 'ambiguous-exit', ruleIds: []};
}
