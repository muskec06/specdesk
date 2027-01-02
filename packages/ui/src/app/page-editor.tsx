// SPDX-License-Identifier: AGPL-3.0-or-later
import { humanize, type SignalDef } from '@specdesk/spec/browser';
import { useObjectNames } from './new-fields.js';
import { studioName } from '../model/studio-names.js';
import { CARD, Fold, HEAD, Setting } from './studio-parts.js';
import { useQuery } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { keysThere } from '../model/silence.js';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Input, NativeSelect } from '../components/fields.js';
import { label as labelText, type Lang } from '../i18n.js';
import { t } from '../i18n-studio.js';
import { blockObject, condFields } from '../model/conditions.js';
import { farRows, modelRows, type PatchOp } from '../model/object-editor.js';
import {
  BLOCK_KINDS,
  BLOCK_SETTINGS,
  blockTakes,
  LIVE_CHARTS,
  isBars,
  marksOps,
  sourceOf,
  sourceSwitchOps,
  BLOCK_TEXT_FORMS,
  INNER_KINDS,
  addActionOps,
  addBlockOps,
  addLinkOps,
  blockOps,
  moveRowOps,
  pageOf,
  pageOps,
  pictureListOps,
  pictureOps,
  removeActionOps,
  removePageOps,
  removeRowOps,
  tabOps,
  type BlockKind,
  type BlockRow,
  type NewLink,
  type PageInfo,
} from '../model/page-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { GROUP_TYPES, NUMBER_TYPES } from '../model/view-editor-paper.js';
import { sortKeys, sortText } from '../model/view-editor.js';
import { limitFields } from './limit-value.js';
import { MarksEditor } from './marks-editor.js';
import { Sources } from './attention-editor.js';
import { Choice } from './choice.js';
import { FieldList } from './field-list.js';
import { MeasureEditor } from './measure-editor.js';
import { ConditionEditor } from './condition-editor.js';
import { DeleteButton } from './delete-button.js';
import { useApp } from './context.js';
import { ItemButtons } from './item-buttons.js';
import { AddLink, LinkRows, TargetSelect } from './link-rows.js';
import { IconSelect } from './icon-select.js';
import { FiltersEditor } from './page-filter-editor.js';
import { MenuButton } from './menu-editor.js';
import { SortEditor } from './sort-editor.js';
import { RolePicks } from './role-picks.js';
import { StudioPreview, useSpecModel, useSpecRoles, useStudioDraft } from './studio-draft.js';

/** Settings that name a field, by the types it may have. */
const FIELD_KEYS: Record<string, readonly string[]> = {
  date: ['date', 'datetime'],
  group: GROUP_TYPES,
  stack: ['text', 'select', 'bool', 'link'],
  beside: ['text', 'select', 'bool', 'link'],
  x: NUMBER_TYPES,
  y: NUMBER_TYPES,
};
const UNITS = ['', 'day', 'week', 'month', 'quarter', 'year'];
const FLAG = ['', 'true', 'false'];
const CHOICES: Record<string, readonly string[]> = {
  chart: ['bar', 'hbar', 'line', 'donut', 'heat', 'funnel', 'scatter'],
  period: UNITS,
  running: FLAG,
  before: ['', 'year'],
  better: ['', 'up', 'down'],
  by: [...UNITS, 'weekday', 'hour'],
  span: ['', '1', '2', '3', '4'],
  span_md: ['', '1', '2'],
  columns: ['', '1', '2', '3', '4'],
  fit: ['', 'cover', 'contain'],
  height: ['', 'small', 'medium', 'large'],
  card: FLAG,
  mine: FLAG,
  form: FLAG,
  collapsible: FLAG,
  collapsed: FLAG,
  band: FLAG,
};

/** The signals a new or changed block can show; charts need numbers. */
const liveSources = (signals: readonly SignalDef[], kind: string): string[] =>
  signals
    .filter((s) => kind === 'kpi' || (kind === 'chart' && ['int', 'decimal'].includes(s.type)))
    .map((s) => `signal:${s.name}`);

