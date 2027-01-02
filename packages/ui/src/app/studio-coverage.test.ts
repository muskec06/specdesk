// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the studio cannot edit (faz-19/02): every key of the spec schemas has a field in the
 * studio (EDITED) or a reason to stay in YAML (YAML_ONLY, PLANNED). A new key fails here until
 * it is in one of them.
 */
import {
  appSchema,
  appViewsSchema,
  BLOCK_SCHEMAS,
  FIELD_SCHEMAS,
  objectSchema,
  pageSchema,
  SIGNAL_BLOCKS,
  permissionRuleSchema,
  VIEW_SCHEMAS,
} from '@specdesk/spec';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_SETTINGS, APP_TEXT_FORMS, COMPANY_SETTINGS } from '../model/app-editor.js';
import { EMAIL_SETTINGS } from '../model/email-editor.js';
import { RULE_SETTINGS } from '../model/check-editor.js';
import { FORM_TEXTS } from '../model/form-editor.js';
import {
  FIELD_TEXT_FORMS,
  FIELD_TYPES,
  hasColumn,
  CURRENCY_SETTINGS,
  OBJECT_SETTINGS,
  KEEP_SETTINGS,
  REMINDER_SETTINGS,
  settingsOf,
} from '../model/object-editor.js';
import {
  BLOCK_SETTINGS,
  BLOCK_TEXT_FORMS,
  PAGE_SETTINGS,
  type BlockKind,
} from '../model/page-editor.js';
import { SIGNAL_SETTINGS } from '../model/signal-editor.js';
import { THEME_KEYS } from '../model/theme-editor.js';

/** The parts of a zod schema the walk needs. */
interface Node {
  shape?: Record<string, Node>;
  def?: { type: string; innerType?: Node; options?: Node[]; element?: Node; valueType?: Node };
}

/** `prefix.key` for every key, through optionals, unions, lists and maps. */
function keysOf(node: Node, prefix: string): string[] {
  const d = node.def;
  if (d?.type === 'object')
    return Object.entries(node.shape ?? {}).flatMap(([k, v]) => [
      `${prefix}.${k}`,
      ...keysOf(v, `${prefix}.${k}`),
    ]);
  const inner = [d?.innerType, d?.element, d?.valueType, ...(d?.options ?? [])];
  return [...new Set(inner.flatMap((n) => (n ? keysOf(n, prefix) : [])))];
}
const under = (prefix: string, keys: readonly string[]) => keys.map((k) => `${prefix}.${k}`);

const SPEC = new Set([
  ...keysOf(appSchema as unknown as Node, 'app'),
  ...keysOf(appViewsSchema as unknown as Node, 'menu'),
  ...keysOf(objectSchema as unknown as Node, 'object'),
  ...keysOf(permissionRuleSchema as unknown as Node, 'permission'),
  ...keysOf(pageSchema as unknown as Node, 'page'),
  ...Object.entries(FIELD_SCHEMAS).flatMap(([k, s]) => keysOf(s as unknown as Node, `field.${k}`)),
  ...Object.entries(VIEW_SCHEMAS).flatMap(([k, s]) => keysOf(s as unknown as Node, `view.${k}`)),
  ...Object.entries(BLOCK_SCHEMAS).flatMap(([k, s]) => keysOf(s as unknown as Node, `block.${k}`)),
  ...Object.entries(SIGNAL_BLOCKS).flatMap(([k, s]) => keysOf(s as unknown as Node, `block.${k}`)),
]);

/** The columns of the field table, and the name kept when a field is renamed. */
const ROW = ['type', 'label', 'required', 'renamed_from'];

