const js = require('@eslint/js');
const globals = require('globals');

// Shared top-level bindings across the classic <script> files in public/js/.
// Defining files use `/* exported ... */` and exclude their own declarations here
// so no-redeclare and no-unused-vars still work normally.
const SPA_GLOBALS = [
  'API', 'App', 'Views',
  '$', '$$', 'el', 'esc', 'toast', 'openModal', 'closeModal', 'modalSubmit', 'cancelBtn',
  'confirmDialog', 'badge', 'fmtDate', 'fmtDateTime', 'fmtMoney', 'todayStr', 'initials',
  'personCell', 'emptyState', 'dataTable', 'barChart', 'lineChart', 'donut', 'icon',
  'fld', 'inp', 'sel', 'formValues', 'statCard', 'sameId',
];

function spaGlobals(definedHere = []) {
  return Object.fromEntries(SPA_GLOBALS.filter((k) => !definedHere.includes(k)).map((k) => [k, 'readonly']));
}

const baseRules = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
  'eqeqeq': ['error', 'smart'],
};

module.exports = [
  {
    ignores: ['node_modules/**', 'data/**', 'uploads/**', 'coverage/**'],
  },
  {
    files: ['server/**/*.js', 'scripts/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: { ...baseRules, 'no-console': 'off' },
  },
  {
    files: ['public/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: { ...globals.browser },
    },
    rules: baseRules,
  },
  { files: ['public/js/api.js'], languageOptions: { globals: spaGlobals(SPA_GLOBALS.filter((k) => k !== 'App')) } },
  { files: ['public/js/views.js'], languageOptions: { globals: spaGlobals(['Views', 'fld', 'inp', 'sel', 'formValues', 'statCard', 'sameId']) } },
  { files: ['public/js/views2.js'], languageOptions: { globals: spaGlobals() } },
  { files: ['public/js/app.js'], languageOptions: { globals: spaGlobals(['App']) } },
];
