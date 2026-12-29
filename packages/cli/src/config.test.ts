// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { configText, redactUrl, serveConfig, SETTINGS } from './config.js';
import { serveCommand } from './serve.js';

describe('serve settings (D-119)', () => {
  it('takes flags over environment variables over defaults', () => {
    expect(serveConfig({}, {})).toEqual({
      port: 3000,
      host: '127.0.0.1',
      logLevel: 'warn',
      trustProxy: false,
      queryTimeout: 30_000,
      emailsPerHour: 100,
      passwordLogin: true,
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
      queryTimeout: 30_000,
      emailsPerHour: 100,
      passwordLogin: true,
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

  it('reads the OIDC settings and refuses incomplete ones', () => {
    const env = {
      PUBLIC_URL: 'https://erp.example.com',
      OIDC_ISSUER: 'https://id.example.com/realms/acme/',
      OIDC_CLIENT_ID: 'specdesk',
      OIDC_CLIENT_SECRET: 'top-secret',
      OIDC_NAME: 'Keycloak',
      OIDC_AUTO_CREATE: 'requester',
      PASSWORD_LOGIN: 'false',
    };
    const c = serveConfig({}, env);
    expect(c).toMatchObject({
      oidc: {
        issuer: 'https://id.example.com/realms/acme',
        clientId: 'specdesk',
        clientSecret: 'top-secret',
        name: 'Keycloak',
        autoCreateRole: 'requester',
      },
      passwordLogin: false,
    });
    const text = configText(c as never);
    expect(text).not.toContain('top-secret');
    expect(text).toContain('OIDC_CLIENT_SECRET ***');
    const err = (e: Record<string, string>) => (serveConfig({}, e) as { error: string }).error;
    expect(err({ ...env, OIDC_CLIENT_ID: '' })).toMatch(/^OIDC_CLIENT_ID is required/);
    expect(err({ ...env, PUBLIC_URL: '' })).toMatch(/^PUBLIC_URL is required with OIDC_ISSUER/);
    expect(err({ ...env, OIDC_ISSUER: 'id.example.com' })).toMatch(/^invalid OIDC_ISSUER/);
    expect(err({ PASSWORD_LOGIN: 'false' })).toMatch(/needs OIDC_ISSUER/);
    expect(err({ PASSWORD_LOGIN: 'no' })).toMatch(/^invalid PASSWORD_LOGIN/);
  });

  it('reads the metrics settings (faz-13/03a)', () => {
    expect(serveConfig({}, {})).not.toHaveProperty('metrics');
    expect(serveConfig({}, { METRICS: 'true' })).toMatchObject({ metrics: {} });
    const c = serveConfig({}, { METRICS: 'true', METRICS_TOKEN: 'scrape-me' });
    expect(c).toMatchObject({ metrics: { token: 'scrape-me' } });
    expect(configText(c as never)).toContain('METRICS_TOKEN ***');
    expect(serveConfig({}, { METRICS: 'yes' })).toMatchObject({
      error: expect.stringMatching(/^invalid METRICS/),
    });
  });

  it('reads the OpenTelemetry settings (faz-13/03b)', () => {
    expect(serveConfig({}, {})).not.toHaveProperty('tracing');
    const c = serveConfig(
      {},
      {
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318/',
        OTEL_EXPORTER_OTLP_HEADERS: 'api-key=s%3Dcret, x-team=ops',
        OTEL_SERVICE_NAME: 'erp',
      },
    );
    expect(c).toMatchObject({
      tracing: {
        url: 'http://collector:4318/v1/traces',
        serviceName: 'erp',
        headers: { 'api-key': 's=cret', 'x-team': 'ops' },
      },
    });
    const text = configText(c as never);
    expect(text).toContain('OTEL_EXPORTER_OTLP_HEADERS api-key=***,x-team=***');
    expect(text).not.toContain('cret');
    expect(
      serveConfig(
        {},
        {
          OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
          OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'https://otel.example.com/traces',
        },
      ),
    ).toMatchObject({ tracing: { url: 'https://otel.example.com/traces' } });
    expect(serveConfig({}, { OTEL_EXPORTER_OTLP_ENDPOINT: 'collector' })).toMatchObject({
      error: expect.stringMatching(/^invalid OTLP endpoint/),
    });
  });

  it('reads the backup schedule (faz-13/02)', () => {
    expect(serveConfig({}, { BACKUP_DIR: '/backups' })).toMatchObject({
      backup: { dir: '/backups', cron: '0 2 * * *', keep: 7 },
    });
    expect(
      serveConfig({}, { BACKUP_DIR: '/b', BACKUP_SCHEDULE: '30 3 * * 0', BACKUP_KEEP: '4' }),
    ).toMatchObject({ backup: { dir: '/b', cron: '30 3 * * 0', keep: 4 } });
    expect(serveConfig({}, { BACKUP_SCHEDULE: 'nonsense' })).not.toHaveProperty('error');
    const err = (e: Record<string, string>) => (serveConfig({}, e) as { error: string }).error;
    expect(err({ BACKUP_DIR: '/b', BACKUP_SCHEDULE: 'daily' })).toMatch(/^invalid BACKUP_SCHEDULE/);
    expect(err({ BACKUP_DIR: '/b', BACKUP_KEEP: '0' })).toMatch(/^invalid BACKUP_KEEP/);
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
      'QUERY_TIMEOUT 30',
      'SMTP_URL     -',
      'MAIL_FROM    -',
      'EMAILS_PER_HOUR 100',
      'WEBHOOK_ALLOW_PRIVATE false',
      'OIDC_ISSUER  -',
      'OIDC_CLIENT_ID -',
      'OIDC_CLIENT_SECRET -',
      'OIDC_NAME    -',
      'OIDC_AUTO_CREATE -',
      'PASSWORD_LOGIN true',
      'SECRET_KEY   -',
      'METRICS      false',
      'METRICS_TOKEN -',
      'OTEL_TRACES_URL -',
      'OTEL_EXPORTER_OTLP_HEADERS -',
      'OTEL_SERVICE_NAME -',
      'BACKUP_DIR   -',
      'BACKUP_SCHEDULE -',
      'BACKUP_KEEP  -',
    ]);
    expect(configText(serveConfig({ pglite: '.data/dev' }, {}) as never)).toContain(
      'DATABASE_URL (pglite .data/dev)',
    );
    expect((await serveCommand(['x', '--port', 'y'], {})).result.stderr).toMatch(
      /^cli invalid port 'y'/,
    );
  });

  it('the compose examples use only known settings (faz-13/04b)', () => {
    const known = new Set([
      ...SETTINGS.map((x) => x.env),
      'SPECDESK_PASSWORD',
      'NODE_ENV',
      'POSTGRES_USER',
      'POSTGRES_PASSWORD',
      'POSTGRES_DB',
    ]);
    for (const file of [
      'docker-compose.yml',
      'deploy/demo/docker-compose.yml',
      'deploy/replicas/docker-compose.yml',
    ]) {
      const doc = parseYaml(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'), {
        merge: true,
      }) as { services: Record<string, { environment?: Record<string, string> }> };
      for (const [name, svc] of Object.entries(doc.services))
        for (const env of Object.keys(svc.environment ?? {}))
          expect(known.has(env), `${file} ${name}: ${env}`).toBe(true);
    }
    const replicas = parseYaml(
      readFileSync(new URL('../../../deploy/replicas/docker-compose.yml', import.meta.url), 'utf8'),
      { merge: true },
    ) as { services: Record<string, unknown> };
    const caddy = readFileSync(
      new URL('../../../deploy/replicas/Caddyfile', import.meta.url),
      'utf8',
    );
    const upstreams = /reverse_proxy ([^{]+)\{/.exec(caddy)![1]!.trim().split(/\s+/);
    expect(upstreams.map((u) => u.split(':')[0])).toEqual(
      Object.keys(replicas.services).filter((n) => n.startsWith('specdesk-')),
    );
  });

  it('documents every setting in docs/deploy.md', () => {
    const doc = readFileSync(new URL('../../../docs/site/deploy.md', import.meta.url), 'utf8');
    for (const s of SETTINGS) expect(doc).toContain(`| \`${s.env}\` |`);
  });
});
