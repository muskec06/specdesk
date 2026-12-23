// SPDX-License-Identifier: AGPL-3.0-or-later
/** Builds a report email with the rights its person has now (faz-21/03). */
import type { BuildReport, Db } from '@specdesk/core';
import { modelFor, type SpecModel } from '@specdesk/spec';
import { SourceError, createRecordSource, loadReportView, reportMail } from '@specdesk/ui/node';

/** `model` is read at each run: the studio can change it while the server runs. */
export function reportBuilder(db: Db, model: () => SpecModel): BuildReport {
  return async (ctx, m, wanted, now) => {
    const spec = modelFor(model(), ctx.roles);
    const lang = (wanted ?? spec.app.languages?.[0] ?? 'en') === 'tr' ? 'tr' : 'en';
    const gone = !spec.views?.some(
      (v) => v.object === m.object && v.name === m.view && v.type === 'report',
    );
    if (gone) return { problem: `no report '${m.view}' on ${m.object}` };
    try {
      const vm = await loadReportView(
        createRecordSource(db, spec, ctx, now),
        spec,
        m.object,
        m.view,
        m.query,
        { lang, now, ...(ctx.userId ? { userId: ctx.userId } : {}), roles: [...(ctx.roles ?? [])] },
      );
      const app = spec.app.label;
      return reportMail(vm, { lang, app: app?.[lang] ?? app?.['en'] ?? spec.app.name });
    } catch (e) {
      // Refused with a reason: the person sees it. Anything else is a failure to try again.
      if (e instanceof SourceError && e.status < 500) return { problem: e.lines().join('; ') };
      throw e;
    }
  };
}
