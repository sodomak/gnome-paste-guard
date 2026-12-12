// SPDX-License-Identifier: GPL-2.0-or-later

import {mimeBase} from './mime.js';

export const REDACTED_MARKER = '<REDACTED>';

const PLAIN_TEXT = new Set(['text/plain', 'text', 'string', 'utf8_string']);

function needlesFrom(matches) {
    return [...new Set((matches ?? []).filter(match => typeof match === 'string' && match.length > 0))]
        .sort((left, right) => right.length - left.length);
}

export function redactPasswordManagerTexts(texts) {
    if (!Array.isArray(texts) || texts.length === 0)
        return null;
    if (texts.some(text => typeof text !== 'string'))
        return null;
    if (!texts.some(text => text.length > 0))
        return null;
    return REDACTED_MARKER;
}

export function redactText(text, matches) {
    if (typeof text !== 'string')
        return null;
    const needles = needlesFrom(matches);
    if (needles.length === 0)
        return null;
    let output = text;
    let changed = false;
    for (const needle of needles) {
        if (!output.includes(needle))
            continue;
        output = output.split(needle).join(REDACTED_MARKER);
        changed = true;
    }
    if (!changed || needles.some(needle => output.includes(needle)))
        return null;
    return output;
}

function matchesFromReport(stdout) {
    let parsed;
    try {
        parsed = JSON.parse(stdout);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed))
        return [];
    const matches = [];
    for (const item of parsed) {
        if (item && typeof item.Match === 'string')
            matches.push(item.Match);
    }
    return matches;
}

export function redactTextFromReport(text, stdout) {
    return redactText(text, matchesFromReport(stdout));
}

export function redactOffers(texts, mimes, stdout) {
    if (!Array.isArray(texts) || !Array.isArray(mimes) || texts.length !== mimes.length)
        return null;
    if (texts.some(text => typeof text !== 'string'))
        return null;
    const matches = matchesFromReport(stdout);
    const needles = needlesFrom(matches);
    if (needles.length === 0)
        return null;
    const redacted = texts.map(text => redactText(text, matches) ?? text);
    if (needles.some(needle => redacted.some(text => text.includes(needle))))
        return null;
    if (redacted.every((text, index) => text === texts[index]))
        return null;
    const plainIndex = mimes.findIndex(mime => PLAIN_TEXT.has(mimeBase(mime)));
    return redacted[plainIndex >= 0 ? plainIndex : 0];
}
