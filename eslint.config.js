// SPDX-License-Identifier: AGPL-3.0-or-later
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-app/**',
      '**/node_modules/**',
      'coverage/**',
      'smoke-out/**',
      'visual-out/**',
      'phone-out/**',
      'e2e-out/**',
      'bench-out/**',
      'load-out/**',
      'form-out/**',
      'amend-out/**',
      'approvals-out/**',
      'docs-dist/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    // noUncheckedIndexedAccess makes `!` the clearest way to state a checked index.
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      // `import { type A }` still loads the file, which made a circle that never came to an end.
      '@typescript-eslint/no-import-type-side-effects': 'error',
    },
  },
  {
    files: ['packages/ui/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      // useEffect runs a moment after the screen shows, so an event in between is missed.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name='useEffect'] CallExpression[callee.property.name='addEventListener']",
          message: 'Listen in useLayoutEffect: an event right after the paint is missed otherwise.',
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
      },
    },
  },
  prettier,
);
