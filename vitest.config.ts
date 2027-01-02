// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

// Tests write apps and databases to the temporary folder: one folder per run, gone after it.
const tmp = mkdtempSync(join(tmpdir(), 'specdesk-tests-'));
process.env['TMPDIR'] = tmp;
process.once('exit', () => rmSync(tmp, { recursive: true, force: true }));

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          // Two shards beside each other on a busy machine take three times as long as one alone.
          testTimeout: 20_000,
          include: [
            'packages/*/src/**/*.test.ts',
            'examples/*/src/**/*.test.ts',
            'scripts/*.test.mjs',
          ],
          exclude: ['packages/ui/**', '**/node_modules/**'],
        },
      },
      {
        esbuild: { jsx: 'automatic' },
        test: {
          name: 'ui',
          include: [
            'packages/ui/src/**/*.test.{ts,tsx}',
            'examples/*/components/**/*.test.{ts,tsx}',
          ],
          exclude: ['packages/ui/src/e2e/**', '**/node_modules/**'],
          environment: 'jsdom',
          setupFiles: ['packages/ui/src/test-setup.ts'],
          testTimeout: 30_000,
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
