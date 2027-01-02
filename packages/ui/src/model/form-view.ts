// SPDX-License-Identifier: AGPL-3.0-or-later
/** The model of a form: fields, sections, transitions, related lists, comments, and what it loads. */
import {
  access,
  allows,
  amendBlocker,
  brokenChecks,
  can,
  checkText,
  computeRows,
  computeTop,
  copyValues,
  defaultValue,
  hasComputed,
  isLocked,
  currentParts,
  isReplaced,
  localDate,
  readsOf,
  rowWorkedOut,
  transitionsFrom,
  workedOut,
  type Access,
  type CheckRule,
  type Field,
  type FormSection,
  type ObjectDef,
  type SpecModel,
  type Transition,
} from '@specdesk/spec/browser';
import { label, t, t as tr, type Lang } from '../i18n.js';
import { activityModels, tamperedText, type ActivityModel } from './activity.js';
import { clockValue } from './clock.js';
import type { CodeModel } from './codes.js';
import { widgetText } from './components.js';
import { matches } from './filters.js';
import { alignOf, formatValue, recordTitle, type FormatOptions } from './format.js';
import type { ListViewModel } from './list-view.js';
import { loadParts, PART_ROWS, partOf, rowRights, withParts } from './part-rows.js';
import { fitsNow } from './patterns.js';
import { roleLabel } from './role-label.js';
import { sayIssue } from './say-error.js';
import type {
  ApiIssue,
  ApprovalState,
  AssignmentItem,
  CommentItem,
  DataSource,
  DocLike,
  NamedUser,
} from './source.js';
import {
  cell,
  defaultColumns,
  fieldAt,
  findView,
  fmtOf,
  linkTargets,
  LIST_SKIP,
  loadShown,
  loadTitles,
  objectCell,
  objectDef,
  replacedBadge,
  type Cell,
  type Column,
  type ViewOptions,
} from './views.js';
import { stateBadge, type StateBadge, type StateTone } from './workflow.js';

export const ACTIVITY_PAGE = 10;

/**
 * Runs a bulk action one row at a time through the normal record API, so every row gets
 * its own permission, validation and version check; failures do not stop the rest.
 */
/** The code the API gives each kind of blocker. */
const BLOCKED = {
  state: 'DV015',
  role: 'PE001',
  if: 'DV016',
  require: 'DV017',
  approval: 'DV027',
  not_by: 'DV031',
} as const;

export interface FormField {
  name: string;
  label: string;
  type: Field['type'];
  required: boolean;
  /** Not editable here: readonly, computed or no write permission. */
  readonly: boolean;
  /** A computed field (D-066): shown, never sent. */
  computed?: boolean;
  /** App component that shows the value (faz-12/04b); `text` is its text form. */
  widget?: string;
  /**
   * A default that is worked out (D-382), where it can be typed over: what it gives now, and
   * whether the field says something else.
   */
  worked?: { text: string; typed: boolean };
  value: unknown;
  text: string;
  /** Drawn under the value (D-312). */
  drawn?: CodeModel;
  /** `CODE message` of the first issue at this field. */
  error?: string;
  options?: { value: string; label: string }[];
  badges?: Cell['badges'];
  /** Meaning of a select's value (D-203). */
  tone?: StateTone;
  link?: { object: string; href?: string };
  table?: {
    columns: Column[];
    /** `errors`: `field: CODE message` lines; `issues`: the same by child field. */
    rows: {
      cells: Cell[];
      errors: string[];
      issues: Record<string, string>;
      /** As `worked` of a field, by child field. */
      worked?: Record<string, NonNullable<FormField['worked']>>;
      /** Of a record that is a row: it may not be changed, or not be taken away. */
      fixed?: true;
      stays?: true;
    }[];
    /** The rows are records of this object, saved with this one (faz-47/02b). */
    part?: { object: string; add: boolean };
  };
}

/** A form section or tab with the names of its shown fields, in order. */
export interface FormSectionModel {
  kind: FormSection['kind'];
  label?: string;
  columns: FormSection['columns'];
  fields: string[];
}

/** Where a copy comes from. `left`: labels of fields that had a value and start empty. */
export interface CopyOrigin {
  title: string;
  href: string;
  left: string[];
}

