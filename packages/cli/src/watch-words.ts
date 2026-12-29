// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SayHistory, SayWatch } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import { createRecordSource, historyNotice, watchNotice } from '@specdesk/ui/node';

const langOf = (spec: SpecModel, wanted: string | undefined) =>
  (wanted ?? spec.app.languages?.[0]) === 'tr' ? ('tr' as const) : ('en' as const);

/** Notices about numbers past their limit, in the language of each person (faz-31/07a). */
export const watchWords =
  (model: () => SpecModel): SayWatch =>
  (tx, news, wanted) => {
    const spec = model();
    const lang = langOf(spec, wanted);
    return watchNotice(createRecordSource(tx, spec, { tenantId: news.tenantId }), spec, news, lang);
  };

/** The notice that a history was changed in the database (faz-35/07). */
export const historyWords =
  (model: () => SpecModel): SayHistory =>
  (found, n, wanted) =>
    historyNotice(model(), found, n, langOf(model(), wanted));
