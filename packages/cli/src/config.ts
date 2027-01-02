// SPDX-License-Identifier: AGPL-3.0-or-later
import { SECRET_KEY_LENGTH } from '@specdesk/core';
import { parseCron } from '@specdesk/spec';
/**
 * Settings of `specdesk serve` (D-119): a flag wins over its environment variable,
 * which wins over the default. `serve --print-config` shows the result without secrets.
 */

export const LOG_LEVELS = ['silent', 'error', 'warn', 'info', 'debug'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface ServeConfig {
  port: number;
  host: string;
  databaseUrl?: string;
  pglite?: string;
  filesDir?: string;
  /** Public address behind a proxy; an https one makes session cookies Secure. */
  publicUrl?: string;
  logLevel: LogLevel;
  /** Trust X-Forwarded-* headers (true, false, a hop count or a list of addresses). */
  trustProxy: boolean | number | string;
  /** Milliseconds a query of a request may take (D-342); 0: no limit. */
  queryTimeout: number;
  /** Email sender (faz-11/01); off when SMTP_URL is unset. */
  mail?: MailConfig;
  /** Emails that go by themselves, per organisation and hour (faz-28/01). */
  emailsPerHour: number;
  /** Webhooks may call private and loopback addresses (faz-11/02). */
  webhookAllowPrivate?: boolean;
  /** Sign-in with an OpenID Connect provider (faz-13/01); off when OIDC_ISSUER is unset. */
  oidc?: OidcConfig;
  /** false: only the identity provider signs users in. */
  passwordLogin: boolean;
  /** Encrypts the secrets of authenticator apps (faz-26/01); no second step without it. */
  secretKey?: string;
  /** Scheduled backups (faz-13/02); off when BACKUP_DIR is unset. */
  backup?: { dir: string; cron: string; keep: number };
  /** GET /metrics (faz-13/03a); off unless METRICS=true. */
  metrics?: { token?: string };
  /** OpenTelemetry traces (faz-13/03b); off when no OTLP endpoint is set. */
  tracing?: { url: string; serviceName?: string; headers: Record<string, string> };
}

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  name: string;
  autoCreateRole?: string;
}

export interface MailConfig {
  /** smtp://user:pass@host:port or smtps://... */
  url: string;
  from: string;
}

/** One row of the settings table (docs and `--print-config`). */
export interface Setting {
  env: string;
  flag?: string;
  default: string;
  about: string;
}

export const SETTINGS: readonly Setting[] = [
  { env: 'PORT', flag: '--port', default: '3000', about: 'HTTP port' },
  { env: 'HOST', flag: '--host', default: '127.0.0.1', about: 'address to listen on' },
  { env: 'DATABASE_URL', default: '-', about: 'PostgreSQL URL (or --pglite <path>)' },
  { env: 'FILES_DIR', flag: '--files', default: '<pglite>.files or ./files', about: 'attachments' },
  { env: 'PUBLIC_URL', default: '-', about: 'public address; https makes cookies Secure' },
  { env: 'LOG_LEVEL', default: 'info in production, else warn', about: LOG_LEVELS.join('|') },
  {
    env: 'QUERY_TIMEOUT',
    default: '30',
    about:
      'seconds a query of a request may take, ten times that for reports and exports (0: no limit)',
  },
  { env: 'TRUST_PROXY', default: 'false', about: 'true, a hop count or addresses' },
  {
    env: 'SMTP_URL',
    default: '-',
    about: 'smtp(s)://user:pass@host:port; sends emails; file:<folder> writes them as files',
  },
  { env: 'MAIL_FROM', default: '-', about: 'sender address of emails (needed with SMTP_URL)' },
  {
    env: 'EMAILS_PER_HOUR',
    default: '100',
    about: 'emails to people outside that go by themselves, per organisation; the others wait',
  },
  {
    env: 'WEBHOOK_ALLOW_PRIVATE',
    default: 'false',
    about: 'true: webhooks and routes may call private and loopback addresses',
  },
  { env: 'OIDC_ISSUER', default: '-', about: 'OpenID Connect provider; needs PUBLIC_URL' },
  { env: 'OIDC_CLIENT_ID', default: '-', about: 'client id at the provider' },
  { env: 'OIDC_CLIENT_SECRET', default: '-', about: 'client secret (confidential clients)' },
  { env: 'OIDC_NAME', default: 'SSO', about: 'provider name on the sign-in button' },
  {
    env: 'OIDC_AUTO_CREATE',
    default: '-',
    about: 'role for unknown users (one tenant only); else refused',
  },
  { env: 'PASSWORD_LOGIN', default: 'true', about: 'false: provider sign-in only' },
  {
    env: 'SECRET_KEY',
    default: '-',
    about: '32 characters or more: people can turn on a second step; keep it apart from backups',
  },
  { env: 'METRICS', default: 'false', about: 'true: Prometheus metrics at GET /metrics' },
  { env: 'METRICS_TOKEN', default: '-', about: 'bearer token the scraper must send' },
  {
    env: 'OTEL_EXPORTER_OTLP_ENDPOINT',
    default: '-',
    about: 'OTLP/HTTP collector; traces go to <url>/v1/traces',
  },
  {
    env: 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
    default: '-',
    about: 'full traces URL (wins over the endpoint)',
  },
  { env: 'OTEL_EXPORTER_OTLP_HEADERS', default: '-', about: 'k=v,k=v sent to the collector' },
  { env: 'OTEL_SERVICE_NAME', default: 'the app name', about: 'service.name of the spans' },
  { env: 'BACKUP_DIR', default: '-', about: 'scheduled backups go here (a mounted volume)' },
  { env: 'BACKUP_SCHEDULE', default: '0 2 * * *', about: 'cron of backups, UTC' },
  { env: 'BACKUP_KEEP', default: '7', about: 'newest backups kept; older ones removed' },
  {
    env: 'SPECDESK_PACKAGES',
    default: '-',
    about: 'more folders with app packages (path list)',
  },
  {
    env: 'DEMO_RESET_MINUTES',
    flag: '--demo',
    default: '60',
    about: 'demo mode: data reset interval (0: never)',
  },
];

