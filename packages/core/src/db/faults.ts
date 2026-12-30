// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the machines under the app do to it: a connection that is lost, a disk that is full. */

export type FaultKind = 'connection' | 'room' | 'time';

/** The database is not there, or went away in the middle. */
export class ConnectionFault extends Error {
  /** The connection was lost while the database was told to keep the work: it may have. */
  readonly unsure: boolean;
  constructor(cause: unknown, unsure = false) {
    const why = (cause as Error | undefined)?.message || String((cause as { code?: string }).code);
    super(
      unsure
        ? `the database went away before it confirmed the work: ${why}`
        : `the database does not answer: ${why}`,
      { cause },
    );
    this.name = 'ConnectionFault';
    this.unsure = unsure;
  }
}

/** The database stopped a statement that took longer than its work may (see time-limit.ts). */
export class TimeLimitFault extends Error {
  constructor(
    readonly ms: number,
    cause: unknown,
  ) {
    super(`the database needed more than ${Math.round(ms / 1000)} s`, { cause });
    this.name = 'TimeLimitFault';
  }
}

/** A PGlite folder that another process has open (D-343): two at once would break it. */
export class FolderInUse extends Error {
  constructor(folder: string, pid: number, file: string) {
    super(
      `the database in ${folder} is open in another program (process ${pid})\n  hint: stop that one first; for several at once use PostgreSQL. If nothing runs there, delete ${file}`,
    );
    this.name = 'FolderInUse';
  }
}

// Class 08, the database going down or coming up, and no connection left for us.
const GONE = /^(08...|57P0[1-5]|25P03|53300)$/;
/** Of node-postgres, which gives its own errors no code. */
const LOST =
  /^(Connection terminated|Client has encountered a connection error|timeout exceeded when trying to connect)/;
const SOCKET = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENOENT',
]);

/** Whether an error of a database client says that the database is not there. */
export function lostConnection(e: unknown): boolean {
  const { code, message } = (e ?? {}) as { code?: unknown; message?: unknown };
  if (typeof code === 'string' && (GONE.test(code) || SOCKET.has(code))) return true;
  return typeof message === 'string' && LOST.test(message);
}

/**
 * PostgreSQL without room: disk_full, or a new connection it cannot let in, because it has to write
 * a file of its own first. For that it has no code, only words.
 */
const fullDatabase = (at: Error): boolean => {
  const { code } = at as { code?: unknown };
  return (
    code === '53100' ||
    (code === 'XX000' && /could not write init file|No space left on device/.test(at.message))
  );
};

/** The disk of the database is full, not that of the files. */
export function databaseFull(e: unknown): boolean {
  for (let at = e, n = 0; at instanceof Error && n < 5; at = at.cause, n++)
    if (fullDatabase(at)) return true;
  return false;
}

/** The fault behind an error, also one a hook or an import met; undefined for anything else. */
export function faultOf(e: unknown): FaultKind | undefined {
  for (let at = e, n = 0; at instanceof Error && n < 5; at = at.cause, n++) {
    if (at instanceof ConnectionFault) return 'connection';
    if (at instanceof TimeLimitFault) return 'time';
    const { code } = at as { code?: unknown };
    // The last two are what the system says of a disk or of someone's share of it.
    if (fullDatabase(at) || code === 'ENOSPC' || code === 'EDQUOT') return 'room';
  }
  return undefined;
}

/** What the spec has and the database lacks, as PostgreSQL says it; undefined for any other error. */
export function missingInDatabase(e: unknown): string | undefined {
  for (let at = e, n = 0; at instanceof Error && n < 5; at = at.cause, n++) {
    const { code } = at as { code?: unknown };
    // undefined_column, undefined_table, invalid_schema_name
    if (code === '42703' || code === '42P01' || code === '3F000') return at.message.split('\n')[0];
  }
  return undefined;
}

/** The work may have been kept although it failed (see `ConnectionFault.unsure`). */
export function maybeKept(e: unknown): boolean {
  for (let at = e, n = 0; at instanceof Error && n < 5; at = at.cause, n++)
    if (at instanceof ConnectionFault) return at.unsure;
  return false;
}