/** What people read for an object, or for `signal:<name>`. */
function useSourceNames(): (source: string) => string {
  const { lang } = useApp();
  const signals = useSpecModel().app.signals ?? [];
  const objectName = useObjectNames();
  return (x) => {
    const name = x.startsWith('signal:') ? x.slice(7) : '';
    const s = signals.find((y) => y.name === name);
    return name
      ? t('studio.signal.source', lang, { name: s ? labelText(s.label, lang) : name })
      : objectName(x);
  };
}

/** What every block card needs to turn edits into ops (faz-12/02b). */
interface Editing {
  page: string;
  lang: Lang;
  objects: string[];
  roles: string[];
  add: (ops: PatchOp[] | string) => void;
  /** Whether a fold of the page is open: a block starts over with every change. */
  fold: (key: string) => { open: boolean; onOpen: (open: boolean) => void };
}

/** Blocks of one dashboard or page (Phase 7/07a), with a text preview of `/p/<page>`. */
export function PageEditor({
  path,
  page,
  checked,
}: {
  path: string;
  page: string;
  checked: StudioDiagnostic[];
}) {
  const { lang, source } = useApp();
  const model = useSpecModel();
  const roles = useSpecRoles();
  const d = useStudioDraft(path, checked);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const route = `/p/${page}`;
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const saved = d.file.data;
  const info = pageOf(d.text ?? '', page, lang, d.diagnostics);
  const ed: Editing = {
    page,
    lang,
    objects: model.objects.map((o) => o.name),
    roles,
    add: d.add,
    fold: (key) => ({
      open: folds[key] ?? false,
      onOpen: (open) => setFolds((x) => (x[key] === open ? x : { ...x, [key]: open })),
    }),
  };

  return (
    <section aria-label={t('studio.blocks', lang)} className="flex flex-col gap-3">
      {d.bar}
      <div className="self-end empty:hidden">
        <MenuButton item={`page:${page}`} draft={d} />
      </div>
      {!info ? (
        <p className="text-sm text-danger">{t('studio.noPage', lang, { name: page })}</p>
      ) : (
        <fieldset disabled={d.pendingCheck} className="contents" key={d.version}>
          <PageSettings info={info} ed={ed} />
          <FiltersEditor info={info} add={d.add} />
          {info.code ? (
            <p className={cn(CARD, 'text-sm')}>
              {t('studio.pageCode', lang, {
                view: `components/${info.code}.tsx`,
                text: `components/${info.code}.ts`,
              })}
            </p>
          ) : (
            <BlockList rows={info.blocks} ed={ed} container={`pages.${page}.blocks`} />
          )}
        </fieldset>
      )}
      <StudioPreview path={path} d={d} route={route} />
      {info ? (
        <div>
          <DeleteButton
            name={page}
            hint={t('studio.deletePageHint', lang)}
            onDelete={() =>
              source.studioPatch!(path, removePageOps(saved.text, page), {
                dryRun: false,
                base: saved.tag,
              })
            }
          />
        </div>
      ) : null}
    </section>
  );
}

/** Settings of a block that say how it looks; they are folded under "Look". */
const LOOK = new Set([
  ...['span', 'span_md', 'card', 'fit', 'height', 'columns', 'collapsible', 'collapsed'],
]);
/** What few blocks need, folded under "More". */
const MORE: Partial<Record<BlockKind, readonly string[]>> = {
  kpi: ['date', 'period', 'running', 'before', 'better'],
  chart: ['running', 'before'],
  compare: ['better'],
  progress: ['goal_filter'],
  record: ['mine', 'form', 'history'],
};
const PAGE_LOOK = ['columns', 'band', 'cover'] as const;

/** What is set among some settings, in words. */
const summary = (settings: Record<string, string>, keys: readonly string[], lang: Lang) =>
  keys
    .filter((k) => settings[k])
    .map((k) => `${studioName('set', k, lang)}: ${studioName('value', settings[k]!, lang)}`)
    .join(' · ');

