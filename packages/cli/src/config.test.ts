// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { configText, redactUrl, serveConfig, SETTINGS } from './config.js';
import { serveCommand } from './serve.js';

describe('serve settings (D-119)', () => {
  it('takes flags over environment variables over defaults', () => {
    expect(serveConfig({}, {})).toEqual({
      port: 3000,
      host: '127.0.0.1',
      logLevel: 'warn',
      trustProxy: false,
    });
    const env = {
      PORT: '8080',
      HOST: '0.0.0.0',
      DATABASE_URL: 'postgres://app:pw@db/app',
      FILES_DIR: '/data/files',
      PUBLIC_URL: 'https://erp.example.com/',
      NODE_ENV: 'production',
      TRUST_PROXY: '1',
    };
    expect(serveConfig({}, env)).toEqual({
      port: 8080,
      host: '0.0.0.0',
      databaseUrl: 'postgres://app:pw@db/app',
      filesDir: '/data/files',
      publicUrl: 'https://erp.example.com',
      logLevel: 'info',
      trustProxy: 1,
    });
    expect(serveConfig({ port: '9000', pglite: 'memory://', files: 'f' }, env)).toMatchObject({
      port: 9000,
      pglite: 'memory://',
      filesDir: 'f',
    });
    expect(serveConfig({}, { TRUST_PROXY: 'true', LOG_LEVEL: 'debug' })).toMatchObject({
      trustProxy: true,
      logLevel: 'debug',
    });
    expect(serveConfig({}, { TRUST_PROXY: '10.0.0.0/8' })).toMatchObject({
      trustProxy: '10.0.0.0/8',
    });
  });

  it('refuses invalid values with the setting name', () => {
    expect(serveConfig({}, { PORT: 'http' })).toEqual({ error: "invalid port 'http'" });
    expect(serveConfig({ port: '70000' }, {})).toEqual({ error: "invalid port '70000'" });
    expect(serveConfig({}, { LOG_LEVEL: 'loud' })).toMatchObject({
      error: expect.stringMatching(/^invalid LOG_LEVEL 'loud'/),
    });
    expect(serveConfig({}, { PUBLIC_URL: 'erp.example.com' })).toMatchObject({
      error: expect.stringMatching(/^invalid PUBLIC_URL/),
    });
  });

  it('prints the settings without secrets', async () => {
    expect(redactUrl('postgres://app:s3cret@db:5432/app')).toBe('postgres://app:***@db:5432/app');
    expect(redactUrl('postgres://db/app')).toBe('postgres://db/app');
    const s = await serveCommand(['--print-config'], {
      DATABASE_URL: 'postgres://app:s3cret@db/app',
      PORT: '8080',
    });
    expect(s.result.code).toBe(0);
    expect(s.result.stdout).not.toContain('s3cret');
    expect(s.result.stdout.split('\n')).toEqual([
      'PORT         8080',
      'HOST         127.0.0.1',
      'DATABASE_URL postgres://app:***@db/app',
      'FILES_DIR    (default)',
      'PUBLIC_URL   -',
      'LOG_LEVEL    warn',
      'TRUST_PROXY  false',
      'SMTP_URL     -',
      'MAIL_FROM    -',
      'WEBHOOK_ALLOW_PRIVATE false',
    ]);
    expect(configText(serveConfig({ pglite: '.data/dev' }, {}) as never)).toContain(
      'DATABASE_URL (pglite .data/dev)',
    );
    expect((await serveCommand(['x', '--port', 'y'], {})).result.stderr).toMatch(
      /^cli invalid port 'y'/,
    );
  });

  it('documents every setting in docs/deploy.md', () => {
    const doc = readFileSync(new URL('../../../docs/site/deploy.md', import.meta.url), 'utf8');
    for (const s of SETTINGS) expect(doc).toContain(`| \`${s.env}\` |`);
  });
});
