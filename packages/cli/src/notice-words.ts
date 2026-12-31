// SPDX-License-Identifier: AGPL-3.0-or-later
import type { NoticeWords } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import type { IssueWords } from '@specdesk/server';
import { noticeTitle, sayIssue } from '@specdesk/ui/node';

/** The words of the bell for emails: "Ada assigned PO-1 to you" in the language of the person. */
export const noticeWords = (model: SpecModel): NoticeWords => ({
  lang: model.app.languages?.[0],
  say: (n, lang) => noticeTitle(model, n, lang === 'tr' ? 'tr' : 'en'),
});

/** The words of the screens for a refusal, for who shows it elsewhere (faz-39/02a). */
export const issueWords =
  (model: SpecModel): IssueWords =>
  (issue, lang) =>
    sayIssue(issue, lang === 'tr' ? 'tr' : 'en', model.objects);
