export default [
    {
        ignores: [
            'node_modules/**',
            'dist/**',
            'packaging/**',
            'COPYING',
        ],
    },
    {
        files: ['**/*.js', '**/*.gjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                console: 'readonly',
                global: 'readonly',
                Buffer: 'readonly',
                setTimeout: 'readonly',
                TextEncoder: 'readonly',
                TextDecoder: 'readonly',
                print: 'readonly',
                printerr: 'readonly',
            },
        },
        rules: {
            'eqeqeq': ['error', 'always'],
            'no-undef': 'error',
            'no-unused-vars': ['error', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
            }],
            'no-console': ['error', {allow: ['warn']}],
        },
    },
];
