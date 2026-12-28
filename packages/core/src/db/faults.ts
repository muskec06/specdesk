// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the machines under the app do to it: a connection that is lost, a disk that is full. */

export type FaultKind = 'connection' | 'room';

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

/** The fault behind an error, also one a hook or an import met; undefined for anything else. */
export function faultOf(e: unknown): FaultKind | undefined {
  for (let at = e, n = 0; at instanceof Error && n < 5; at = at.cause, n++) {
    if (at instanceof ConnectionFault) return 'connection';
    const { code } = at as { code?: unknown };
    // disk_full of PostgreSQL, and what the system says of a disk or of someone's share of it.
    if (code === '53100' || code === 'ENOSPC' || code === 'EDQUOT') return 'room';
  }
  return undefined;
}

/** The work may have been kept although it failed (see `ConnectionFault.unsure`). */
export function maybeKept(e: unknown): boolean {
  for (let at = e, n = 0; at instanceof Error && n < 5; at = at.cause, n++)
    if (at instanceof ConnectionFault) return at.unsure;
  return false;
}
