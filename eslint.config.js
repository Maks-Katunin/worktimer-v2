import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dist-auth/**',
      'dist-preview/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'test-results-auth/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['pwa/offline-worker.js'], languageOptions: { globals: globals.serviceworker } },
  { files: ['pwa/recover.js'], languageOptions: { globals: globals.browser } },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
);