export interface FormViewModel {
  kind: 'form';
  /** Layout of `fields` (one unlabeled section when the object has no form view). */
  sections: FormSectionModel[];
  object: string;
  mode: 'create' | 'edit';
  id?: string;
  title: string;
  /** Its number, when the title is something else. */
  number?: string;
  version?: number;
  fields: FormField[];
  /** Issues not tied to a shown field: `target CODE message`. */
  errors: string[];
  canSave: boolean;
  /** The workflow is over: values are shown to read until the user asks to edit (D-225). */
  reading?: true;
  /** Names of up to four fields shown under the title: the list's columns with a value. */
  summary?: string[];
  canDelete: boolean;
  /** Screen of a new record with this one's values (edit mode, may create; faz-21/01). */
  copyHref?: string;
  /** The record may come back on a rhythm (edit mode, may create; faz-23/03). */
  canRepeat?: true;
  /** The alerts of its live values (D-345; edit mode, for the text form). */
  silence?: { told: boolean; silenced?: string };
  /** Its live values, for the text. */
  signals?: { label: string; text: string; old?: string }[];
  /** The user may replace the record with a corrected one (edit mode, D-250). */
  canAmend?: true;
  /** The record this one corrects, and the one that took its place. */
  corrects?: { name: string; href: string };
  replacedBy?: { name: string; href: string };
  /** Its state lets nobody change it (D-253). */
  locked?: boolean;
  /** The record it belongs to is closed, and so is this (D-403): `state` by its label. */
  closedBy?: { name: string; href: string; state?: string };
  /** Create mode: the record the values come from, and the fields it does not hand on. */
  copyOf?: CopyOrigin;
  /** Workflow transitions from the record's current state (edit mode, D-073). */
  transitions?: TransitionModel[];
  /** Transitions that need several people, whoever may run them (D-254). */
  approvals?: ApprovalModel[];
  /** The record's workflow state as a badge (edit mode, D-074). */
  state?: StateBadge;
  /** Records linking to this one (form view `related`, edit mode; filled by loadFormView). */
  related?: RelatedListModel[];
  /** Comments, oldest first (edit mode, faz-15/01b; filled by loadFormView). */
  comments?: CommentModel[];
  /** Assignments, open first (edit mode, faz-15/02b; filled by loadFormView). */
  assignments?: AssignmentModel[];
  /** Latest activity, newest first (edit mode, faz-15/03b; filled by loadFormView). */
  activity?: ActivityModel[];
  /** The record's code, as the form view asks for it (edit mode, D-312). */
  drawn?: CodeModel;
  /** The history does not fit: it was changed in the database itself (faz-32/08). */
  tampered?: string;
  /** Older activity exists. */
  activityMore?: boolean;
}

/** An assignment as screens show it. */
export interface AssignmentModel {
  id: string;
  user: string;
  email: string;
  /** Due date as shown, or undefined. */
  due?: string;
  /** Raw due date, YYYY-MM-DD. */
  dueDate: string | null;
  overdue: boolean;
  done: boolean;
  mine: boolean;
}

/** The options of a view in the app's time zone (D-240), unless they name another. */
export function inZone(model: SpecModel, o: ViewOptions): ViewOptions {
  const zone = o.timeZone ?? model.app.timezone;
  return zone ? { ...o, timeZone: zone } : o;
}

/** Today's date (YYYY-MM-DD) in the time zone, by the view's clock. */
export const todayIn = (o: ViewOptions): string => localDate(o.now ?? new Date(), o.timeZone);

/** Assignments as screens show them: name, local due date, overdue when open and past due. */
export function assignmentModels(items: AssignmentItem[], o: ViewOptions): AssignmentModel[] {
  const fmt: FormatOptions = { lang: o.lang, ...(o.timeZone ? { timeZone: o.timeZone } : {}) };
  const due: Field = { name: 'due', type: 'date', label: {}, required: false } as Field;
  const today = todayIn(o);
  return items.map((a) => ({
    id: a.id,
    user: a.user.name ?? a.user.email,
    email: a.user.email,
    ...(a.due_date ? { due: formatValue(due, a.due_date, fmt) } : {}),
    dueDate: a.due_date,
    overdue: !a.done_at && a.due_date !== null && a.due_date < today,
    done: a.done_at !== null,
    mine: a.mine,
  }));
}

/** A comment as screens show it. */
export interface CommentModel {
  id: string;
  author: string;
  at: string;
  body: string;
  edited: boolean;
  mine: boolean;
}

/** Comments of a record as screens show them: author name, local time. */
export function commentModels(items: CommentItem[], o: ViewOptions): CommentModel[] {
  const fmt: FormatOptions = { lang: o.lang, ...(o.timeZone ? { timeZone: o.timeZone } : {}) };
  const at: Field = { name: 'at', type: 'datetime', label: {}, required: false } as Field;
  return items.map((c) => ({
    id: c.id,
    author: c.author ? (c.author.name ?? c.author.email) : t('comments.removedUser', o.lang),
    at: formatValue(at, c.created_at, fmt),
    body: c.body,
    edited: c.edited_at !== null,
    mine: c.mine,
  }));
}

/** A transition button: runs when allowed; otherwise `reason` says why not. */
export interface TransitionModel {
  name: string;
  label: string;
  to: string;
  /** The state it leads to, in words. */
  toLabel: string;
  allowed: boolean;
  reason?: string;
  /** Fields the transition sets (the form asks before running it). */
  sets: string[];
  /** Run for somebody the user stands in for (faz-24/03c): their id. */
  behalf?: string;
  /** Print view to send once it ran (faz-25/05). */
  send?: string;
}

/** A transition that needs several people, and who approved so far (D-254). */
export interface ApprovalModel {
  name: string;
  label: string;
  have: number;
  need: number;
  text: string;
}

/** A list of the records of another object that link to the form's record. */
export interface RelatedListModel {
  object: string;
  linkField: string;
  title: string;
  columns: Column[];
  rows: ListViewModel['rows'];
  total: number;
  /** The full list, filtered to this record. */
  href: string;
  /** Create with the link pre-filled; absent without create permission. */
  newHref?: string;
}

/** Rows a related list shows on a form. */
export const RELATED_LIMIT = 5;

