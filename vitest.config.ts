// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          include: ['packages/*/src/**/*.test.ts', 'examples/*/src/**/*.test.ts'],
          exclude: ['packages/ui/**', '**/node_modules/**'],
        },
      },
      {
        esbuild: { jsx: 'automatic' },
        test: {
          name: 'ui',
          include: ['packages/ui/src/**/*.test.{ts,tsx}'],
          exclude: ['packages/ui/src/e2e/**', '**/node_modules/**'],
          environment: 'jsdom',
          setupFiles: ['packages/ui/src/test-setup.ts'],
          testTimeout: 15000,
        },
      },
      {
        // The UI over HTTP against a real server started once in Node (faz-3/08).
        esbuild: { jsx: 'automatic' },
        test: {
          name: 'ui-e2e',
          include: ['packages/ui/src/e2e/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['packages/ui/src/test-setup.ts'],
          globalSetup: ['packages/ui/src/e2e/global-setup.ts'],
          testTimeout: 20000,
        },
      },
    ],
  },
});
