// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Writes the emails that go by themselves (faz-28/01): the templates of the spec filled as the
 * platform, in the first language of the app, with the PDF of a print view.
 */
import type { WriteEmail } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import { createPdfRenderer, createRecordSource, fillMessage } from '@specdesk/ui/node';

/** They go out in the first language of the app. */
export const emailLang = (model: SpecModel): 'en' | 'tr' =>
  model.app.languages?.[0] === 'tr' ? 'tr' : 'en';

export function emailWriter(model: SpecModel, dir: string, publicUrl?: string): WriteEmail {
  const pdf = createPdfRenderer(model, dir, publicUrl);
  const lang = emailLang(model);
  return async (db, tenantId, object, id, rule) => {
    const ctx = { tenantId };
    const source = createRecordSource(db, model, ctx);
    const m = await fillMessage(source, model, object, id, rule, {
      lang,
      roles: model.app.roles,
      userId: '',
    });
    if (!m) return undefined;
    const mail = { to: m.to, subject: m.subject, text: m.text, lang } as const;
    if (rule.print === undefined || !m.to.length) return mail;
    const content = await pdf(db, ctx, object, id, {
      view: rule.print,
      lang,
      paper: model.app.paper ?? 'A4',
    });
    if (!content) throw new Error(`no print '${rule.print}' of ${object} ${id}`);
    return { ...mail, file: { name: `${m.recordName}.pdf`, content } };
  };
}
