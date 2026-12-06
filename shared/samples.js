// SPDX-License-Identifier: GPL-2.0-or-later

export function syntheticPrivateKeySample() {
    const begin = ['-----', 'BEGIN ', 'OPENSSH ', 'PRIVATE ', 'KEY', '-----'].join('');
    const end = ['-----', 'END ', 'OPENSSH ', 'PRIVATE ', 'KEY', '-----'].join('');
    return `${begin}\n${'A'.repeat(80)}\n${end}\n`;
}

export function syntheticGithubPat() {
    const parts = ['a9F3', 'kL2m', 'Q8wE', 'rT6y', 'U1iO', 'pA4s', 'D7fG', 'hJ5k', 'ZxCv'];
    return `ghp_${parts.join('').slice(0, 36)}`;
}

export function issue2328Fixture(prefixLength) {
    const token = syntheticGithubPat();
    return {
        token,
        text: `${'a'.repeat(prefixLength)}MZ token=${token}\n`,
    };
}

export function ordinaryTextSample() {
    return 'The quick brown fox jumps over the lazy dog.\n';
}
