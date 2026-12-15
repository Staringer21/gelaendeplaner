import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'playwright-report', 'test-results'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, reactHooks.configs.flat.recommended],
    languageOptions: { ecmaVersion: 2023, globals: globals.browser },
    rules: {
      // Interface methods may ignore parameters; mark them with a leading underscore.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // The domain layer stays pure: no map, UI, state or backend libraries.
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['ol', 'ol/*'], message: 'src/domain must not import OpenLayers.' },
            { group: ['react', 'react-dom', 'react/*'], message: 'src/domain must not import React.' },
            { group: ['@supabase/*', 'zustand', 'zustand/*', 'idb'], message: 'src/domain must stay pure.' },
            { group: ['../store/*', '../map/*', '../ui/*', '../io/*', '../../*'], message: 'src/domain must not depend on outer layers.' },
          ],
        },
      ],
    },
  },
);