/**
 * What a longer form says under its title: the columns the app picked for its list, without the
 * title and the state, which stand above. A short form shows them all at once anyway.
 */
function summaryOf(model: SpecModel, def: ObjectDef, vm: FormViewModel): string[] {
  const own = vm.sections.filter((s) => s.fields.some((n) => partOf(n) === undefined));
  if (own.length < 2 && vm.fields.length <= 8) return [];
  const list = findView(model, def.name, 'list');
  const columns = list?.type === 'list' && list.columns ? list.columns : defaultColumns(def);
  return columns
    .filter((n) => {
      const f = vm.fields.find((x) => x.name === n);
      return (
        f?.text && n !== def.title_field && n !== def.workflow?.field && !LIST_SKIP.has(f.type)
      );
    })
    .slice(0, 4);
}

const formDefOf = (model: SpecModel, object: string) => {
  const v = findView(model, object, 'form');
  return v?.type === 'form' ? v : undefined;
};

/** The fields behind links that the layout of the form names (faz-29/03c). */
export const farOfForm = (model: SpecModel, object: string): string[] =>
  (formDefOf(model, object)?.layout ?? []).flatMap((s) => s.fields.filter((n) => n.includes('.')));

export interface FormFar {
  /** The links as they were followed, and the values under their paths. */
  doc: Record<string, unknown>;
  titles: Map<string, string>;
}

/** Reads them for a form whose links have the values in `doc`. */
export async function loadFormFar(
  source: DataSource,
  model: SpecModel,
  object: string,
  doc: Record<string, unknown>,
): Promise<FormFar> {
  const names = farOfForm(model, object);
  const from = { id: '', record_name: '', version: 0, ...doc };
  const { rows, titles } = await loadShown(source, model, objectDef(model, object), [from], names);
  return { doc: rows[0]!, titles };
}

