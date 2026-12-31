// SPDX-License-Identifier: AGPL-3.0-or-later
/** What is wrong in a file, as the import dialog says it, for the command line (faz-40/04). */
import type { SpecModel } from '@specdesk/spec';
import { t } from '../i18n-more.js';
import type { Lang } from '../i18n.js';
import { sayIssueAt } from './say-error.js';

export const sayImport = (
  issues: readonly { line: number; target: string; code: string; message: string }[],
  file: string,
  object: string,
  lang: Lang,
  model: SpecModel,
): string[] =>
  issues.length
    ? [
        ...issues.map(
          (i) =>
            `${file}:${i.line} ${sayIssueAt({ ...i, target: `${object}.${i.target}` }, lang, model)}`,
        ),
        t('import.problems', lang, { n: issues.length }),
      ]
    : [];
