// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SayWatch } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import { createRecordSource, watchNotice } from '@specdesk/ui/node';

/** Notices about numbers past their limit, in the language of each person (faz-31/07a). */
export const watchWords =
  (model: () => SpecModel): SayWatch =>
  (tx, news, wanted) => {
    const spec = model();
    const lang = (wanted ?? spec.app.languages?.[0]) === 'tr' ? 'tr' : 'en';
    return watchNotice(createRecordSource(tx, spec, { tenantId: news.tenantId }), spec, news, lang);
  };