/** Form screen data; `doc` undefined = create mode; `values` = unsaved edits. */
export function formView(
  model: SpecModel,
  object: string,
  doc: DocLike | undefined,
  o: ViewOptions,
  extra: {
    values?: Record<string, unknown>;
    issues?: ApiIssue[];
    titles?: Map<string, string>;
    /** The record this one belongs to, when the user may read it. */
    owner?: DocLike;
    /** Create mode: starting values instead of defaults (e.g. a link from a related list). */
    prefill?: Record<string, unknown>;
    copyOf?: CopyOrigin;
    /** Fields to type in also when the workflow is over. */
    edit?: boolean;
    /** Approvals given so far, by transition (D-254). */
    approvals?: Map<string, GivenApprovals>;
    barred?: Map<string, string>;
    elsewhere?: Set<string>;
    /** People the user may run a transition for, by its name (faz-24/03c). */
    behalf?: Map<string, NamedUser[]>;
    /** What the layout names behind links (`loadFormFar`). */
    far?: FormFar;
  } = {},
): FormViewModel {
  const def = objectDef(model, object);
  const fmt = fmtOf(model, o, extra.titles ?? new Map());
  const mine = (a: Access): boolean =>
    !!doc && allows(def, a, doc, { userId: o.userId, now: o.now, assumeLinked: true });
  const replaced = !!doc && isReplaced(doc);
  const locked = !!doc && !replaced && isLocked(def, doc);
  const part = def.fields.find((f) => f.belongs);
  const whole = part && doc && extra.owner ? objectDef(model, part.to!) : undefined;
  const closed =
    !!whole && (isLocked(whole, extra.owner!) || isReplaced(extra.owner!))
      ? extra.owner
      : undefined;
  const canWrite = doc
    ? !replaced && !locked && !closed && mine(access(def, o.roles, 'update'))
    : can(def, o.roles, 'create');
  let issues = [...(extra.issues ?? [])];
  const used = new Set<ApiIssue>();
  const issueAt = (target: string): string | undefined => {
    const i = issues.find((x) => x.target === target);
    if (!i) return undefined;
    used.add(i);
    return `${i.code} ${i.message}`;
  };
  const now = o.now ?? new Date();
  const valueOf = (f: Field): unknown =>
    extra.values && f.name in extra.values
      ? extra.values[f.name]
      : doc
        ? doc[f.name]
        : extra.prefill && f.name in extra.prefill
          ? extra.prefill[f.name]
          : def.workflow?.field === f.name
            ? def.workflow.initial // what the server stores on insert (faz-9/08b)
            : f.rollup
              ? 0 // nothing links to a new record yet (D-279)
              : defaultValue(f, now, def.timezone);

  // Live computed values (D-066) while creating or editing: the server stores the same.
  const editing = !doc || (extra.values !== undefined && Object.keys(extra.values).length > 0);
  const reading =
    canWrite &&
    !editing &&
    !extra.edit &&
    !!def.workflow?.final.includes(String(doc[def.workflow.field]));
  let live: Record<string, unknown> | undefined;
  if (editing && hasComputed(def)) {
    live = Object.fromEntries(def.fields.map((f) => [f.name, valueOf(f)]));
    const record = { ...doc, ...live };
    for (const { name, type } of def.fields) {
      const v = live[name];
      if (type === 'table' && Array.isArray(v))
        live[name] = computeRows(
          def,
          name,
          (v as Record<string, unknown>[]).map((r) => ({ ...r })),
          now,
          record,
          { rows: doc?.[name] as Record<string, unknown>[], was: doc },
        );
    }
    const typed = new Set(
      Object.entries(extra.values ?? {}).flatMap(([k, v]) => (v === null || v === '' ? [] : [k])),
    );
    Object.assign(live, computeTop(def, { ...doc, ...live }, now, doc && { doc, typed }));
  }

  // What its amounts are in: the currency as chosen now.
  const cur = def.fields.find((f) => f.name === def.currency?.field);
  const priced = cur && { [cur.name]: live ? live[cur.name] : (valueOf(cur) ?? null) };

  // The rules between fields as soon as somebody typed a value they read; the server asks as well.
  if (def.checks && editing) {
    const typedIn = Object.keys(extra.values ?? {});
    const whole = Object.fromEntries(def.fields.map((f) => [f.name, valueOf(f)]));
    const asked = { ...doc, ...whole, ...live };
    const broken = brokenChecks(def, asked, undefined, now);
    const said = (c: CheckRule) => checkText(c, model.app.languages?.[0]);
    // One the server refused is over once it holds.
    issues = issues.filter((i) => i.code !== 'DV029' || broken.some((c) => said(c) === i.message));
    for (const c of brokenChecks(def, asked, doc, now)) {
      const target = `${object}.${c.field}`;
      const touched = readsOf(c.must).some(
        (n) => typedIn.includes(n) || (doc && def.fields.find((f) => f.name === n)?.computed),
      );
      if (touched && !issues.some((i) => i.target === target))
        issues.push({ target, code: 'DV029', message: said(c) });
    }
  }

  // A text that can no longer fit its pattern, while it is typed; half of one is no mistake yet.
  const fits = fitsNow();
  if (editing && fits) {
    const ask = (f: Field, value: unknown, target: string) => {
      if (f.pattern === undefined || typeof value !== 'string' || value === '') return;
      const state = fits(f.pattern, value);
      if (state === 'yes') issues = issues.filter((i) => i.code !== 'DV030' || i.target !== target);
      else if (state === 'no' && !issues.some((i) => i.target === target))
        issues = [
          ...issues,
          { target, code: 'DV030', message: checkText({ message: f.pattern_message ?? {} }) },
        ];
    };
    for (const f of def.fields) {
      const typed = extra.values?.[f.name];
      if (typed === undefined) continue;
      ask(f, typed, `${object}.${f.name}`);
      if (f.fields && Array.isArray(typed))
        (typed as Record<string, unknown>[]).forEach((r, i) => {
          for (const c of f.fields!) ask(c, r[c.name], `${object}.${f.name}[${i}].${c.name}`);
        });
    }
  }

  // Parts are typed here when the record can be; else they are a list of their own.
  const typed = (f: Field) =>
    partOf(f.name) === undefined || (canWrite && !reading && (!doc || Array.isArray(doc[f.name])));
  const fields: FormField[] = def.fields
    .filter((f) => !f.hidden && typed(f))
    .map((f) => {
      const value = live ? live[f.name] : valueOf(f);
      const ff: FormField = {
        name: f.name,
        label: label(f.label, o.lang),
        type: f.type,
        required: f.required && f.worked === undefined,
        readonly: !canWrite || reading || f.readonly || f.computed !== undefined,
        value,
        text: widgetText(def, f, value, doc, fmt) ?? formatValue(f, value, fmt, priced),
      };
      if (f.widget) ff.widget = f.widget;
      if (f.code && typeof value === 'string' && value) ff.drawn = { kind: f.code, text: value };
      const { badges, tone } = objectCell(def, f, value, fmt);
      if (badges) ff.badges = badges;
      if (tone) ff.tone = tone;
      if (f.computed !== undefined || f.rollup || f.live) ff.computed = true;
      if (f.worked !== undefined && !ff.readonly) {
        const w = workedOut(def, f.name, { ...doc, ...live }, now)!;
        ff.worked = { text: formatValue(f, w.value, fmt, priced), typed: !w.same };
      }
      const err = issueAt(`${object}.${f.name}`);
      if (err) ff.error = err;
      if (f.options)
        ff.options = f.options.map((x) => ({ value: x.value, label: label(x.label, o.lang) }));
      if (f.type === 'link' && f.to) {
        ff.link = { object: f.to };
        if (typeof value === 'string' && f.to !== 'user') ff.link.href = `/${f.to}/${value}`;
      }
      if (f.type === 'table') {
        const cols = (f.fields ?? []).filter((c) => !c.hidden);
        const rows = Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
        const of = partOf(f.name);
        const part = of === undefined ? undefined : objectDef(model, of);
        ff.table = {
          ...(part ? { part: { object: part.name, add: can(part, o.roles, 'create') } } : {}),
          columns: cols.map((c) => ({
            field: c.name,
            label: label(c.label, o.lang),
            type: c.type,
            align: alignOf(c),
          })),
          rows: rows.map((r, i) => {
            const issues: Record<string, string> = {};
            for (const c of cols) {
              const e = issueAt(`${object}.${f.name}[${i}].${c.name}`);
              if (e) issues[c.name] = e;
            }
            const worked = ff.readonly
              ? []
              : [...rowWorkedOut(def, f.name, r, now, { ...doc, ...live })].map(([k, w]) => {
                  const text = formatValue(
                    f.fields!.find((c) => c.name === k)!,
                    w.value,
                    fmt,
                    priced,
                  );
                  return [k, { text, typed: !w.same }] as const;
                });
            return {
              ...(worked.length ? { worked: Object.fromEntries(worked) } : {}),
              ...(part ? rowRights(part, r, o) : {}),
              cells: cols.map((c) => cell(c, r[c.name], fmt, priced)),
              errors: Object.entries(issues).map(([k, e]) => `${k}: ${e}`),
              issues,
            };
          }),
        };
      }
      return ff;
    });

  // Form view (D-052): rules on the current values, then sections in layout order.
  const formDef = formDefOf(model, object);
  const vals: Record<string, unknown> = Object.fromEntries(fields.map((f) => [f.name, f.value]));
  const hidden = new Set<string>();
  const who = { userId: o.userId, now: o.now };
  for (const [name, r] of Object.entries(formDef?.rules ?? {})) {
    const f = fields.find((x) => x.name === name);
    if (!f) continue;
    if (r.show_if && !matches(r.show_if, vals, def, who)) hidden.add(name);
    if (r.require_if && matches(r.require_if, vals, def, who)) f.required = true;
  }
  const shown = fields.filter((f) => !hidden.has(f.name) && partOf(f.name) === undefined);
  const parts = fields.filter((f) => partOf(f.name) !== undefined);
  // Values behind links are only shown; those of a link that changed since are not its own.
  for (const name of farOfForm(model, object)) {
    const f = fieldAt(model, def, name, o.lang);
    const first = name.split('.')[0]!;
    const same = extra.far && extra.far.doc[first] === fields.find((x) => x.name === first)?.value;
    const value = same ? extra.far!.doc[name] : undefined;
    const c = cell(f, value, fmtOf(model, o, extra.far?.titles ?? new Map()), extra.far?.doc);
    if (hidden.has(first)) continue;
    shown.push({
      name,
      label: label(f.label, o.lang),
      type: f.type,
      required: false,
      readonly: true,
      computed: true,
      value,
      text: c.text,
      ...(f.code && typeof value === 'string' && value
        ? { drawn: { kind: f.code, text: value } }
        : {}),
      ...(c.badges ? { badges: c.badges } : {}),
      ...(c.tone ? { tone: c.tone } : {}),
      ...(f.type === 'link' && f.to && typeof value === 'string'
        ? { link: { object: f.to, ...(f.to === 'user' ? {} : { href: `/${f.to}/${value}` }) } }
        : {}),
    });
  }
  let sections: FormSectionModel[] = [
    { kind: 'section', columns: 2, fields: shown.map((f) => f.name) },
  ];
  if (formDef?.layout) {
    const used = new Set<string>();
    const has = (n: string) => shown.some((f) => f.name === n);
    sections = formDef.layout.map((sec) => {
      const out: FormSectionModel = {
        kind: sec.kind,
        columns: sec.columns,
        fields: sec.fields.filter((n) => (used.add(n), has(n))),
      };
      if (sec.label) out.label = label(sec.label, o.lang);
      return out;
    });
    const rest = shown.filter((f) => !used.has(f.name)).map((f) => f.name);
    if (rest.length)
      sections.push({ kind: 'section', columns: 2, label: t('form.other', o.lang), fields: rest });
  }
  for (const f of parts)
    sections.push({ kind: 'section', columns: 1, label: f.label, fields: [f.name] });
  const ordered = sections.flatMap((sec) =>
    sec.fields.map((n) => [...shown, ...parts].find((f) => f.name === n)!),
  );

  const vm: FormViewModel = {
    kind: 'form',
    sections,
    object,
    mode: doc ? 'edit' : 'create',
    title: doc
      ? recordTitle(def, doc)
      : t('form.new', o.lang, { object: label(def.label, o.lang) }),
    fields: ordered,
    errors: issues.filter((i) => !used.has(i)).map((i) => `${i.target} ${i.code} ${i.message}`),
    canSave: canWrite,
    canDelete: !replaced && !locked && !closed && mine(access(def, o.roles, 'delete')),
  };
  if (doc) {
    vm.id = doc.id;
    vm.version = doc.version;
    if (def.naming && ![doc.id, vm.title].includes(doc.record_name)) vm.number = doc.record_name;
    if (reading) vm.reading = true;
    if (formDef?.code)
      vm.drawn =
        formDef.code === 'qr'
          ? { kind: 'qr', text: `/${object}/${doc.id}`, path: true }
          : { kind: 'code128', text: doc.record_name };
    const summary = summaryOf(model, def, vm);
    if (summary.length > 1) vm.summary = summary;
    if (can(def, o.roles, 'create')) vm.copyHref = copyHref(object, doc.id);
    if (def.repeat && !replaced && can(def, o.roles, 'create')) vm.canRepeat = true;
    const other = (key: string) => {
      const to = def.workflow?.amend ? doc[key] : undefined;
      const name = typeof to === 'string' ? extra.titles?.get(`record:${to}`) : undefined;
      return name === undefined ? undefined : { name, href: `/${object}/${String(to)}` };
    };
    const [corrects, replacedBy] = [other('amends'), other('replaced_by')];
    if (corrects) vm.corrects = corrects;
    if (replacedBy) vm.replacedBy = replacedBy;
    if (locked) vm.locked = true;
    if (closed && whole) {
      const state = isReplaced(closed)
        ? replacedBadge(o.lang)
        : stateBadge(whole, closed[whole.workflow!.field], o.lang);
      vm.closedBy = {
        name: `${label(whole.label, o.lang)} ${recordTitle(whole, closed)}`,
        href: `/${whole.name}/${closed.id}`,
        ...(state ? { state: state.label } : {}),
      };
    }
    if (
      can(def, o.roles, 'create') &&
      !amendBlocker(def, doc, { userId: o.userId, roles: o.roles, assumeLinked: true })
    )
      vm.canAmend = true;
    if (def.workflow) {
      const badge = replaced
        ? replacedBadge(o.lang)
        : stateBadge(def, doc[def.workflow.field], o.lang);
      if (badge) vm.state = badge;
      const actor = { userId: o.userId, roles: o.roles, assumeLinked: true };
      // Transitions of other roles are left out: nothing the user does here makes them run.
      const own = transitionsFrom(def, doc, actor, now).filter(
        (x) =>
          !x.blockers.some((b) => b.kind === 'role') && !extra.elsewhere?.has(x.transition.name),
      );
      // It only runs, and writes its fields, with the last approval.
      const sets = (t: Transition) => {
        const state = extra.approvals?.get(t.name);
        if (state && state.need - state.have > 1) return [];
        return Object.keys(t.set ?? {}).map((n) =>
          label(def.fields.find((f) => f.name === n)?.label ?? { en: n }, o.lang),
        );
      };
      const states = def.fields.find((f) => f.name === def.workflow!.field)?.options;
      const stateLabel = (s: string) =>
        label(states?.find((x) => x.value === s)?.label ?? { en: s }, o.lang);
      vm.transitions = own.map(({ transition: t, blockers }) => {
        const m: TransitionModel = {
          name: t.name,
          label: label(t.label, o.lang),
          to: t.to,
          toLabel: stateLabel(t.to),
          allowed: blockers.length === 0,
          sets: sets(t),
          ...(t.send ? { send: t.send } : {}),
        };
        if (blockers.length)
          m.reason = blockers
            .map((b) =>
              sayIssue(
                { target: object, code: BLOCKED[b.kind], message: b.message },
                o.lang,
                model,
              ),
            )
            .join(' ');
        // Who ran what is in the history, which only the server reads.
        const barred = extra.barred?.get(t.name);
        if (barred && m.allowed) {
          m.allowed = false;
          m.reason = sayIssue({ target: object, code: 'DV031', message: barred }, o.lang, model);
        }
        const state = extra.approvals?.get(t.name);
        if (state && m.allowed && state.blocked) {
          m.allowed = false;
          m.reason = state.mine
            ? tr('approval.mine', o.lang)
            : tr('approval.waits', o.lang, {
                roles: state.missing.map((r) => roleLabel(r, model.app, o.lang)).join(', '),
              });
        }
        return m;
      });
      const from = transitionsFrom(def, doc, {}, now).map((x) => x.transition);
      for (const t of from) {
        const state = extra.approvals?.get(t.name);
        if (state)
          (vm.approvals ??= []).push({
            name: t.name,
            label: label(t.label, o.lang),
            have: state.have,
            need: state.need,
            text: approvalText(state, o, fmt, model),
          });
        for (const p of extra.behalf?.get(t.name) ?? [])
          vm.transitions.push({
            name: t.name,
            label: tr('approval.forButton', o.lang, {
              name: label(t.label, o.lang),
              person: p.name ?? p.email,
            }),
            to: t.to,
            toLabel: stateLabel(t.to),
            allowed: true,
            sets: sets(t),
            behalf: p.id,
            ...(t.send ? { send: t.send } : {}),
          });
      }
    }
  } else if (extra.copyOf) vm.copyOf = extra.copyOf;
  return vm;
}

