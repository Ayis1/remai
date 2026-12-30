// What the linter looks for in the plain JavaScript: mistakes, not style. Prettier does the style.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'dist/', 'dist-test/', 'out/', 'storybook-static/', 'app/', 'stories/', '.storybook/', 'work-copy/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-control-regex': 'off',
      'no-misleading-character-class': 'off'
    }
  },
  { files: ['**/*.mjs', 'vite.config.mts'], languageOptions: { sourceType: 'module' } },
  {
    files: ['tests/**', 'preload.js', 'reader.js', 'lib/**', 'tools/**'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  },
  { files: ['tests/**'], rules: { 'no-undef': 'off', 'no-global-assign': 'off', 'no-unused-vars': 'off', 'preserve-caught-error': 'off' } },
  { rules: { 'preserve-caught-error': 'off', 'no-regex-spaces': 'off', 'no-useless-assignment': 'off' } }
];
