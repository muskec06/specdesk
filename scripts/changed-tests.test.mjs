// SPDX-License-Identifier: AGPL-3.0-or-later
/** The selection of `pnpm test:changed`, on this repository (faz-38/01). */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { changedFiles, readGraph, selectTests } from './changed-tests.mjs';

const graph = readGraph(dirname(dirname(fileURLToPath(import.meta.url))));
const touched = (...files) => selectTests(graph, files).tests;

it('goes from package to package, but not to every test', () => {
  const tests = touched('packages/core/src/migrate/left.ts');
  expect(tests).toContain('packages/core/src/migrate/left.test.ts');
  expect(tests).toContain('packages/cli/src/studio-apply.test.ts');
  expect(tests).toContain('packages/server/src/silence.test.ts');
  expect(tests).not.toContain('packages/core/src/xlsx/xlsx.test.ts');
  expect(tests.length).toBeLessThan(graph.tests.size * 0.75);
});

it('runs the tests that read an app, a fixture or a document', () => {
  const purchasing = touched('examples/purchasing/objects/supplier.yaml');
  expect(purchasing).toContain('examples/purchasing/src/scenario.test.ts');
  expect(purchasing).toContain('packages/cli/src/render.test.ts');
  expect(purchasing).not.toContain('packages/cli/src/training.test.ts');
  // The app is started for these before they run.
  expect(purchasing.some((t) => t.startsWith('packages/ui/src/e2e/'))).toBe(true);
  // A package of an app is part of the apps that use it.
  expect(touched('packages-apps/contacts/objects/contact.yaml')).toEqual(
    expect.arrayContaining(purchasing),
  );
  const evals = touched('packages/evals/tasks/repairs.yaml');
  expect(evals).toContain('packages/evals/src/harness.test.ts');
  expect(evals.every((t) => t.startsWith('packages/evals/'))).toBe(true);
  expect(touched('docs/llms.txt')).toEqual(['packages/cli/src/guide.test.ts']);
  expect(touched('docs/STATUS.md', 'CLAUDE.md')).toEqual([]);
});

it('would have found the old expectations that reached the full run in phase 37', () => {
  expect(touched('packages/spec/src/far.ts')).toEqual(
    expect.arrayContaining([
      'packages/core/src/data/linked.test.ts',
      'packages/core/src/data/query.test.ts',
    ]),
  );
  expect(touched('packages/core/src/live/silence.ts')).toContain(
    'packages/core/src/live/alerts.test.ts',
  );
  expect(touched('packages/ui/src/model/filter-text.ts')).toContain(
    'packages/ui/src/app/link-filter.test.tsx',
  );
});

it('runs everything for what everything stands on', () => {
  for (const file of [
    'packages/spec/src/schema.ts',
    'packages/spec/src/codes.ts',
    'pnpm-lock.yaml',
  ])
    expect(selectTests(graph, ['docs/STATUS.md', file])).toMatchObject({ all: file });
  expect(touched('vitest.config.ts')).toHaveLength(graph.tests.size);
});

it('sees what is committed, not committed, new, moved and gone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'changed-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.test', ...args], { cwd: dir });
  const write = (name) => writeFileSync(join(dir, name), `${name} ${Math.random()}\n`);
  git('init', '-q', '-b', 'main');
  for (const f of ['same', 'edited', 'gone', 'old', 'saved']) write(f);
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'one');
  git('checkout', '-qb', 'work');
  write('saved');
  git('-c', 'commit.gpgsign=false', 'commit', '-qam', 'two');
  write('edited');
  write('new');
  rmSync(join(dir, 'gone'));
  renameSync(join(dir, 'old'), join(dir, 'moved'));
  expect(changedFiles(dir, 'main').sort()).toEqual([
    'edited',
    'gone',
    'moved',
    'new',
    'old',
    'saved',
  ]);
  expect(changedFiles(dir, 'HEAD')).not.toContain('saved');
  rmSync(dir, { recursive: true });
});