/** Label, header and layout of the page (faz-12/02b). */
function PageSettings({ info, ed }: { info: PageInfo; ed: Editing }) {
  const { lang } = ed;
  const set = (key: string, value: string) => ed.add(pageOps(info, key, value, lang));
  const name = t('studio.pageLayout', lang);
  const own = (key: string) => `${name} ${studioName('set', key, lang)}`;
  return (
    <div
      role="group"
      aria-label={name}
      className={cn(CARD, 'flex flex-wrap items-start gap-3 text-sm')}
    >
      <Setting name="label" lang={lang}>
        <Input
          aria-label={own('label')}
          defaultValue={info.text.label}
          placeholder={info.text.labelFallback || humanize(info.name)}
          onBlur={(e) => set('label', e.target.value)}
          className="w-56"
        />
      </Setting>
      {info.code ? null : (
        <Setting name="subtitle" lang={lang}>
          <Input
            aria-label={own('subtitle')}
            defaultValue={info.settings['subtitle'] ?? ''}
            onBlur={(e) => set('subtitle', e.target.value)}
            className="w-64"
          />
        </Setting>
      )}
      <Setting name="icon" lang={lang}>
        <IconSelect
          label={own('icon')}
          value={info.settings['icon'] ?? ''}
          onChange={(v) => set('icon', v)}
        />
      </Setting>
      <Setting name="roles" lang={lang} as="div" className="w-full">
        <RolePicks
          name={own('roles')}
          hint={t('studio.everyone', lang)}
          roles={ed.roles}
          value={(info.settings['roles'] ?? '').split(', ').filter(Boolean)}
          onChange={(roles) => set('roles', roles.join(', '))}
        />
      </Setting>
      {info.code ? null : (
        <>
          <Setting name="actions" lang={lang} as="div" className="w-full">
            <LinkRows
              name={own('actions')}
              rows={info.actions}
              onOps={ed.add}
              onAdd={(link) => ed.add(addActionOps(info, link))}
              onRemove={(i) => ed.add(removeActionOps(info, i))}
            />
          </Setting>
          <div className="w-full">
            <Fold
              title={t('studio.look', lang)}
              summary={summary(info.settings, PAGE_LOOK, lang)}
              {...ed.fold('page')}
            >
              {(['columns', 'band'] as const).map((key) => (
                <Setting key={key} name={key} lang={lang}>
                  <Choice
                    name={own(key)}
                    value={info.settings[key] ?? ''}
                    options={CHOICES[key]!.filter(Boolean)}
                    empty="—"
                    show={(v) => studioName('value', v, lang)}
                    onChange={(v) => set(key, v)}
                    className="w-auto min-w-24"
                  />
                </Setting>
              ))}
              <Setting name="cover" lang={lang}>
                <Input
                  aria-label={own('cover')}
                  data-text="asset"
                  defaultValue={info.settings['cover'] ?? ''}
                  placeholder="assets/cover.jpg"
                  onBlur={(e) => set('cover', e.target.value)}
                  className="w-56"
                />
              </Setting>
            </Fold>
          </div>
        </>
      )}
    </div>
  );
}

/** A list of blocks (the page's, a section's or a tab's) and the form that adds one. */
function BlockList({
  rows,
  ed,
  container,
  owner,
}: {
  rows: BlockRow[];
  ed: Editing;
  container: string;
  /** Name of the section or tab that holds the list; none at the top. */
  owner?: { name: string; number: string };
}) {
  return (
    <>
      <ol className="flex flex-col gap-2">
        {rows.map((b) => (
          <BlockCard
            key={b.index}
            block={b}
            ed={ed}
            number={owner ? `${owner.number}.${b.index + 1}` : String(b.index + 1)}
          />
        ))}
      </ol>
      <AddBlock ed={ed} container={container} owner={owner?.name} />
    </>
  );
}

