// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';

export interface CliResult {
  code: number;
  out: string;
}

const USAGE = 'usage: specdesk --version';

/** Reads the CLI version from this package's package.json. */
export function version(): string {
  const pkgUrl = new URL('../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8')) as { version: string };
  return pkg.version;
}

/** Runs the CLI with the given arguments (without node and script path). */
export function run(argv: readonly string[]): CliResult {
  const [cmd] = argv;
  if (cmd === '--version' || cmd === '-v') return { code: 0, out: version() };
  if (cmd === undefined || cmd === '--help' || cmd === '-h') return { code: 0, out: USAGE };
  return { code: 2, out: `cli E_UNKNOWN_COMMAND unknown command '${cmd}'\n  hint: ${USAGE}` };
}
