// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { run } from './index.js';

it('says it when no sample record meets a rule, without a stack (faz-44/06)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sd-sample-'));
  await mkdir(join(dir, 'objects'));
  await writeFile(join(dir, 'app.yaml'), 'app: x\nroles: [office]\n');
  await writeFile(
    join(dir, 'objects/job.yaml'),
    `object: job
fields: { a: { type: int, required: true, min: 1 } }
checks: { never: { must: a < 0, message: Too much, field: a } }
permissions: { office: all }
`,
  );
  const r = await run(['render', '--text', dir, '/job']);
  expect(r).toMatchObject({ code: 1, stdout: '' });
  expect(r.stderr).toMatch(/^job\.a DV029 Too much\n {2}hint: no sample record meets this/);
  await rm(dir, { recursive: true });
}, 30_000);

it('shows an email of an object with closed fields to an administrator', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sd-email-'));
  await mkdir(join(dir, 'objects'));
  await writeFile(join(dir, 'app.yaml'), 'app: x\nroles: [office, admin]\n');
  await writeFile(
    join(dir, 'objects/job.yaml'),
    `object: job
title_field: name
fields:
  name: { type: text, required: true }
  address: { type: text, format: email, required: true }
  pay: { type: int, read: [admin] }
emails:
  hello: { on: create, to: address, subject: 'About {name}', text: 'Hello' }
permissions: { office: all, admin: all }
`,
  );
  const show = (as: string) => run(['render', '--text', dir, '/job/@1/email/hello', '--as', as]);
  expect((await show('admin')).stdout).toMatch(/About /);
  expect(await show('office')).toMatchObject({
    code: 1,
    stdout: expect.stringMatching(/^job PE001 its emails are for admin/) as string,
  });
  await rm(dir, { recursive: true });
}, 60_000);