/** `blocked`: the user cannot help it on, having approved or standing for no role still needed. */
type GivenApprovals = ApprovalState & { blocked: boolean };

/** Who approved, and who is still needed: "1 of 2 · Ada (24 Dec) · waits for: director". */
function approvalText(
  s: ApprovalState,
  o: ViewOptions,
  fmt: ReturnType<typeof fmtOf>,
  model: SpecModel,
): string {
  const at: Field = { name: 'at', type: 'datetime', label: {}, required: false } as Field;
  return [
    tr('approval.count', o.lang, { have: String(s.have), need: String(s.need) }),
    ...s.given.map(
      (g) =>
        `${g.user.name ?? g.user.email}${g.for ? ` ${tr('approval.for', o.lang, { person: g.for.name ?? g.for.email })}` : ''} (${formatValue(at, g.at, fmt)})`,
    ),
    ...(s.missing.length
      ? [
          tr('approval.waits', o.lang, {
            roles: s.missing.map((r) => roleLabel(r, model.app, o.lang)).join(', '),
          }),
        ]
      : []),
  ].join(' · ');
}

/** Loads a record (or none, for create) with link titles, then builds the view model. */
export async function loadFormView(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string | undefined,
  o: ViewOptions,
  start: FormStart = {},
): Promise<FormViewModel | undefined> {
  model = withParts(model, object, o.roles);
  const data = await loadFormData(source, model, object, id, start, o.lang);
  if (!data) return undefined;
  const far = farOfForm(model, object).length
    ? await loadFormFar(source, model, object, data.doc ?? data.prefill ?? {})
    : undefined;
  const vm = formView(model, object, data.doc, o, { ...data, ...(far ? { far } : {}) });
  if (data.doc)
    vm.related = await loadRelated(source, model, object, data.doc.id, o, partsTyped(vm));
  if (data.doc && source.comments && objectDef(model, object).comments !== false)
    vm.comments = commentModels(await source.comments(object, data.doc.id), inZone(model, o));
  if (data.doc && source.assignments)
    vm.assignments = assignmentModels(
      await source.assignments(object, data.doc.id),
      inZone(model, o),
    );
  if (data.doc && source.timeline) {
    const page = await source.timeline(object, data.doc.id, { limit: ACTIVITY_PAGE });
    vm.activity = await activityModels(source, model, object, page.data, o);
    if (page.next) vm.activityMore = true;
    if (page.tampered) vm.tampered = tamperedText(model, page.tampered, o);
  }
  return vm;
}

