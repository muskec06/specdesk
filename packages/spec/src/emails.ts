// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Emails to people outside that nobody presses "Send" for (faz-28/01, D-277): `emails` in the
 * object file says when, to which address field and what. An admin turns each one on.
 */
import { z } from 'zod';
import { SEND_REF, SEND_TO_MAX } from './company-text.js';

/** `on: create`: a new record, unless it came with an import or corrects another one. */
export const EMAIL_ON_CREATE = 'create';

const ref = z.string().min(1);
/** One text, or one for each language of the app. */
const words = (max: number) =>
  z.union([
    z.string().min(1).max(max),
    z.record(z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/), z.string().min(1).max(max)),
  ]);

export const emailSchema = z.strictObject({
  /** `create` or a transition; without it `date` with `before` or `after`. */
  on: z.string().optional(),
  date: z.string().optional(),
  before: z.number().int().min(0).max(730).optional(),
  after: z.number().int().min(0).max(730).optional(),
  /** Which records, as in a row rule. */
  where: z.string().optional(),
  /** Text fields with the addresses: `email`, or `customer.email` through a link. */
  to: z.union([ref, z.array(ref).min(1).max(SEND_TO_MAX)]),
  /** A field that says `en`, `tr`, `de`: the language of somebody who is no member (D-401). */
  lang: z.string().optional(),
  /** Templates: `{field}`, `{link.field}`, `{company.name}`. */
  subject: words(200),
  text: words(5000),
  /** A print view whose PDF goes with it. */
  print: z.string().optional(),
});
export type EmailInput = z.infer<typeof emailSchema>;

export type EmailText = string | Record<string, string>;
/** The texts of a subject or a body, in whichever language. */
export const emailTexts = (x: EmailText): string[] =>
  typeof x === 'string' ? [x] : Object.values(x);
/** The one in `lang`, else in the first language of the app. */
export const emailIn = (x: EmailText, lang: string, first = 'en'): string =>
  typeof x === 'string' ? x : (x[lang] ?? x[first] ?? Object.values(x)[0] ?? '');
/** Whether it speaks a language in both: a text for everybody does not change with the reader. */
export const emailSpeaks = (e: Pick<EmailRule, 'subject' | 'text'>, lang: string): boolean =>
  [e.subject, e.text].every((x) => typeof x !== 'string' && Object.hasOwn(x, lang));

/** The language a field of a record says: `tr`, `tr-TR`, `EN`. */
export const langSaid = (v: unknown): string | undefined =>
  typeof v === 'string'
    ? /^([a-z]{2})(?:[-_][a-z]{2})?$/i.exec(v.trim())?.[1]!.toLowerCase()
    : undefined;

export interface EmailRule {
  name: string;
  on?: string;
  date?: string;
  before?: number;
  after?: number;
  where?: string;
  to: string[];
  lang?: string;
  /** One text for everybody, or by language: that of the member with this address, or of `lang`. */
  subject: EmailText;
  text: EmailText;
  print?: string;
}

/** The fields a rule sends, as written: `name`, `customer.email`; not `{company.name}`. */
export const emailRefs = (e: Pick<EmailRule, 'subject' | 'text'>): string[] => [
  ...new Set(
    [e.subject, e.text]
      .flatMap(emailTexts)
      .flatMap((x) => [...x.matchAll(SEND_REF)].map((m) => m[1]!))
      .filter((r) => !r.startsWith('company.')),
  ),
];

export function canonicalEmails(raw: Record<string, EmailInput>): EmailRule[] {
  return Object.entries(raw).map(([name, e]) => ({
    name,
    ...(e.on !== undefined ? { on: e.on } : {}),
    ...(e.date !== undefined ? { date: e.date } : {}),
    ...(e.before !== undefined ? { before: e.before } : {}),
    ...(e.after !== undefined ? { after: e.after } : {}),
    ...(e.where !== undefined ? { where: e.where } : {}),
    to: [e.to].flat(),
    ...(e.lang !== undefined ? { lang: e.lang } : {}),
    subject: e.subject,
    text: e.text,
    ...(e.print !== undefined ? { print: e.print } : {}),
  }));
}