function AddBlock({
  ed,
  container,
  owner,
}: {
  ed: Editing;
  container: string;
  owner?: string | undefined;
}) {
  const { lang } = ed;
  const model = useSpecModel();
  const objectName = useSourceNames();
  const kinds: readonly BlockKind[] = owner ? INNER_KINDS : BLOCK_KINDS;
  const [kind, setKind] = useState<BlockKind>('kpi');
  const add = (object: string, link?: NewLink) => {
    const def = model.objects.find((o) => o.name === object);
    // Counts go by the workflow's field without a word; else by the first that has options.
    const type = kind === 'status' ? 'select' : 'attachment';
    const files =
      type === 'select' && def?.workflow
        ? undefined
        : def?.fields.find((f) => f.type === type)?.name;
    ed.add(addBlockOps(ed.page, kind, object, lang, container, files, link));
  };
  // Nested forms carry their owner's name so every control has a name of its own.
  const named = (s: string) => (owner ? `${owner} ${s}` : s);
  return (
    <div
      role="group"
      aria-label={named(t('studio.newBlock', lang))}
      className="flex flex-wrap items-center gap-2"
    >
      <NativeSelect
        aria-label={named(t('studio.blockKind', lang))}
        value={kind}
        onChange={(e) => setKind(e.target.value as BlockKind)}
        className="w-auto min-w-32"
      >
        {kinds.map((k) => (
          <option key={k} value={k}>
            {studioName('block', k, lang)}
          </option>
        ))}
      </NativeSelect>
      {kind === 'links' ? (
        <AddLink name={named(t('studio.link.add', lang))} onAdd={(link) => add('', link)} />
      ) : ['text', 'section', 'tabs'].includes(kind) ? (
        <Button
          variant="secondary"
          size="sm"
          aria-label={named(t('studio.addBlock', lang))}
          onClick={() => add('')}
        >
          {t('studio.addBlock', lang)}
        </Button>
      ) : (
        <NativeSelect
          aria-label={named(t('studio.blockObject', lang))}
          value=""
          onChange={(e) => add(e.target.value)}
          className="w-auto min-w-48"
        >
          <option value="">{t('studio.blockObject', lang)}</option>
          {(kind === 'component'
            ? (model.components ?? []).map((c) => c.name)
            : [...ed.objects, ...liveSources(model.app.signals ?? [], kind)]
          ).map((o) => (
            <option key={o} value={o}>
              {kind === 'component' ? o : objectName(o)}
            </option>
          ))}
        </NativeSelect>
      )}
    </div>
  );
}

function BlockCard({ block, ed, number }: { block: BlockRow; ed: Editing; number: string }) {
  const { lang } = ed;
  const signals = useSpecModel().app.signals ?? [];
  const kind = block.kind;
  const name = t('studio.blockN', lang, {
    n: number,
    kind: kind ? studioName('block', kind, lang) : '?',
  });
  // What this chart does not take is not offered; what is set all the same can be taken away.
  const signal = signals.find((s) => s.name === block.settings['signal']);
  const keys = (kind ? BLOCK_SETTINGS[kind] : []).filter(
    (k) => block.settings[k] || blockTakes(kind as BlockKind, block.settings, k, signal),
  );
  const more = keys.filter((k) => kind && MORE[kind]?.includes(k));
  const look = keys.filter((k) => LOOK.has(k));
  const what = keys.filter((k) => !more.includes(k) && !look.includes(k));
  const show = (list: readonly string[]) =>
    list.map((key) => <BlockSetting key={key} name={key} owner={name} block={block} ed={ed} />);
  return (
    <li>
      <div role="group" aria-label={name} className={cn(CARD, 'flex flex-col gap-3 text-sm')}>
        <div className="flex items-center gap-1">
          <span className="flex-1 font-semibold">{name}</span>
          <ItemButtons
            name={name}
            lang={lang}
            onMove={(by) => ed.add(moveRowOps(block, by))}
            onRemove={() => ed.add(removeRowOps(block))}
          />
        </div>
        {block.problems.map((p, i) => (
          <p key={i} className="text-danger">
            <span className="font-mono">{p.code}</span> {p.message}{' '}
            <span className="text-muted">{p.hint}</span>
          </p>
        ))}
        {what.length ? <div className="flex flex-wrap items-start gap-3">{show(what)}</div> : null}
        {more.length ? (
          <Fold
            title={t('studio.more', lang)}
            summary={summary(block.settings, more, lang)}
            {...ed.fold(`${block.path}/more`)}
          >
            {show(more)}
          </Fold>
        ) : null}
        {look.length ? (
          <Fold
            title={t('studio.look', lang)}
            summary={summary(block.settings, look, lang)}
            {...ed.fold(`${block.path}/look`)}
          >
            {show(look)}
          </Fold>
        ) : null}
        {block.children ? (
          <div className="flex flex-col gap-2 border-l-2 border-border pl-3">
            <BlockList
              rows={block.children}
              ed={ed}
              container={`${block.path}.section.blocks`}
              owner={{ name, number }}
            />
          </div>
        ) : null}
        {block.tabs ? <TabsEditor block={block} ed={ed} name={name} number={number} /> : null}
      </div>
    </li>
  );
}