const EDITED = new Set([
  ...under('app', ['label', ...APP_SETTINGS, 'role_labels', 'offline.days', 'company', 'theme']),
  ...under('app.company', COMPANY_SETTINGS),
  ...under('app.theme', THEME_KEYS),
  ...under('menu', ['menu', 'menu.group', 'menu.items', 'menu.roles', 'hidden', 'pages']),
  // The name is given when the object or page is made.
  ...under('object', ['object', 'label', 'title_field', ...OBJECT_SETTINGS]),
  ...under('object', [
    'currency',
    'fields',
    'permissions',
    'workflow',
    'reminders',
    'keep',
    'emails',
    'checks',
    'unique',
  ]),
  ...under('object.keep', KEEP_SETTINGS),
  ...under('object.checks', RULE_SETTINGS),
  ...under('object.emails', EMAIL_SETTINGS),
  ...under('object.reminders', REMINDER_SETTINGS),
  ...under('object.reminders.notify', ['to', 'title']),
  ...under('object.currency', CURRENCY_SETTINGS),
  ...under('object.workflow', ['field', 'initial', 'final', 'locked', 'transitions', 'amend']),
  ...under('object.workflow.amend', ['from', 'roles']),
  ...under('object.workflow.transitions', [
    'send',
    'from',
    'to',
    'label',
    'roles',
    'notify',
    'approvals',
    'not_by',
    'if',
    'require',
    'set',
  ]),
  ...under('object.workflow.transitions.approvals', ['need', 'if']),
  ...under('object.workflow.transitions.notify', ['to', 'title']),
  ...under('permission', ['ops', 'only', 'where']),
  ...FIELD_TYPES.flatMap((x) =>
    under(`field.${x}`, [
      ...ROW,
      ...(['unique', 'default'] as const).filter((k) => hasColumn(x, k)),
      ...settingsOf(x),
    ]),
  ),
  // Columns of a child table are fields too.
  'field.table.fields',
  ...under('field.select.options', ['value', 'label', 'tone']),
  ...under('field.multiselect.options', ['value', 'label', 'tone']),
  // Object and role are given when the form is made.
  ...under('app', ['signals']),
  ...under('app.signals', ['label', 'options', ...SIGNAL_SETTINGS]),
  ...under('app.signals.options', ['value', 'label', 'tone']),
  ...under('app.signals', ['alerts']),
  ...under('app.signals.alerts', ['when', 'silent', 'for', 'back', 'to']),
  ...under('app', ['forms']),
  ...under('app.forms', [
    'object',
    'role',
    'fields',
    'required',
    'labels',
    'set',
    'offer',
    ...FORM_TEXTS,
  ]),
  ...under('app.forms.offer', ['where', 'show']),
  ...under('page', ['type', 'label', 'blocks', 'header']),
  ...PAGE_SETTINGS.map((k) =>
    ['icon', 'columns', 'roles'].includes(k) ? `page.${k}` : `page.header.${k}`,
  ),
  ...under('page.header.actions', ['label', 'to']),
  ...under('page', ['filters']),
  ...under('page.filters', ['label', 'on', 'default']),
  ...(Object.keys(BLOCK_SETTINGS) as BlockKind[]).flatMap((k) =>
    under(`block.${k}`, BLOCK_SETTINGS[k]),
  ),
  ...under('block.kpi.marks', ['danger', 'warning', 'success']),
  ...under('block.chart.marks', ['danger', 'warning', 'success', 'below_peers', 'above_peers']),
  ...under('block.links', ['label', 'to']),
  ...under('block.attention.from', [
    'object',
    'where',
    'report',
    'approvals',
    'why',
    'tone',
    'sort',
    'show',
  ]),
  ...under('block.gallery.images', ['src', 'alt', 'to']),
  'block.section.blocks',
  ...under('block.tabs', ['label', 'blocks']),
  ...Object.keys(VIEW_SCHEMAS).flatMap((k) => under(`view.${k}`, ['type', 'label', 'roles'])),
  ...under('view.list', [
    'columns',
    'sort',
    'filter',
    'page_size',
    'strip',
    'cards',
    'group_by',
    'marks',
    'edit',
    'totals',
  ]),
  ...under('view.list.cards', ['title', 'status', 'number', 'fill', 'picture', 'show']),
  ...under('view.list.cards.fill', ['value', 'of']),
  ...under('view.list.marks', ['danger', 'warning', 'success', 'bar']),
  ...under('view.form', ['layout', 'rules', 'related', 'code']),
  ...under('view.form.rules', ['show_if', 'require_if']),
  ...under('view.form.related', ['object', 'link_field', 'match', 'columns', 'sort']),
  ...under('view.form.layout', ['section', 'tab', 'columns', 'fields']),
  ...under('view.kanban', ['group_by', 'color_by', 'card', 'filter', 'limits']),
  ...under('view.calendar', ['date_field', 'end_field', 'group_by', 'color_by', 'show', 'filter']),
  ...under('view.master_detail', ['columns', 'sort', 'filter']),
  ...under('view.tree', ['parent', 'columns', 'sort', 'filter']),
  ...under('view.gantt', ['start', 'end', 'group_by', 'color_by', 'filter']),
  ...under('view.print', [
    'title',
    'header',
    'sections',
    'tables',
    'totals',
    'footer',
    'code',
    'draft',
    'paper',
    'sheet',
    'send',
  ]),
  ...under('view.print.paper', ['width', 'height']),
  ...under('view.print.sheet', ['columns', 'rows', 'margin', 'gap']),
  ...under('view.print.draft', ['states', 'where']),
  ...under('view.print.send', ['to', 'subject', 'text']),
  ...under('view.print.sections', ['label', 'fields']),
  ...under('view.report', [
    'filter',
    'group_by',
    'columns',
    'measures',
    'sort',
    'totals',
    'footer',
    'sign',
    'chart',
    'steps',
    'x',
    'y',
  ]),
  ...under('view.report.measures', ['measure', 'label', 'running', 'before', 'marks', 'watch']),
  ...under('view.report.measures.watch', ['to', 'for', 'back']),
  ...under('view.report.measures.marks', [
    'danger',
    'warning',
    'success',
    'bar',
    'below_peers',
    'above_peers',
  ]),
]);

