// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The text of a GitHub release (faz-46/05): what the CHANGELOG says of a version in short and about
 * upgrading, without the list of every phase, and with links that work outside the repository.
 * Exits 1 when the version has no section, or no date and `--dated` is given (a tag).
 * Usage: node scripts/release-notes.mjs <version> <https://github.com/owner/repo> [--dated]
 */
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const [version, repo, dated] = process.argv.slice(2);
const fail = (why) => {
  process.stderr.write(`CHANGELOG.md ${why}\n`);
  process.exit(1);
};
if (!version || !repo) fail('usage: release-notes.mjs <version> <repository url> [--dated]');
const text = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const section = `\n${text}`.split(/\n(?=## )/).find((s) => s.startsWith(`## ${version} — `));
if (!section) fail(`has no section for ${version}`);
const [heading, ...lines] = section.split('\n');
if (dated === '--dated' && !/ — \d{4}-\d\d-\d\d$/.test(heading))
  fail(`'${heading}' has no date; write '## ${version} — <YYYY-MM-DD>'`);
const end = lines.findIndex((l) => /^Phase \d+/.test(l));
const at = `${repo}/blob/v${version}`;
const body = lines
  .slice(0, end < 0 ? undefined : end)
  .join('\n')
  .trim()
  .replace(/\]\((?!https?:|#)([^)]+)\)/g, `](${at}/$1)`);
if (!body) fail(`says nothing of ${version}`);
process.stdout.write(
  `${body}\n\n[Install](${at}/docs/site/install.md) · [Everything that changed](${at}/CHANGELOG.md)\n`,
);
