// SPDX-License-Identifier: AGPL-3.0-or-later
import type { NoticeWords } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import { sayNotice } from '@specdesk/ui/node';

/** The words of the bell for emails: "Ada assigned PO-1 to you" in the language of the person. */
export const noticeWords = (model: SpecModel): NoticeWords => ({
  lang: model.app.languages?.[0],
  say: (title, lang) => sayNotice(title, lang === 'tr' ? 'tr' : 'en', model.objects),
});
