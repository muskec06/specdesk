// SPDX-License-Identifier: AGPL-3.0-or-later
/** Checks of `emails` in an object file (faz-28/01). */
import { SEND_REF } from './company-text.js';
import { EMAIL_ON_CREATE, langSaid } from './emails.js';
import type { ParsedObject } from './load-fields.js';
import type { ViewDef } from './model.js';
import type { PathSeg } from './source.js';
import { didYouMean } from './util.js';
import { companyRef, farRef, type ObjectFields } from './view-fields.js';
import { stepNames } from './workflow.js';

/** SD054 and the reference codes of `emails`; `where` is checked by the caller. */
export function checkEmails(
  o: ParsedObject,
  views: readonly ViewDef[],
  objects: ObjectFields,
  checkWhere: (path: PathSeg[], where: string) => void,
): void {
  const fields = objects.get(o.def.object);
  if (!fields) return;
  for (const [name, e] of Object.entries(o.def.emails ?? {})) {
    const path = ['emails', name];
    const transitions = stepNames(o);
    const dated = e.date !== undefined || e.before !== undefined || e.after !== undefined;
    if ((e.on === undefined) === !dated)
      o.src.diag('SD054', path, `email '${name}' needs one of on and date`, { key: true });
    if (e.on !== undefined && e.on !== EMAIL_ON_CREATE && !transitions.includes(e.on))
      o.src.diag('SD054', [...path, 'on'], `'${e.on}' is not a transition of ${o.def.object}`, {
        hint: didYouMean(e.on, [EMAIL_ON_CREATE, ...transitions]),
      });
    if (e.on === EMAIL_ON_CREATE && transitions.includes(e.on))
      o.src.diag('SD054', [...path, 'on'], `'create' is a new record and a transition here`, {
        hint: 'give the transition another name',
      });
    if (dated && e.on === undefined) {
      const dates = o.fields.filter((f) => f.def.type === 'date' || f.def.type === 'datetime');
      if (e.date === undefined)
        o.src.diag('SD054', path, `email '${name}' needs the date it counts from`, { key: true });
      else if (!dates.some((f) => f.name === e.date))
        o.src.diag(
          'SD054',
          [...path, 'date'],
          `'${e.date}' is not a date field of ${o.def.object}`,
          {
            hint: didYouMean(
              e.date,
              dates.map((f) => f.name),
            ),
          },
        );
      if ((e.before === undefined) === (e.after === undefined))
        o.src.diag('SD054', path, `email '${name}' needs one of before and after`, { key: true });
    }
    if (e.where !== undefined) {
      if (/\$user\b/.test(e.where))
        o.src.diag('SD054', [...path, 'where'], 'nobody is signed in when it is sent');
      else checkWhere([...path, 'where'], e.where);
    }
    [e.to].flat().forEach((r, i) => {
      const p = [...path, 'to', ...(typeof e.to === 'string' ? [] : [i])];
      const info = farRef(o.src, p, r, fields, objects);
      if (info && info.type !== 'text')
        o.src.diag('VW003', p, `'${r}' is ${info.type}; an address comes from a text field`, {
          hint: 'use a field of type text, or one of a link: customer.email',
        });
    });
    if (e.lang !== undefined) {
      const p = [...path, 'lang'];
      const info = farRef(o.src, p, e.lang, fields, objects);
      if (info && info.type !== 'select' && info.type !== 'text')
        o.src.diag(
          'SD054',
          p,
          `'${e.lang}' is ${info.type}; a language comes from a select or text field`,
        );
      else if (info?.options && !info.options.some(langSaid))
        o.src.diag('SD054', p, `no option of '${e.lang}' is a language`, {
          hint: 'options: [en, tr]; label them as people read them',
        });
      if (typeof e.subject === 'string' || typeof e.text === 'string')
        o.src.diag('SD054', p, 'lang needs subject and text in each language', {
          hint: 'subject: { en: ..., tr: ... }, text: { en: ..., tr: ... }',
        });
    }
    for (const key of ['subject', 'text'] as const)
      for (const [lang, text] of typeof e[key] === 'string'
        ? [['', e[key]] as const]
        : Object.entries(e[key]))
        for (const [, r] of text.matchAll(SEND_REF)) {
          const at = [...path, key, ...(lang ? [lang] : [])];
          if (r!.startsWith('company.')) companyRef(o.src, at, r!.slice(8));
          else farRef(o.src, at, r!, fields, objects);
        }
    if (e.print !== undefined) {
      const prints = views.filter((v) => v.object === o.def.object && v.type === 'print');
      if (!prints.some((v) => v.name === e.print))
        o.src.diag(
          'SD054',
          [...path, 'print'],
          `'${e.print}' is not a print view of ${o.def.object}`,
          prints.length ? { hint: `views: ${prints.map((v) => v.name).join(', ')}` } : {},
        );
    }
  }
}