export interface ServeFlags {
  port?: string | undefined;
  host?: string | undefined;
  pglite?: string | undefined;
  files?: string | undefined;
}

/** Reads the settings; returns a message for the first invalid one. */
export function serveConfig(
  flags: ServeFlags,
  env: Record<string, string | undefined>,
): ServeConfig | { error: string } {
  const pick = (flag: string | undefined, name: string): string | undefined =>
    flag ?? (env[name] === '' ? undefined : env[name]);
  const portText = pick(flags.port, 'PORT') ?? '3000';
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || port > 65535) return { error: `invalid port '${portText}'` };

  const level = (env['LOG_LEVEL'] ||
    (env['NODE_ENV'] === 'production' ? 'info' : 'warn')) as LogLevel;
  if (!LOG_LEVELS.includes(level)) {
    return { error: `invalid LOG_LEVEL '${level}' (${LOG_LEVELS.join(', ')})` };
  }

  const publicUrl = pick(undefined, 'PUBLIC_URL');
  if (publicUrl !== undefined && !/^https?:\/\/[^\s/]+/.test(publicUrl)) {
    return { error: `invalid PUBLIC_URL '${publicUrl}' (like https://erp.example.com)` };
  }

  const tp = (env['TRUST_PROXY'] ?? '').trim();
  const trustProxy =
    tp === '' || tp === 'false' ? false : tp === 'true' ? true : /^\d+$/.test(tp) ? Number(tp) : tp;

  const seconds = pick(undefined, 'QUERY_TIMEOUT') ?? '30';
  if (!/^\d{1,4}$/.test(seconds))
    return { error: `invalid QUERY_TIMEOUT '${seconds}' (seconds; 0 for no limit)` };

  const smtpUrl = pick(undefined, 'SMTP_URL');
  const toFiles = /^file:./i.test(smtpUrl ?? '');
  const from = pick(undefined, 'MAIL_FROM') ?? (toFiles ? 'specdesk@localhost' : undefined);
  if (smtpUrl !== undefined && !toFiles && !/^smtps?:\/\/[^\s/]+/.test(smtpUrl))
    return {
      error: 'invalid SMTP_URL (like smtp://user:pass@mail.example.com:587 or file:./mails)',
    };
  if (
    smtpUrl !== undefined &&
    (from === undefined || !/^[^\s@]+@[^\s@]+$|<[^\s@<>]+@[^\s@<>]+>$/.test(from))
  )
    return { error: 'MAIL_FROM is required with SMTP_URL (like specdesk@example.com)' };

  const perHour = pick(undefined, 'EMAILS_PER_HOUR') ?? '100';
  if (!/^[1-9]\d{0,5}$/.test(perHour))
    return { error: `invalid EMAILS_PER_HOUR '${perHour}' (a number from 1)` };

  const issuer = pick(undefined, 'OIDC_ISSUER');
  const clientId = pick(undefined, 'OIDC_CLIENT_ID');
  const clientSecret = pick(undefined, 'OIDC_CLIENT_SECRET');
  const autoCreateRole = pick(undefined, 'OIDC_AUTO_CREATE');
  if (issuer !== undefined) {
    if (!/^https?:\/\/[^\s/]+/.test(issuer))
      return { error: `invalid OIDC_ISSUER '${issuer}' (like https://id.example.com/realms/acme)` };
    if (!clientId) return { error: 'OIDC_CLIENT_ID is required with OIDC_ISSUER' };
    if (publicUrl === undefined)
      return { error: 'PUBLIC_URL is required with OIDC_ISSUER (the callback address)' };
  }
  const pw = (env['PASSWORD_LOGIN'] ?? '').trim();
  if (pw !== '' && pw !== 'true' && pw !== 'false')
    return { error: `invalid PASSWORD_LOGIN '${pw}' (true or false)` };
  if (pw === 'false' && issuer === undefined)
    return { error: 'PASSWORD_LOGIN=false needs OIDC_ISSUER, or nobody can sign in' };
  const secretKey = pick(undefined, 'SECRET_KEY');
  if (secretKey !== undefined && secretKey.length < SECRET_KEY_LENGTH)
    return {
      error: `SECRET_KEY needs ${SECRET_KEY_LENGTH} characters or more (openssl rand -base64 32)`,
    };

  const backupDir = pick(undefined, 'BACKUP_DIR');
  const backupCron = pick(undefined, 'BACKUP_SCHEDULE') ?? '0 2 * * *';
  const keepText = pick(undefined, 'BACKUP_KEEP') ?? '7';
  if (backupDir !== undefined) {
    try {
      parseCron(backupCron);
    } catch (e) {
      return { error: `invalid BACKUP_SCHEDULE '${backupCron}': ${(e as Error).message}` };
    }
    if (!/^\d+$/.test(keepText) || Number(keepText) < 1)
      return { error: `invalid BACKUP_KEEP '${keepText}' (a count, at least 1)` };
  }

  const metricsOn = (env['METRICS'] ?? '').trim();
  if (metricsOn !== '' && metricsOn !== 'true' && metricsOn !== 'false')
    return { error: `invalid METRICS '${metricsOn}' (true or false)` };
  const metricsToken = pick(undefined, 'METRICS_TOKEN');

  const otlpBase = pick(undefined, 'OTEL_EXPORTER_OTLP_ENDPOINT');
  const otlpUrl =
    pick(undefined, 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT') ??
    (otlpBase !== undefined ? `${otlpBase.replace(/\/+$/, '')}/v1/traces` : undefined);
  if (otlpUrl !== undefined && !/^https?:\/\/[^\s/]+/.test(otlpUrl))
    return { error: `invalid OTLP endpoint '${otlpUrl}' (like http://collector:4318)` };
  const otlpHeaders: Record<string, string> = {};
  for (const part of (pick(undefined, 'OTEL_EXPORTER_OTLP_HEADERS') ?? '').split(',')) {
    if (!part.trim()) continue;
    const at = part.indexOf('=');
    if (at < 1)
      return { error: 'invalid OTEL_EXPORTER_OTLP_HEADERS (like api-key=abc,x-team=ops)' };
    otlpHeaders[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
  }
  const serviceName = pick(undefined, 'OTEL_SERVICE_NAME');

  const databaseUrl = pick(undefined, 'DATABASE_URL');
  const filesDir = pick(flags.files, 'FILES_DIR');
  return {
    port,
    host: pick(flags.host, 'HOST') ?? '127.0.0.1',
    ...(flags.pglite !== undefined ? { pglite: flags.pglite } : {}),
    ...(flags.pglite === undefined && databaseUrl ? { databaseUrl } : {}),
    ...(filesDir !== undefined ? { filesDir } : {}),
    ...(publicUrl !== undefined ? { publicUrl: publicUrl.replace(/\/+$/, '') } : {}),
    logLevel: level,
    trustProxy,
    queryTimeout: Number(seconds) * 1000,
    ...(smtpUrl !== undefined ? { mail: { url: smtpUrl, from: from! } } : {}),
    emailsPerHour: Number(perHour),
    ...(env['WEBHOOK_ALLOW_PRIVATE'] === 'true' ? { webhookAllowPrivate: true } : {}),
    ...(issuer !== undefined
      ? {
          oidc: {
            issuer: issuer.replace(/\/+$/, ''),
            clientId: clientId!,
            ...(clientSecret !== undefined ? { clientSecret } : {}),
            name: pick(undefined, 'OIDC_NAME') ?? 'SSO',
            ...(autoCreateRole !== undefined ? { autoCreateRole } : {}),
          },
        }
      : {}),
    passwordLogin: pw !== 'false',
    ...(secretKey !== undefined ? { secretKey } : {}),
    ...(metricsOn === 'true'
      ? { metrics: metricsToken !== undefined ? { token: metricsToken } : {} }
      : {}),
    ...(otlpUrl !== undefined
      ? {
          tracing: {
            url: otlpUrl,
            ...(serviceName !== undefined ? { serviceName } : {}),
            headers: otlpHeaders,
          },
        }
      : {}),
    ...(backupDir !== undefined
      ? { backup: { dir: backupDir, cron: backupCron, keep: Number(keepText) } }
      : {}),
  };
}

/** Hides the password of a database URL. */
export function redactUrl(url: string): string {
  return url.replace(/^([a-z+]+:\/\/[^:/@]*):[^@]*@/i, '$1:***@');
}

/** `serve --print-config`: one `NAME value` line per setting, secrets hidden. */
export function configText(c: ServeConfig): string {
  const rows: [string, string][] = [
    ['PORT', String(c.port)],
    ['HOST', c.host],
    [
      'DATABASE_URL',
      c.databaseUrl ? redactUrl(c.databaseUrl) : c.pglite ? `(pglite ${c.pglite})` : '-',
    ],
    ['FILES_DIR', c.filesDir ?? '(default)'],
    ['PUBLIC_URL', c.publicUrl ?? '-'],
    ['LOG_LEVEL', c.logLevel],
    ['TRUST_PROXY', String(c.trustProxy)],
    ['QUERY_TIMEOUT', String(c.queryTimeout / 1000)],
    ['SMTP_URL', c.mail ? redactUrl(c.mail.url) : '-'],
    ['MAIL_FROM', c.mail?.from ?? '-'],
    ['EMAILS_PER_HOUR', String(c.emailsPerHour)],
    ['WEBHOOK_ALLOW_PRIVATE', String(c.webhookAllowPrivate ?? false)],
    ['OIDC_ISSUER', c.oidc?.issuer ?? '-'],
    ['OIDC_CLIENT_ID', c.oidc?.clientId ?? '-'],
    ['OIDC_CLIENT_SECRET', c.oidc?.clientSecret ? '***' : '-'],
    ['OIDC_NAME', c.oidc?.name ?? '-'],
    ['OIDC_AUTO_CREATE', c.oidc?.autoCreateRole ?? '-'],
    ['PASSWORD_LOGIN', String(c.passwordLogin)],
    ['SECRET_KEY', c.secretKey ? '***' : '-'],
    ['METRICS', String(c.metrics !== undefined)],
    ['METRICS_TOKEN', c.metrics?.token ? '***' : '-'],
    ['OTEL_TRACES_URL', c.tracing?.url ?? '-'],
    [
      'OTEL_EXPORTER_OTLP_HEADERS',
      c.tracing && Object.keys(c.tracing.headers).length
        ? Object.keys(c.tracing.headers)
            .map((k) => `${k}=***`)
            .join(',')
        : '-',
    ],
    ['OTEL_SERVICE_NAME', c.tracing?.serviceName ?? '-'],
    ['BACKUP_DIR', c.backup?.dir ?? '-'],
    ['BACKUP_SCHEDULE', c.backup?.cron ?? '-'],
    ['BACKUP_KEEP', c.backup ? String(c.backup.keep) : '-'],
  ];
  return rows.map(([k, v]) => `${k.length < 13 ? k.padEnd(13) : `${k} `}${v}`).join('\n');
}
