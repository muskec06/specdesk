// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio editor of public forms (faz-21/04d): `forms` in app.yaml read from the file text and
 * written back as patch ops, and what a new form needs before it can take a record.
 */
import {
  formRefusal,
  namesClash,
  neededFields,
  offerFirst,
  offerRefusal,
  type Field,
  type FormRefusal,
  type ObjectDef,
} from '@specdesk/spec/browser';
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node } from 'yaml';
import { label, type Lang } from '../i18n.js';
import {
  farRows,
  labelFor,
  labelOps,
  labelText,
  type LabelText,
  type PatchOp,
} from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export const FORM_TEXTS = ['label', 'intro', 'thanks'] as const;
export type FormText = (typeof FORM_TEXTS)[number];
export type SetValue = string | number | boolean | string[];

/** A text of a form, with the number of languages it is written in. */
export interface FormLabel extends LabelText {
  langs: number;
}

export interface FormRow {
  name: string;
  object: string;
  role: string;
  texts: Record<FormText, FormLabel>;
  fields: string[];
  required: string[];
  labels: Record<string, FormLabel>;
  set: Record<string, SetValue>;
  /** Links asked: the condition of the records on the list, and the fields shown of them. */
  offer: Record<string, { where: string; show: string[] }>;
  problems: StudioDiagnostic[];
}

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
const formLabel = (n: unknown, lang: Lang): FormLabel => ({
  ...labelText(n, lang),
  langs: isMap(n) ? n.items.length : n ? 1 : 0,
});
const list = (n: unknown): string[] => (isSeq(n) ? n.items.map(text).filter(Boolean) : []);

/** The forms in the text of app.yaml, each with the check messages in its lines. */
export function formRows(
  source: string,
  lang: Lang = 'en',
  diagnostics: StudioDiagnostic[] = [],
): FormRow[] {
  const lc = new LineCounter();
  const forms = parseDocument(source, { lineCounter: lc }).get('forms', true);
  if (!isMap(forms)) return [];
  const starts = forms.items.map((p) => lc.linePos((p.key as Node).range?.[0] ?? 0).line);
  const end = lc.linePos(forms.range?.[1] ?? 0).line;
  return forms.items.map((p, i) => {
    const f = isMap(p.value) ? p.value : undefined;
    const labels = f?.get('labels', true);
    const set = f?.get('set', true);
    const offer = f?.get('offer', true);
    const last = starts[i + 1] === undefined ? end : starts[i + 1]! - 1;
    return {
      name: text(p.key),
      object: text(f?.get('object', true)),
      role: text(f?.get('role', true)),
      texts: Object.fromEntries(
        FORM_TEXTS.map((k) => [k, formLabel(f?.get(k, true), lang)]),
      ) as FormRow['texts'],
      fields: list(f?.get('fields', true)),
      required: list(f?.get('required', true)),
      labels: isMap(labels)
        ? Object.fromEntries(labels.items.map((l) => [text(l.key), formLabel(l.value, lang)]))
        : {},
      set: isMap(set) ? (set.toJSON() as Record<string, SetValue>) : {},
      offer: isMap(offer)
        ? Object.fromEntries(
            offer.items.map((x) => {
              const v = isMap(x.value) ? x.value : undefined;
              return [
                text(x.key),
                { where: text(v?.get('where', true)), show: list(v?.get('show', true)) },
              ];
            }),
          )
        : {},
      problems: diagnostics.filter((d) => d.line >= starts[i]! && d.line <= last),
    };
  });
}

const at = (f: FormRow, key: string) => `forms.${f.name}.${key}`;

/** The last language of a text goes with the whole text, not leaving an empty map. */
const lastGoes = (cur: FormLabel, value: string) =>
  !value.trim() && cur.label !== '' && cur.langs <= 1;

export const formTextOps = (f: FormRow, key: FormText, value: string, lang: Lang): PatchOp[] =>
  lastGoes(f.texts[key], value)
    ? [{ at: at(f, key), remove: true }]
    : labelOps(at(f, key), f.texts[key], value, lang);

/** Ops that take `gone` out of a map of the form, and the map with its last entry. */
function dropOps(f: FormRow, key: 'labels' | 'set' | 'offer', gone: string): PatchOp[] {
  const names = Object.keys(f[key]);
  if (!names.includes(gone)) return [];
  return [{ at: names.length > 1 ? at(f, `${key}.${gone}`) : at(f, key), remove: true }];
}