/** Decided to stay in YAML. A key covers the keys below it. */
const YAML_ONLY: Record<string, string> = {
  'app.app': 'the name of the database schema: set once by `specdesk init`',
  'app.use': 'packages are installed as files or npm modules first',
  'app.jobs': 'runs a hook, which is code',
  'app.routes': 'runs a function, which is code',
  'app.servers': 'needs a key in the server environment, and a function that asks',
  'app.webhooks': 'needs a secret in the server environment',
  'object.hooks': 'names code',
  'object.checks.none':
    'a rule about other records: a filter with places; the studio shows and keeps it',
  'object.checks.where': 'goes with none',
  'object.checks.on': 'goes with none',
  'object.renamed_from': 'renaming an object also moves its files and every link to it',
  'object.workflow.transitions.hook': 'names code',
  'field.attachment.index': 'files are not filtered',
  'field.attachment.computed': 'files are not computed',
  'field.attachment.fetch': 'files are not copied',
  'field.attachment.live': 'files are not copied',
  'field.attachment.refetch': 'files are not copied',
  'field.attachment.widget': 'a component for files is written with its developer',
  'block.component.props': 'the values a component takes are named by its code',
  'page.component': 'names code; the studio says which file draws the page',
  'page.window': 'goes with component',
};

/** Gets an editor in the step named here. */
const PLANNED: Record<string, string> = {};

const covers = (list: Record<string, string>, key: string) =>
  Object.keys(list).some((k) => key === k || key.startsWith(`${k}.`));

describe('studio coverage of the spec (faz-19/02)', () => {
  it('has a field, a reason or a step for every key', () => {
    const missing = [...SPEC].filter(
      (k) => !EDITED.has(k) && !covers(YAML_ONLY, k) && !covers(PLANNED, k),
    );
    expect(missing).toEqual([]);
  });

  it('offers nothing the spec does not know', () => {
    // Blocks that are a text or a list themselves.
    const whole = ['block.text.text', 'block.links.links'];
    expect([...EDITED].filter((k) => !SPEC.has(k) && !whole.includes(k))).toEqual([]);
  });

  it('lists nothing that has a field or is not in the spec', () => {
    const listed = [...Object.keys(YAML_ONLY), ...Object.keys(PLANNED)];
    const real = (k: string) => SPEC.has(k) || [...SPEC].some((s) => s.startsWith(`${k}.`));
    expect(listed.filter((k) => EDITED.has(k) || !real(k))).toEqual([]);
    expect(Object.keys(YAML_ONLY).filter((k) => covers(PLANNED, k))).toEqual([]);
  });
});

/**
 * Inputs that still take a text in a form of its own, by the name in their `data-text`, with
 * the reason there is no picker (faz-21/05).
 */
const TEXT_FORMS: Record<string, string> = {
  address: 'a link with a filter: every other screen of the app is in the list beside it',
  asset: 'the file is put into assets/ with the app; the studio takes no uploads',
  color: 'the theme has presets to click, this is for the exact color of a brand',
  condition: 'only for a condition the rows cannot show, or an object that does not load',
  currency: 'one of some 180 codes, set once',
  default: 'numbers, dates and words like today(); options and yes/no are picked',
  files: 'types beside the common ones, which are ticked',
  formula: 'sums over fields and tables; its problems show below the field',
  languages: 'two-letter codes in order; an app may have languages the studio has not',
  markdown: 'the text of a page',
  names: 'new names, several in one go: a, b',
  naming: 'fixed text around the parts of a number, like PO-{YYYY}-{#####}',
  pattern: 'letters, sets and repeats; its problems show below the field',
  record: 'the one record a block always shows; a filter or "mine" are the usual way',
  size: 'a number with its unit, like 5MB',
  template: 'the words of an email, with fields in braces',
  value: 'what a transition writes: a value, now() or $user',
  yaml: 'the source tab',
};

