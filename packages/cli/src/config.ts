// SPDX-License-Identifier: AGPL-3.0-or-later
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
  { env: 'TRUST_PROXY', default: 'false', about: 'true, a hop count or addresses' },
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
  ];
  return rows.map(([k, v]) => `${k.padEnd(13)}${v}`).join('\n');
}
