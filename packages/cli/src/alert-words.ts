// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SayAlert } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import { alertNotice, createRecordSource } from '@specdesk/ui/node';

/** Alerts of signals in the language of each person, with the names they may read (D-340). */
export const alertWords =
  (spec: SpecModel): SayAlert =>
  (tx, news, wanted) => {
    const lang = (wanted ?? spec.app.languages?.[0]) === 'tr' ? 'tr' : 'en';
    return alertNotice(createRecordSource(tx, spec, news.ctx), spec, news, lang);
  };