/** Inputs of a plain text or number (labels, names, limits), by file. */
const PLAIN_INPUTS: Record<string, number> = {
  // How far back a number has to be.
  'watch-editor.tsx': 1,
  'access-editor.tsx': 5,
  'app-editor.tsx': 2,
  'condition-editor.tsx': 2,
  // The name of an email (it becomes a spec name) and its days.
  'emails-editor.tsx': 2,
  'form-editor.tsx': 5,
  'link-rows.tsx': 1,
  'menu-editor.tsx': 2,
  'new-fields.tsx': 1,
  'object-editor.tsx': 7,
  'page-editor.tsx': 6,
  'page-filter-editor.tsx': 1,
  'keep-editor.tsx': 1,
  'reminders-editor.tsx': 1,
  // The name of a rule and its message.
  // A number as the whole of a card's bar.
  'cards-editor.tsx': 1,
  // Why records need somebody.
  'attention-editor.tsx': 1,
  'checks-editor.tsx': 2,
  'studio.tsx': 2,
  // The name of a measure, the text on paper and who signs.
  'report-editor.tsx': 3,
  // The number of a limit.
  'limit-value.tsx': 1,
  // What stands out from its peers.
  'marks-editor.tsx': 1,
  // The name of a live value and what is typed about it (one for unit, samples, description).
  'signals-editor.tsx': 3,
  // How far back it is over.
  'signal-alerts-editor.tsx': 1,
  'view-editor.tsx': 6,
  'view-forms.tsx': 3,
};

describe('text forms in the studio (faz-21/05)', () => {
  const inputs = readdirSync(import.meta.dirname)
    .filter(
      (f) =>
        /^(studio|studio-draft|new-fields|link-rows|form-extras|view-forms|limit-value)\.tsx$/.test(
          f,
        ) ||
        f.endsWith('-editor.tsx') ||
        f.endsWith('-list.tsx'),
    )
    // The rows of a record form, not of the studio.
    .filter((f) => f !== 'table-editor.tsx')
    .flatMap((file) =>
      [
        ...readFileSync(join(import.meta.dirname, file), 'utf8').matchAll(
          /<(?:Input|Textarea|textarea)\s([\s\S]*?)\/>/g,
        ),
      ].map((m) => ({ file, form: /data-text=(?:"(\w+)"|\{(\w+)\[)/.exec(m[1]!)?.slice(1) })),
    );

  it('are few and have a reason', () => {
    const named = inputs.flatMap((i) => i.form?.[0] ?? []);
    const maps = [APP_TEXT_FORMS, BLOCK_TEXT_FORMS, FIELD_TEXT_FORMS].flatMap(Object.values);
    expect([...new Set([...named, ...maps])].sort()).toEqual(Object.keys(TEXT_FORMS));
  });

  it('are told from inputs of a plain text: a new input is counted here or gets a form', () => {
    const plain: Record<string, number> = {};
    for (const i of inputs) if (!i.form) plain[i.file] = (plain[i.file] ?? 0) + 1;
    expect(plain).toEqual(PLAIN_INPUTS);
  });

  it('are known for every setting without a picker', () => {
    const typed = (keys: readonly string[], forms: Record<string, string>, plain: string[]) =>
      keys.filter((k) => !(k in forms) && !plain.includes(k));
    // What is left is picked, ticked or a row: a new setting shows up here.
    expect(
      typed([...APP_SETTINGS, ...COMPANY_SETTINGS], APP_TEXT_FORMS, [
        'description',
        'timezone', // a list
        'paper', // one of two
        'rates', // the objects that can hold them
        'offline',
        'keep_deleted',
        'name',
        'address',
      ]),
    ).toEqual([]);
    expect(
      typed([...new Set(FIELD_TYPES.flatMap((x) => settingsOf(x)))], FIELD_TEXT_FORMS, [
        'description',
        'max_length',
        'min',
        'max',
        'gt',
        'lt',
        'precision',
        'scale',
      ]),
    ).toEqual([
      'format',
      'pattern_message',
      'code',
      'sample',
      'fetch',
      'live',
      'refetch',
      'index',
      'widget',
      'readonly',
      'hidden',
      'personal',
      'copy',
      'read',
      'write',
      'count',
      'sum',
      'via',
      'currency',
      'options',
      'to',
      'belongs',
      'accept',
      'multiple',
    ]);
    expect(
      typed(
        [...new Set([...Object.values(BLOCK_SETTINGS).flat(), ...PAGE_SETTINGS])],
        BLOCK_TEXT_FORMS,
        ['label', 'description', 'alt', 'limit', 'history', 'subtitle', 'key'],
      ),
    ).toEqual([
      'object',
      'signal',
      'measure',
      'filter',
      'date',
      'period',
      'running',
      'before',
      'better',
      'marks',
      'span',
      'span_md',
      'card',
      'chart',
      'group',
      'by',
      'stack',
      'beside',
      'steps',
      'x',
      'y',
      'view',
      'sort',
      'links',
      'fields',
      'goal',
      'goal_filter',
      'field',
      'from',
      'fit',
      'height',
      'to',
      'images',
      'mine',
      'form',
      'name',
      'columns',
      'collapsible',
      'collapsed',
      'icon',
      'roles',
      'band',
      'actions',
    ]);
  });
});
