// SPDX-License-Identifier: AGPL-3.0-or-later
import { CODES, type Code } from './codes.js';

export interface Diagnostic {
  file: string;
  line: number;
  col: number;
  code: Code;
  message: string;
  /** Specific hint; when absent the catalog hint of the code applies. */
  hint?: string;
}

/** Formats as `file:line CODE message` plus an indented one-line hint. */
export function formatDiagnostic(d: Diagnostic): string {
  return `${d.file}:${d.line} ${d.code} ${d.message}\n  hint: ${d.hint ?? CODES[d.code].hint}`;
}

/** Stable order: file, line, column, code. */
export function sortDiagnostics(list: Diagnostic[]): Diagnostic[] {
  return [...list].sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.col - b.col ||
      a.code.localeCompare(b.code),
  );
}