export function requiredOps(f: FormRow, required: string[]): PatchOp[] {
  if (required.join() === f.required.join()) return [];
  const next = f.fields.filter((x) => required.includes(x));
  return [
    next.length ? { at: at(f, 'required'), set: next } : { at: at(f, 'required'), remove: true },
  ];
}

/** Other fields or another order; what the form says about a removed field goes with it. */
export function fieldsOps(
  f: FormRow,
  fields: string[],
  /** What a new link shows of its records at first. */
  shows: Record<string, string> = {},
): PatchOp[] | string {
  if (!fields.length) return 'a form asks at least one field';
  const gone = f.fields.filter((x) => !fields.includes(x));
  let left = f;
  const labels = gone.flatMap((g) => {
    const ops = dropOps(left, 'labels', g);
    const rest = Object.fromEntries(Object.entries(left.labels).filter(([k]) => k !== g));
    left = { ...left, labels: rest };
    return ops;
  });
  left = f;
  const offers = gone.flatMap((g) => {
    const ops = dropOps(left, 'offer', g);
    const rest = Object.fromEntries(Object.entries(left.offer).filter(([k]) => k !== g));
    left = { ...left, offer: rest };
    return ops;
  });
  const added = fields.flatMap((n) =>
    shows[n] && !f.fields.includes(n)
      ? [{ at: at(f, `offer.${n}`), set: { show: [shows[n]] } }]
      : [],
  );
  return [
    { at: at(f, 'fields'), set: fields },
    ...requiredOps(
      f,
      f.required.filter((x) => fields.includes(x)),
    ),
    ...labels,
    ...offers,
    ...added,
  ];
}

/** The fields everybody sees of the records on a list; at least one. */
export const offerShowOps = (f: FormRow, link: string, show: string[]): PatchOp[] | string =>
  show.length
    ? [{ at: at(f, `offer.${link}.show`), set: show }]
    : 'a list shows at least one field';

/** Which records are on a list; '' means all of them. */
export function offerWhereOps(f: FormRow, link: string, where: string): PatchOp[] {
  const was = f.offer[link]?.where ?? '';
  if (where === was) return [];
  const key = at(f, `offer.${link}.where`);
  return [where ? { at: key, set: where } : { at: key, remove: true }];
}

const NO_TEXT: FormLabel = {
  label: '',
  labelMap: false,
  labelMissing: false,
  labelFallback: '',
  langs: 0,
};

/** What the form calls a field; '' goes back to the field's own label. */
export function formLabelOps(f: FormRow, field: string, value: string, lang: Lang): PatchOp[] {
  const cur = f.labels[field] ?? NO_TEXT;
  return lastGoes(cur, value)
    ? dropOps(f, 'labels', field)
    : labelOps(at(f, `labels.${field}`), cur, value, lang);
}

/** A typed value as the spec writes it for the field. */
export function setValue(field: Field, value: string): SetValue {
  const v = value.trim();
  if (field.type === 'bool') return v === 'true';
  if (field.type === 'multiselect')
    return v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  // A wrong number stays as typed: the check says what is wrong with it.
  if (['int', 'decimal', 'money'].includes(field.type) && v && Number.isFinite(Number(v)))
    return Number(v);
  return v;
}

/** Sets a fixed value; '' takes it out. */
export function setOps(f: FormRow, field: Field, value: string): PatchOp[] {
  if (!value.trim()) return dropOps(f, 'set', field.name);
  const set = setValue(field, value);
  return String(f.set[field.name] ?? '') === String(set)
    ? []
    : [{ at: at(f, `set.${field.name}`), set }];
}

export const removeFormOps = (forms: FormRow[], name: string): PatchOp[] => [
  { at: forms.length > 1 ? `forms.${name}` : 'forms', remove: true },
];

/** The fields a form of `role` can ask, and why it cannot ask the others. */
export function askable(
  def: ObjectDef,
  role: string,
  /** For links: one without a field that can be shown is refused. */
  objects: readonly ObjectDef[] = [],
): {
  fields: Field[];
  refused: { name: string; why: FormRefusal }[];
  /** What the list of a link shows at first. */ shows: Record<string, string>;
} {
  const first = (f: Field) => {
    const target = f.type === 'link' ? objects.find((o) => o.name === f.to) : undefined;
    return target && offerFirst(target);
  };
  const why = (f: Field) => formRefusal(f, role, def.workflow?.field === f.name, Boolean(first(f)));
  return {
    shows: Object.fromEntries(
      def.fields.flatMap((f) => {
        const s = why(f) ? undefined : first(f);
        return s ? [[f.name, s]] : [];
      }),
    ),
    fields: def.fields.filter((f) => !why(f)),
    refused: def.fields.flatMap((f) => {
      const no = why(f);
      return no ? [{ name: f.name, why: no }] : [];
    }),
  };
}

