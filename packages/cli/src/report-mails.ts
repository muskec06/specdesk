// SPDX-License-Identifier: AGPL-3.0-or-later
/** Builds a report email with the rights its person has now (faz-21/03). */
import type { BuildReport, Ctx, Db } from '@specdesk/core';
import type { ReportFile } from '@specdesk/server';
import { localDate, modelFor, type SpecModel } from '@specdesk/spec';
import {
  SourceError,
  createRecordSource,
  loadReportView,
  reportMail,
  reportSheet,
} from '@specdesk/ui/node';

const langOf = (spec: SpecModel, wanted: string | null) =>
  (wanted ?? spec.app.languages?.[0] ?? 'en') === 'tr' ? 'tr' : 'en';

const load = (
  db: Db,
  spec: SpecModel,
  ctx: Ctx,
  m: { object: string; view: string; query: string },
  lang: 'en' | 'tr',
  now: Date,
) =>
  loadReportView(createRecordSource(db, spec, ctx, now), spec, m.object, m.view, m.query, {
    lang,
    now,
    ...(ctx.userId ? { userId: ctx.userId } : {}),
    roles: [...(ctx.roles ?? [])],
  });

/** The download of a report as an Excel file (faz-25/01b). */
export function reportFile(model: () => SpecModel): ReportFile {
  return async (db, ctx, report, wanted) => {
    const spec = modelFor(model(), ctx.roles);
    const lang = langOf(spec, wanted);
    return reportSheet(await load(db, spec, ctx, report, lang, new Date()), lang);
  };
}

/** `model` is read at each run: the studio can change it while the server runs. */
export function reportBuilder(db: Db, model: () => SpecModel): BuildReport {
  return async (ctx, m, wanted, now) => {
    const spec = modelFor(model(), ctx.roles);
    const lang = langOf(spec, wanted);
    const gone = !spec.views?.some(
      (v) => v.object === m.object && v.name === m.view && v.type === 'report',
    );
    if (gone) return { problem: `no report '${m.view}' on ${m.object}` };
    try {
      const vm = await load(db, spec, ctx, m, lang, now);
      const app = spec.app.label;
      const mail = reportMail(vm, { lang, app: app?.[lang] ?? app?.['en'] ?? spec.app.name });
      if (!m.attach || mail.empty) return mail;
      const day = localDate(now, spec.app.timezone);
      return {
        ...mail,
        file: { name: `${m.object}-${m.view}-${day}.xlsx`, content: await reportSheet(vm, lang) },
      };
    } catch (e) {
      // Refused with a reason: the person sees it. Anything else is a failure to try again.
      if (e instanceof SourceError && e.status < 500) return { problem: e.lines().join('; ') };
      throw e;
    }
  };
}
