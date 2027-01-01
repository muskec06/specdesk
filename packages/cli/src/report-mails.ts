// SPDX-License-Identifier: AGPL-3.0-or-later
/** Builds a report email with the rights its person has now (faz-21/03). */
import { fitQuery, type BuildReport, type Ctx, type Db, type ReportFormat } from '@specdesk/core';
import type { ReportFile } from '@specdesk/server';
import { localDate, modelFor, type SpecModel } from '@specdesk/spec';
import {
  SourceError,
  companyLogo,
  createRecordSource,
  loadReportView,
  reportMail,
  reportPaper,
  reportPdf,
  reportSheet,
  type ReportViewModel,
} from '@specdesk/ui/node';

const langOf = (spec: SpecModel, wanted: string | null) =>
  (wanted ?? spec.app.languages?.[0] ?? 'en') === 'tr' ? 'tr' : 'en';

type Wanted = { object: string; view: string; query: string };

/** A report as its reader sees it, and its files. */
async function loadFor(
  db: Db,
  dir: string,
  spec: SpecModel,
  ctx: Ctx,
  m: Wanted,
  lang: 'en' | 'tr',
  now: Date,
  made = now,
): Promise<{
  vm: ReportViewModel;
  file: (format: ReportFormat, paper?: 'A4' | 'Letter') => Promise<Buffer>;
}> {
  const source = createRecordSource(db, spec, ctx, now);
  const o = {
    lang,
    now,
    userId: ctx.userId ?? '',
    roles: [...(ctx.roles ?? [])],
  };
  const vm = await loadReportView(source, spec, m.object, m.view, m.query, o);
  return {
    vm,
    file: async (format, paper) => {
      if (format === 'xlsx') return reportSheet(vm, lang);
      const page = await reportPaper(source, spec, vm, { ...o, now: made });
      const logo = await companyLogo(db, dir, ctx.tenantId, page.company);
      return reportPdf(page, {
        paper: paper ?? spec.app.paper ?? 'A4',
        ...(logo ? { logo } : {}),
        now: made,
      });
    },
  };
}

/** The download of a report as an Excel file (faz-25/01b) or a PDF (faz-36/05). */
export function reportFile(model: () => SpecModel, dir: string): ReportFile {
  return async (db, ctx, report, o) => {
    const spec = modelFor(model(), ctx.roles);
    const lang = langOf(spec, o.lang);
    const { file } = await loadFor(db, dir, spec, ctx, report, lang, new Date());
    return file(o.format, o.paper);
  };
}

/** `model` is read at each run: the studio can change it while the server runs. */
export function reportBuilder(db: Db, model: () => SpecModel, dir: string): BuildReport {
  return async (ctx, m, wanted, now, made = now) => {
    const spec = modelFor(model(), ctx.roles);
    const lang = langOf(spec, wanted);
    const missing = !spec.views?.some(
      (v) => v.object === m.object && v.name === m.view && v.type === 'report',
    );
    if (missing) return { problem: `no report '${m.view}' on ${m.object}` };
    try {
      // A condition the app does not have any more is left out, and the email says so.
      const { query, gone } = fitQuery(model(), m.object, m.query, ctx, true);
      const { vm, file } = await loadFor(db, dir, spec, ctx, { ...m, query }, lang, now, made);
      const app = spec.app.label;
      const mail = {
        query,
        ...reportMail(vm, {
          lang,
          app: app?.[lang] ?? app?.['en'] ?? spec.app.name,
          gone,
        }),
      };
      if (!m.attach || mail.empty) return mail;
      const format = m.format ?? 'xlsx';
      const day = localDate(made, spec.app.timezone);
      return {
        ...mail,
        file: { name: `${m.object}-${m.view}-${day}.${format}`, content: await file(format) },
      };
    } catch (e) {
      // Refused with a reason: the person sees it. Anything else is a failure to try again.
      if (e instanceof SourceError && e.status < 500) return { problem: e.lines().join('; ') };
      throw e;
    }
  };
}
