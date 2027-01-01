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
export const emailLang = (model: SpecModel): string => model.app.languages?.[0] ?? 'en';

/**
 * How values read in `lang`: dates, numbers and options in any language, the few words of the
 * platform (yes, 2 files, the PDF) in English where it is not Turkish (faz-45/04).
 */
export const writesIn = (lang: string): { lang: 'en' | 'tr'; locale?: string } =>
  lang === 'tr' || lang === 'en' ? { lang } : { lang: 'en', locale: lang };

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

type Said = NonNullable<Awaited<ReturnType<typeof fillMessage>>> & { lang: string };

/**
 * An email in the language it goes out in: that of its reader when they are a member, else the one
 * `lang` names, else the first of the app. One text for everybody stays in its language, with its
 * numbers and dates (D-371).
 */
export async function writtenEmail(
  db: Db,
  tenantId: string,
  model: SpecModel,
  rule: EmailRule,
  fill: (rule: ReturnType<typeof emailWords>, lang: string) => ReturnType<typeof fillMessage>,
): Promise<Said | undefined> {
  const first = emailLang(model);
  const m = await fill(emailWords(rule, first, first), first);
  if (!m) return undefined;
  const reads = (await readerLang(db, tenantId, m.to)) ?? langSaid(m.lang);
  const other =
    reads && reads !== first && emailSpeaks(rule, reads)
      ? await fill(emailWords(rule, reads, first), reads)
      : undefined;
  return other ? { ...other, lang: reads! } : { ...m, lang: first };
}

export function emailWriter(model: SpecModel, dir: string, publicUrl?: string): WriteEmail {
  const pdf = createPdfRenderer(model, dir, publicUrl);
  return async (db, tenantId, object, id, rule) => {
    const ctx = { tenantId };
    const source = createRecordSource(db, model, ctx);
    const m = await writtenEmail(db, tenantId, model, rule, (words, lang) =>
      fillMessage(source, model, object, id, words, {
        ...writesIn(lang),
        roles: model.app.roles,
        userId: '',
      }),
    );
    if (!m) return undefined;
    const { lang } = m;
    const mail = { to: m.to, subject: m.subject, text: m.text, lang } as const;
    if (rule.print === undefined || !m.to.length) return mail;
    const content = await pdf(db, ctx, object, id, {
      view: rule.print,
      lang: writesIn(lang).lang,
      paper: model.app.paper ?? 'A4',
    });
    if (!content) throw new Error(`no print '${rule.print}' of ${object} ${id}`);
    return { ...mail, file: { name: `${m.recordName}.pdf`, content } };
  };
}