/** Create-mode values from URL parameters: only editable fields of the object. */
export function prefillOf(def: ObjectDef, search: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of new URLSearchParams(search.replace(/^\?/, ''))) {
    const f = def.fields.find((x) => x.name === k);
    if (f && !f.hidden && !f.readonly && f.computed === undefined && f.type !== 'table')
      out[k] = f.type === 'datetime' ? clockValue(v, def.timezone) : v;
  }
  return out;
}

/** Create mode: starting values, or a record to copy (their own values win). */
export interface FormStart {
  prefill?: Record<string, unknown>;
  /** Id of the record to copy, from `?_copy=<id>` (faz-21/01). */
  copy?: string | undefined;
}

export const copyHref = (object: string, id: string): string => `/${object}/new?_copy=${id}`;

/** What the URL of a create form asks for. */
export function formStart(def: ObjectDef, search: string): FormStart {
  const copy = new URLSearchParams(search.replace(/^\?/, '')).get('_copy') ?? undefined;
  return { prefill: prefillOf(def, search), copy };
}

/** The objects whose records are rows of this form. */
export const partsTyped = (vm: FormViewModel): string[] =>
  vm.fields.flatMap((f) => f.table?.part?.object ?? []);

/** The related lists of a record's form view (D-058), each with its first rows. */
export async function loadRelated(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  o: ViewOptions,
  /** Objects whose records are typed in the form itself. */
  typed: readonly string[] = [],
): Promise<RelatedListModel[]> {
  const fv = findView(model, object, 'form');
  const lists = (fv?.type === 'form' ? (fv.related ?? []) : []).filter(
    (r) => r.match !== undefined || !typed.includes(r.object),
  );
  // `match` lists the records that share a link with this one (D-194).
  const whole = objectDef(model, object);
  const partly = (r: { object: string; link_field: string }) =>
    !!objectDef(model, r.object).fields.find((f) => f.name === r.link_field)?.belongs;
  const doc = lists.some((r) => r.match !== undefined || partly(r))
    ? await source.get(object, id)
    : undefined;
  const closed = !!doc && (isLocked(whole, doc) || isReplaced(doc));
  const out: RelatedListModel[] = [];
  for (const r of lists) {
    const def = objectDef(model, r.object);
    if (!can(def, o.roles, 'read')) continue;
    const key = r.match === undefined ? id : doc?.[r.match];
    if (typeof key !== 'string') continue;
    const by = `${r.link_field}=${encodeURIComponent(key)}`;
    const others = r.match !== undefined && r.object === object ? `id[ne]=${id}` : '';
    // Parts read as they are typed: all of them, in the order they were made.
    const part = r.match === undefined && partly(r);
    const sort = r.sort ?? (part ? 'created_at' : undefined);
    const q = [
      currentParts(def, by),
      others,
      sort ? `sort=${sort}` : '',
      `limit=${part ? PART_ROWS : RELATED_LIMIT}`,
    ]
      .filter(Boolean)
      .join('&');
    const page = await source.list(r.object, q);
    const names = r.columns ?? defaultColumns(def).filter((n) => n !== r.link_field);
    const fields = names.map((n) => fieldAt(model, def, n, o.lang));
    const { rows, titles } = await loadShown(source, model, def, page.rows, names);
    const fmt = fmtOf(model, o, titles);
    const rel: RelatedListModel = {
      object: r.object,
      linkField: r.link_field,
      title: label(def.label, o.lang),
      columns: fields.map((f) => ({
        field: f.name,
        label: label(f.label, o.lang),
        type: f.type,
        align: alignOf(f),
      })),
      rows: rows.map((d) => ({
        id: d.id,
        version: d.version,
        href: `/${r.object}/${d.id}`,
        cells: fields.map((f) => objectCell(def, f, d[f.name], fmt, d)),
      })),
      total: page.total,
      href: `/${r.object}?${by}`,
    };
    if (can(def, o.roles, 'create') && !(closed && partly(r)))
      rel.newHref = `/${r.object}/new?${by}`;
    out.push(rel);
  }
  return out;
}