/** The input for one setting of a block, by what it takes. */
function BlockSetting({
  name: key,
  owner,
  block,
  ed,
}: {
  name: string;
  /** Name of the block, put before the setting's. */
  owner: string;
  block: BlockRow;
  ed: Editing;
}) {
  const { lang, objects } = ed;
  const model = useSpecModel();
  const objectName = useObjectNames();
  const signals = model.app.signals ?? [];
  const about = blockObject(block.settings, model.objects, signals);
  const filterFields = about ? condFields(modelRows(about, lang), lang) : [];
  const far =
    ['group', 'stack', 'beside'].includes(key) && block.kind === 'chart' && about
      ? farRows(
          about.fields.flatMap((f) =>
            f.type === 'link' && f.to
              ? [{ name: f.name, to: f.to, text: labelText(f.label, lang) }]
              : [],
          ),
          model.objects,
          lang,
        )
      : [];
  const word = key === 'field' && block.kind === 'status' ? 'counted' : key;
  const sourceName = useSourceNames();
  const numbers = filterFields.filter((f) => NUMBER_TYPES.includes(f.type)).map((f) => f.name);
  const label = `${owner} ${studioName('set', word, lang)}`;
  const value = block.settings[key] ?? '';
  const onSet = (v: string) => ed.add(blockOps(ed.page, block, key, v, lang));
  const fieldName = (f: string) => {
    const own = about?.fields.find((x) => x.name === f);
    if (own) return labelText(own.label, lang);
    return far.find((x) => x.ref === f)?.text ?? studioName('field', f, lang);
  };
  const setting = (children: ReactNode, as?: 'div', className?: string) => (
    <Setting name={word} lang={lang} {...(as ? { as } : {})} {...(className ? { className } : {})}>
      {children}
    </Setting>
  );
  switch (key) {
    case 'key':
      return setting(
        <KeyInput
          name={label}
          value={value}
          signal={block.settings['signal'] ?? ''}
          onSet={onSet}
        />,
      );
    case 'links':
      return (
        <LinkRows
          name={label}
          rows={block.links ?? []}
          onOps={ed.add}
          onAdd={(link) => ed.add(addLinkOps(block, link))}
          onRemove={(i) =>
            ed.add(
              block.links!.length > 1
                ? [{ at: block.links![i]!.path, remove: true }]
                : t('studio.link.last', lang),
            )
          }
        />
      );
    case 'marks':
      return (
        <MarksEditor
          name={label}
          marks={block.marks}
          bar={false}
          peers={isBars(block.settings['chart'])}
          fields={block.settings['signal'] ? limitFields(about, lang) : []}
          onChange={(m) => ed.add(marksOps(block, m))}
        />
      );
    case 'from':
      return <Sources block={block} name={owner} onOps={ed.add} />;
    case 'images':
      return <Pictures block={block} ed={ed} name={owner} />;
    case 'to':
      return setting(<TargetSelect name={label} value={value} empty="—" onChange={onSet} />, 'div');
    case 'text':
      return setting(
        <textarea
          aria-label={label}
          data-text={BLOCK_TEXT_FORMS[key]}
          defaultValue={value}
          rows={Math.min(8, Math.max(2, value.split('\n').length))}
          onBlur={(e) => onSet(e.target.value)}
          className="rounded-sd-sm border border-border bg-surface p-2 font-mono text-xs text-text"
        />,
        undefined,
        'w-full',
      );
    case 'filter':
    case 'goal_filter':
      return (
        <ConditionEditor
          label={studioName('set', key, lang)}
          name={label}
          value={value}
          fields={filterFields}
          onChange={onSet}
        />
      );
    case 'sort':
      return (
        <SortEditor
          name={label}
          sort={sortKeys(value)}
          fields={filterFields.filter((f) => f.type !== 'multiselect').map((f) => f.name)}
          show={fieldName}
          onChange={(v) => onSet(sortText(v))}
        />
      );
    case 'measure':
      return setting(
        <MeasureEditor
          name={label}
          fieldName={`${label} ${t('list.field', lang)}`}
          value={value}
          numbers={numbers}
          show={fieldName}
          empty="—"
          onChange={onSet}
        />,
        'div',
      );
    case 'goal': {
      const typed = !value || !Number.isNaN(Number(value));
      return setting(
        <span className="flex flex-wrap gap-2">
          <NativeSelect
            aria-label={`${label} ${t('studio.goalKind', lang)}`}
            value={typed ? '' : 'measure'}
            onChange={(e) => onSet(e.target.value ? 'count' : '10')}
            className="w-auto min-w-28"
          >
            <option value="">{t('studio.goalNumber', lang)}</option>
            <option value="measure">{t('studio.goalMeasure', lang)}</option>
          </NativeSelect>
          {typed ? (
            <Input
              aria-label={label}
              defaultValue={value}
              onBlur={(e) => onSet(e.target.value)}
              className="w-28"
            />
          ) : (
            <MeasureEditor
              name={label}
              fieldName={`${label} ${t('list.field', lang)}`}
              value={value}
              numbers={numbers}
              show={fieldName}
              onChange={onSet}
            />
          )}
        </span>,
        'div',
      );
    }
    case 'fields':
      return (
        <FieldList
          label={studioName('set', key, lang)}
          name={label}
          addLabel={`${label}: ${t('studio.addColumn', lang)}`}
          addText={t('studio.addColumn', lang)}
          itemPrefix={`${label} `}
          items={value.split(', ').filter(Boolean)}
          fields={(about?.fields ?? []).filter((f) => f.type !== 'table').map((f) => f.name)}
          show={fieldName}
          onChange={(v) => onSet(v.join(', '))}
        />
      );
  }
  if (key === 'steps') {
    const states = about?.fields.find((f) => f.name === about.workflow?.field)?.options ?? [];
    return (
      <FieldList
        label={studioName('set', key, lang)}
        name={label}
        addLabel={`${label}: ${t('studio.addColumn', lang)}`}
        addText={t('studio.addColumn', lang)}
        itemPrefix={`${label} `}
        items={value.split(', ').filter(Boolean)}
        fields={states.map((s) => s.value)}
        show={(v) => labelText(states.find((s) => s.value === v)?.label ?? { en: v }, lang)}
        onChange={(v) => onSet(v.join(', '))}
      />
    );
  }
  const views = (model.views ?? []).filter((v) => v.object === about?.name && v.type === 'list');
  /** A heat map takes any group across, dates with their unit in one choice (D-320). */
  const heat = key === 'stack' && block.settings['chart'] === 'heat';
  const fieldTypes = heat ? GROUP_TYPES : FIELD_KEYS[key];
  const withUnits = (ref: string, type: string) =>
    heat && ['date', 'datetime'].includes(type)
      ? CHOICES['by']!.filter((u) => u && (u !== 'hour' || type === 'datetime')).map(
          (u) => `${ref}:${u}`,
        )
      : [ref];
  const fromSource =
    key === 'signal' || (key === 'object' && ['kpi', 'chart'].includes(block.kind));
  /** Values to choose from and what they are called; undefined for a typed setting. */
  const pick: { options: string[]; show: (v: string) => string; fixed?: true } | undefined =
    fromSource
      ? {
          options: [...objects, ...liveSources(signals, block.kind)],
          show: sourceName,
          fixed: true,
        }
      : key === 'object'
        ? { options: objects, show: objectName, fixed: true }
        : key === 'view'
          ? {
              options: views.map((v) => v.name),
              show: (n) => {
                const v = views.find((x) => x.name === n);
                return v ? labelText(v.label, lang) : n;
              },
            }
          : key === 'field'
            ? {
                options: (about?.fields ?? [])
                  .filter((f) => f.type === (block.kind === 'status' ? 'select' : 'attachment'))
                  .map((f) => f.name),
                show: fieldName,
              }
            : fieldTypes
              ? {
                  options: [
                    ...filterFields
                      .filter((f) => fieldTypes.includes(f.type))
                      .flatMap((f) => withUnits(f.name, f.type)),
                    // A chart also stands in groups of what is behind a link (D-285).
                    ...far
                      .filter((f) => fieldTypes.includes(f.field.type))
                      .flatMap((f) => withUnits(f.ref, f.field.type)),
                  ],
                  show: (v) => {
                    const [f = '', unit] = v.split(':');
                    return unit
                      ? `${fieldName(f)} · ${studioName('value', unit, lang)}`
                      : fieldName(f);
                  },
                }
              : key === 'name' && block.kind === 'component'
                ? {
                    options: (model.components ?? []).map((c) => c.name),
                    show: (n) => n,
                    fixed: true,
                  }
                : CHOICES[key]
                  ? {
                      options:
                        key === 'chart' && block.settings['signal']
                          ? LIVE_CHARTS
                          : CHOICES[key].filter(Boolean),
                      show: (v) => studioName('value', v, lang),
                      ...(CHOICES[key].includes('') ? {} : { fixed: true as const }),
                    }
                  : undefined;
  return setting(
    pick ? (
      <Choice
        name={label}
        value={fromSource ? sourceOf(block) : value}
        options={pick.options}
        show={pick.show}
        {...(pick.fixed ? {} : { empty: '—' })}
        onChange={fromSource ? (v) => ed.add(sourceSwitchOps(block, v, signals)) : onSet}
        className="w-auto min-w-28"
      />
    ) : (
      <Input
        aria-label={label}
        data-text={BLOCK_TEXT_FORMS[key]}
        defaultValue={value}
        onBlur={(e) => onSet(e.target.value)}
        className={key === 'label' || key === 'description' ? 'w-56' : 'w-32'}
      />
    ),
  );
}

