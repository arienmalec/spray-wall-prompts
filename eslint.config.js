// Optional, on-demand lint for the Google JavaScript Style Guide rules CLAUDE.md adopts. Not a dependency and
// not part of CI or deploy.sh. ESLint finds this file itself. Run from the repo root:
//   npx eslint@9 tests.js selftest.js uitest.js
// index.html's script is inline, so extract it into the git-ignored _lint/ folder first:
//   mkdir -p _lint && sed -n '/^<script>$/,/^<\/script>$/p' index.html | sed '1d;$d' > _lint/app.js && npx eslint@9 _lint/app.js
// Core rules only, so no plugins need installing. JSDoc presence isn't checked; review it by hand.
module.exports = [
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        window: 'readonly', document: 'readonly', location: 'readonly', navigator: 'readonly', localStorage: 'readonly',
        globalThis: 'readonly', console: 'readonly', process: 'readonly', require: 'readonly', module: 'writable',
        __dirname: 'readonly', structuredClone: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly',
      },
    },
    rules: {
      'no-var': 'error',
      'prefer-const': 'error',
      'eqeqeq': 'error',
      'max-len': ['warn', { code: 140, ignoreStrings: true, ignoreTemplateLiterals: true, ignoreRegExpLiterals: true }],
      'quotes': ['warn', 'single', { avoidEscape: true, allowTemplateLiterals: false }],
      'semi': ['error', 'always'],
      'indent': ['warn', 2, { SwitchCase: 1 }],
      'no-unused-vars': ['warn', { args: 'none' }],
      'no-undef': 'error',
    },
  },
];