/** What goes along when a record is deleted (D-403), as far as the user reads it: `3 Line`. */
export async function partsOf(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  o: ViewOptions,
): Promise<string[]> {
  const out: string[] = [];
  for (const def of model.objects) {
    const link = def.fields.find((f) => f.belongs && f.to === object);
    if (!link || !can(def, o.roles, 'read')) continue;
    const { total } = await source.list(def.name, `${link.name}=${id}&limit=1`);
    if (total) out.push(`${total} ${label(def.label, o.lang)}`);
  }
  return out;
}

/** What a form shows before anyone types: a record, or the starting values of a new one. */
export interface FormData {
  doc: DocLike | undefined;
  titles: Map<string, string>;
  /** The record it belongs to (`belongs`). */
  owner?: DocLike;
  prefill?: Record<string, unknown>;
  copyOf?: CopyOrigin;
  approvals?: Map<string, GivenApprovals>;
  /** Transitions a second person has to run (D-318), with the reason. */
  barred?: Map<string, string>;
  /** Transitions the caller has a role for, but not on this record (D-409). */
  elsewhere?: Set<string>;
  behalf?: Map<string, NamedUser[]>;
}

/** Whether the workflow goes on from the record's state. */
const goesOn = (def: ObjectDef, doc: DocLike): boolean => {
  const wf = def.workflow;
  const state = String(wf && doc[wf.field]);
  return !!wf?.transitions.some((t) => t.from.includes(state));
};