/** The fields of a linked object a list may show. */
export const showable = (
  target: ObjectDef,
  objects: readonly ObjectDef[],
  lang: Lang,
): { name: string; text?: string }[] => [
  ...target.fields.filter((f) => !offerRefusal(f)).map((f) => ({ name: f.name })),
  // Over one link; what it leads to must not be a secret, and neither the link itself.
  ...farRows(
    target.fields.flatMap((f) =>
      f.type === 'link' &&
      f.to &&
      offerRefusal(f) === 'link' &&
      !offerRefusal({ ...f, type: 'text' })
        ? [{ name: f.name, to: f.to, text: label(f.label, lang) }]
        : [],
    ),
    objects,
    lang,
    1,
  )
    .filter((r) => !offerRefusal(r.field))
    .map((r) => ({ name: r.ref, text: r.text })),
];

/** Whether `role` creates records and does nothing else in the app. */
function createsOnly(role: string, objects: readonly ObjectDef[]): boolean {
  const rules = objects.flatMap((o) => o.permissions[role] ?? []);
  return (
    rules.length > 0 &&
    rules.every((p) => p.ops.length === 1 && p.ops[0] === 'create' && p.where === undefined)
  );
}

/** The role a new form writes as: one that only makes records, or a new one. */
export function formRole(roles: readonly string[], objects: readonly ObjectDef[]): string {
  const known = roles.find((r) => createsOnly(r, objects));
  if (known) return known;
  for (let i = 1; ; i++) {
    const name = i === 1 ? 'website' : `website_${i}`;
    if (!roles.includes(name) && !objects.some((o) => o.permissions[name])) return name;
  }
}

/** The file and the ops of one step of a new form. */
export interface FormStep {
  path: string;
  ops: PatchOp[];
}

/** Why an object cannot have a form. */
export type FormProblem =
  | { needs: { name: string; why: FormRefusal }[] }
  | { naming: string }
  /** Lists everybody would see, not agreed to yet. */
  | { opens: { name: string; object: string; show: string }[] };

/**
 * A new form: the role in app.yaml, its right to create, then the form, in this order, so that
 * the spec is valid after each step. Asks what the object needs, or else its first field.
 */
export function newFormSteps(
  form: {
    name: string;
    title: string;
    role: string;
    def: ObjectDef;
    objects?: readonly ObjectDef[];
    /** The maker knows that the lists of its links are public. */
    agreed?: boolean;
  },
  app: string,
  lang: Lang,
): FormStep[] | FormProblem {
  const { name, title, role, def } = form;
  if (namesClash(def.naming)) return { naming: def.naming! };
  const { fields, refused, shows } = askable(def, role, form.objects);
  const needed = neededFields(def.fields, def.naming, def.workflow);
  const no = refused.filter((r) => needed.includes(r.name));
  if (no.length) return { needs: no };
  const plain = fields.filter((f) => f.type !== 'link');
  const ask = needed.length ? needed : plain.slice(0, 1).map((f) => f.name);
  const opens = ask.flatMap((n) =>
    shows[n]
      ? [{ name: n, object: def.fields.find((f) => f.name === n)!.to!, show: shows[n] }]
      : [],
  );
  if (opens.length && !form.agreed) return { opens };
  if (!ask.length) return { needs: refused };
  const roles = parseDocument(app).get('roles', true);
  const listed = list(roles);
  const label = labelFor(title, lang);
  return [
    ...(isSeq(roles) && !listed.includes(role)
      ? [{ path: 'app.yaml', ops: [{ at: 'roles', set: [...listed, role] }] }]
      : []),
    ...(def.permissions[role]
      ? []
      : [
          {
            path: `objects/${def.name}.yaml`,
            ops: [{ at: `permissions.${role}`, set: ['create'] }],
          },
        ]),
    {
      path: 'app.yaml',
      ops: [
        {
          at: `forms.${name}`,
          set: {
            object: def.name,
            role,
            ...(label ? { label } : {}),
            fields: ask,
            ...(opens.length
              ? { offer: Object.fromEntries(opens.map((x) => [x.name, { show: [x.show] }])) }
              : {}),
          },
        },
      ],
    },
  ];
}