/** The key of a live value: typed, or one of those there are (faz-37/06). */
function KeyInput({
  name,
  value,
  signal,
  onSet,
}: {
  name: string;
  value: string;
  signal: string;
  onSet: (value: string) => void;
}) {
  const { source, lang } = useApp();
  const id = useId();
  const { data = [] } = useQuery({
    queryKey: ['signal-keys', signal],
    // A signal of the draft is not known to the server yet: then there are none to choose.
    queryFn: () => keysThere(source, signal).catch(() => []),
    enabled: signal !== '',
  });
  const some = data.slice(0, 5);
  return (
    <>
      <Input
        aria-label={name}
        defaultValue={value}
        list={data.length ? id : undefined}
        onBlur={(e) => onSet(e.target.value)}
        className="w-32"
      />
      {data.length ? (
        <datalist id={id}>
          {data.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      ) : null}
      {some.length && !data.includes(value) ? (
        <span className="text-xs text-muted">
          {t('studio.keysThere', lang, {
            keys: some.join(', ') + (data.length > some.length ? ', …' : ''),
          })}
        </span>
      ) : null}
    </>
  );
}

/** The pictures of a gallery: file, text and link of each (faz-19/03b). */
function Pictures({ block, ed, name }: { block: BlockRow; ed: Editing; name: string }) {
  const { lang } = ed;
  const [fresh, setFresh] = useState('');
  const rows = block.images ?? [];
  const add = () => ed.add(pictureListOps(block, { add: fresh }));
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <span className={HEAD} title="images">
        {studioName('set', 'images', lang)}
      </span>
      {rows.length ? (
        <table aria-label={`${name} ${t('studio.pictures', lang)}`}>
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-2 font-medium">{t('studio.picture', lang)}</th>
              <th className="py-1 pr-2 font-medium">{t('studio.pictureAlt', lang)}</th>
              <th className="py-1 pr-2 font-medium">{t('studio.pictureTo', lang)}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={i} className="align-top">
                <td className="py-1 pr-2">
                  <Input
                    aria-label={`${name} ${i + 1} ${t('studio.picture', lang)}`}
                    data-text="asset"
                    defaultValue={p.src}
                    onBlur={(e) => ed.add(pictureOps(block, i, { src: e.target.value }))}
                    className="w-40"
                  />
                </td>
                <td className="py-1 pr-2">
                  <Input
                    aria-label={`${name} ${i + 1} ${t('studio.pictureAlt', lang)}`}
                    defaultValue={p.alt.label}
                    placeholder={p.alt.labelFallback}
                    onBlur={(e) => ed.add(pictureOps(block, i, { alt: e.target.value }, lang))}
                    className="w-40"
                  />
                </td>
                <td className="py-1 pr-2">
                  <TargetSelect
                    name={`${name} ${i + 1} ${t('studio.pictureTo', lang)}`}
                    value={p.to}
                    empty="—"
                    onChange={(to) => ed.add(pictureOps(block, i, { to }))}
                  />
                </td>
                <td className="whitespace-nowrap">
                  <ItemButtons
                    name={`${name} ${i + 1}`}
                    lang={lang}
                    onMove={(by) => ed.add(pictureListOps(block, { move: i, by }))}
                    onRemove={() => ed.add(pictureListOps(block, { remove: i }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <span className="flex items-center gap-2">
        <Input
          aria-label={`${name} ${t('studio.newPicture', lang)}`}
          data-text="asset"
          placeholder="assets/photo.jpg"
          value={fresh}
          onChange={(e) => setFresh(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
          className="w-56"
        />
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${name} ${t('studio.addPicture', lang)}`}
          disabled={!fresh.trim()}
          onClick={add}
        >
          {t('studio.addPicture', lang)}
        </Button>
      </span>
    </div>
  );
}

function TabsEditor({
  block,
  ed,
  name,
  number,
}: {
  block: BlockRow;
  ed: Editing;
  name: string;
  number: string;
}) {
  const { lang } = ed;
  return (
    <div className="flex flex-col gap-2 border-l-2 border-border pl-3">
      {block.tabs!.map((tab) => {
        const tabName = t('studio.tabN', lang, { block: number, n: tab.index + 1 });
        return (
          <div key={tab.index} role="group" aria-label={tabName} className="flex flex-col gap-2">
            <div className="flex items-center gap-1">
              <Input
                aria-label={`${tabName} ${t('studio.tabLabel', lang)}`}
                defaultValue={tab.label}
                onBlur={(e) => ed.add(tabOps(block, 'rename', tab.index, e.target.value, lang))}
                className="w-48"
              />
              <span className="flex-1" />
              <ItemButtons
                name={tabName}
                lang={lang}
                onMove={(by) => ed.add(tabOps(block, by < 0 ? 'up' : 'down', tab.index))}
                onRemove={() => ed.add(tabOps(block, 'remove', tab.index))}
              />
            </div>
            <BlockList
              rows={tab.blocks}
              ed={ed}
              container={`${tab.path}.blocks`}
              owner={{ name: tabName, number: `${number}.${tab.index + 1}` }}
            />
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        aria-label={`${name} ${t('studio.addTab', lang)}`}
        onClick={() => ed.add(tabOps(block, 'add', 0, '', lang))}
      >
        {t('studio.addTab', lang)}
      </Button>
    </div>
  );
}
