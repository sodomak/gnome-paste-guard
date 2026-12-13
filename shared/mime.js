// SPDX-License-Identifier: GPL-2.0-or-later

const TEXTUAL_EXACT = new Set([
    'utf8_string',
    'string',
    'text',
    'compound_text',
    'text/unicode',
]);

const NON_TEXT_EXACT = new Set([
    'x-special/gnome-copied-files',
    'inode/directory',
    'application/vnd.portal.filetransfer',
    'x-kde-passwordmanagerhint',
]);

export function mimeBase(original) {
    return String(original).split(';')[0].trim().toLowerCase();
}

export function classifyMime(original) {
    const base = mimeBase(original);
    if (base.startsWith('text/') || TEXTUAL_EXACT.has(base))
        return 'textual';
    if (base.startsWith('image/') || base.startsWith('audio/') || base.startsWith('video/'))
        return 'non-text';
    if (NON_TEXT_EXACT.has(base))
        return 'non-text';
    return 'unknown';
}

export function hasPasswordManagerHint(classification) {
    return (classification?.nonText ?? []).some(mime => mimeBase(mime) === 'x-kde-passwordmanagerhint');
}

export function classifyOffers(mimes) {
    const textual = [];
    const nonText = [];
    const unknown = [];
    for (const original of mimes ?? []) {
        const kind = classifyMime(original);
        if (kind === 'textual')
            textual.push(String(original));
        else if (kind === 'non-text')
            nonText.push(String(original));
        else
            unknown.push(String(original));
    }
    let kind = 'non-text';
    if (textual.length === 0 && nonText.length === 0 && unknown.length === 0)
        kind = 'empty';
    else if (unknown.length > 0 && textual.length === 0)
        kind = 'ambiguous';
    else if (textual.length > 0)
        kind = 'text';
    return {kind, textual, nonText, unknown};
}