/** What only the server knows of the steps from here: approvals, who may not, for whom. */
export async function loadStepData(
  source: DataSource,
  def: ObjectDef,
  doc: DocLike,
): Promise<Pick<FormData, 'approvals' | 'barred' | 'elsewhere' | 'behalf'>> {
  // An extra: the record still shows when they cannot be read (offline).
  const steps =
    source.transitions && goesOn(def, doc)
      ? await source.transitions(def.name, doc.id).catch(() => [])
      : [];
  const approvals = new Map(
    steps.flatMap((x) =>
      x.approvals
        ? [
            [
              x.name,
              { ...x.approvals, blocked: x.blockers.some((b) => b.code === 'DV027') },
            ] as const,
          ]
        : [],
    ),
  );
  const barred = new Map(
    steps.flatMap((x) => {
      const b = x.blockers.find((b) => b.code === 'DV031');
      return b ? [[x.name, b.message] as const] : [];
    }),
  );
  const elsewhere = new Set(
    steps.filter((x) => x.blockers.some((b) => b.code === 'PE001')).map((x) => x.name),
  );
  const behalf = new Map(steps.flatMap((x) => (x.for ? [[x.name, x.for] as const] : [])));
  return {
    ...(approvals.size ? { approvals } : {}),
    ...(barred.size ? { barred } : {}),
    ...(elsewhere.size ? { elsewhere } : {}),
    ...(behalf.size ? { behalf } : {}),
  };
}

/** A record (none for create) and the titles of its links; undefined when not found. */
export async function loadFormData(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string | undefined,
  start: FormStart = {},
  lang: Lang = 'en',
): Promise<FormData | undefined> {
  const def = objectDef(model, object);
  const stored = id === undefined ? undefined : await source.get(object, id);
  if (id !== undefined && !stored) return undefined;
  const doc: DocLike | undefined = stored && {
    ...stored,
    ...(await loadParts(source, model, object, stored.id)),
  };
  let prefill = start.prefill ?? {};
  let copyOf: CopyOrigin | undefined;
  if (id === undefined && start.copy) {
    const from = await source.get(object, start.copy);
    if (!from) return undefined;
    const { values, left } = copyValues(def, from);
    prefill = { ...values, ...prefill };
    copyOf = {
      title: recordTitle(def, from),
      href: `/${object}/${from.id}`,
      left: [...new Set(left.map((f) => label(f.label, lang)))],
    };
  }
  const titles = await loadTitles(
    source,
    model,
    linkTargets(def, doc ? [doc] : [{ id: '', record_name: '', version: 0, ...prefill }]),
  );
  // The records before and after a correction, by their own names (their titles are the same).
  const pair = def.workflow?.amend
    ? [doc?.['amends'], doc?.['replaced_by']].filter((x) => typeof x === 'string')
    : [];
  if (pair.length)
    for (const d of await source.lookup(object, pair))
      titles.set(`record:${d.id}`, def.naming ? d.record_name : recordTitle(def, d));
  const part = def.fields.find((f) => f.belongs);
  const ownerId = part && doc?.[part.name];
  const owner =
    typeof ownerId === 'string'
      ? await source.get(part!.to!, ownerId).catch(() => undefined)
      : undefined;
  const steps = doc ? await loadStepData(source, def, doc) : {};
  return {
    doc,
    titles,
    ...(owner ? { owner } : {}),
    ...(doc ? {} : { prefill }),
    ...(copyOf ? { copyOf } : {}),
    ...steps,
  };
}
