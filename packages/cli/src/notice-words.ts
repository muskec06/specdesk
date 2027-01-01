// SPDX-License-Identifier: AGPL-3.0-or-later
import { ValidationError, type DataError, type NoticeWords } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import type { IssueWords } from '@specdesk/server';
import { oneLine } from './email-text.js';
import { noticeTitle, sayAgain, sayIssue, sayIssueAt } from '@specdesk/ui/node';

/** The words of the bell for emails: "Ada assigned PO-1 to you" in the language of the person. */
export const noticeWords = (model: SpecModel): NoticeWords => ({
  lang: model.app.languages?.[0],
  say: (n, lang) => noticeTitle(model, n, lang === 'tr' ? 'tr' : 'en'),
});

/** The words of the screens for a refusal, for who shows it elsewhere (faz-39/02a). */
export const issueWords =
  (model: SpecModel): IssueWords =>
  (issue, lang) =>
    sayIssue(issue, lang === 'tr' ? 'tr' : 'en', model);

/** Without what only a page can do; the line for programs says what happened. */
function forTerminal(said: string, lang: 'en' | 'tr'): string {
  if (said === sayAgain(lang)) return '';
  return said.replace(/ ?(?:Reload the page and try again|Sayfayı yenileyip tekrar deneyin)\./, '');
}

/**
 * A refusal in the words of the screens, one line each, for a person who chose a language; they
 * stand before the lines for programs (faz-40/04).
 */
export function inWords(
  model: SpecModel,
  e: DataError | ValidationError,
  lang: string | undefined,
): string[] {
  if (!lang) return [];
  const issues =
    e instanceof ValidationError
      ? e.issues
      : [{ target: e.target, code: e.code, message: e.detail }];
  const to = lang === 'tr' ? 'tr' : 'en';
  return issues.flatMap((i) => {
    const said = forTerminal(oneLine(sayIssueAt(i, to, model)), to);
    return said ? [said] : [];
  });
}

/** Who a view is for, to whoever has the spec at hand and may not open it. */
export const rolesOf = (view: { roles?: string[] | undefined }): string =>
  view.roles?.length ? view.roles.join(', ') : 'people with more rights';
