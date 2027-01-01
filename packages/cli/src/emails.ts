// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Writes the emails that go by themselves (faz-28/01): the templates of the spec filled as the
 * platform, with the PDF of a print view.
 */
import { sql, type Db, type WriteEmail } from '@specdesk/core';
import { emailIn, emailSpeaks, langSaid, type EmailRule, type SpecModel } from '@specdesk/spec';
import { createPdfRenderer, createRecordSource, fillMessage } from '@specdesk/ui/node';

/** They go out in the first language of the app, unless a member with this address reads
 * another, or `lang` of the email names a field that says one. */
export const emailLang = (model: SpecModel): 'en' | 'tr' =>
  model.app.languages?.[0] === 'tr' ? 'tr' : 'en';

/** The rule with its texts in `lang`, for `fillMessage`. */
export const emailWords = (rule: EmailRule, lang: string, first: string) => ({
  ...rule,
  subject: emailIn(rule.subject, lang, first),
  text: emailIn(rule.text, lang, first),
});

/** The language everybody at these addresses has chosen; none when one is not a member. */
async function readerLang(
  db: Db,
  tenantId: string,
  to: readonly string[],
): Promise<'en' | 'tr' | undefined> {
  if (!to.length) return undefined;
  const all = [...new Set(to.map((x) => x.toLowerCase()))];
  const rows = await db.query<{ lang: string | null }>(sql`SELECT u.lang FROM sd_core.users u
    JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${tenantId} AND m.active
    WHERE u.active AND lower(u.email) = ANY(${all}::text[])`);
  const [one] = rows;
  if (rows.length !== all.length || rows.some((r) => r.lang !== one!.lang)) return undefined;
  return one!.lang === 'tr' || one!.lang === 'en' ? one!.lang : undefined;
}

export function emailWriter(model: SpecModel, dir: string, publicUrl?: string): WriteEmail {
  const pdf = createPdfRenderer(model, dir, publicUrl);
  const first = emailLang(model);
  return async (db, tenantId, object, id, rule) => {
    const ctx = { tenantId };
    const source = createRecordSource(db, model, ctx);
    const say = (lang: 'en' | 'tr') =>
      fillMessage(source, model, object, id, emailWords(rule, lang, first), {
        lang,
        roles: model.app.roles,
        userId: '',
      });
    let lang = first;
    let m = await say(first);
    if (!m) return undefined;
    // One text for everybody stays in its language, with its numbers and dates (D-371).
    const says = langSaid(m.lang);
    const reads =
      (await readerLang(db, tenantId, m.to)) ?? (says === 'tr' || says === 'en' ? says : undefined);
    if (reads && reads !== first && emailSpeaks(rule, reads)) {
      lang = reads;
      m = (await say(reads)) ?? m;
    }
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
