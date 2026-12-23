module.exports = [
  {
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', ecmaVersion: 'latest' },
    rules: Object.fromEntries(
      [
        'no-dupe-keys',
        'no-unreachable',
        'no-duplicate-case',
        'no-const-assign',
        'no-func-assign',
        'no-unsafe-finally',
        'valid-typeof',
        'use-isnan',
        'no-dupe-args',
        'no-async-promise-executor',
        'no-cond-assign',
        'no-unsafe-optional-chaining',
        'no-self-assign',
        'no-sparse-arrays',
        'no-dupe-class-members',
        'no-invalid-regexp',
      ].map((rule) => [rule, 'error']),
    ),
  },
];
