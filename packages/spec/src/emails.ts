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
  /** Templates: `{field}`, `{link.field}`, `{company.name}`. */
  subject: z.string().min(1).max(200),
  text: z.string().min(1).max(5000),
  /** A print view whose PDF goes with it. */
  print: z.string().optional(),
});
export type EmailInput = z.infer<typeof emailSchema>;

export interface EmailRule {
  name: string;
  on?: string;
  date?: string;
  before?: number;
  after?: number;
  where?: string;
  to: string[];
  subject: string;
  text: string;
  print?: string;
}

/** The fields a rule sends, as written: `name`, `customer.email`; not `{company.name}`. */
export const emailRefs = (e: Pick<EmailRule, 'subject' | 'text'>): string[] => [
  ...new Set(
    [e.subject, e.text]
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
    subject: e.subject,
    text: e.text,
    ...(e.print !== undefined ? { print: e.print } : {}),
  }));
}
