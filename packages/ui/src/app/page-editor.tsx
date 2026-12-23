// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Input, NativeSelect } from '../components/fields.js';
import { t, type Lang } from '../i18n.js';
import { blockObject, condFields } from '../model/conditions.js';
import { modelRows, type PatchOp } from '../model/object-editor.js';
import {
  BLOCK_KINDS,
  BLOCK_SETTINGS,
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
import { GROUP_TYPES, NUMBER_TYPES, sortKeys, sortText } from '../model/view-editor.js';
import { Choice } from './choice.js';
import { FieldList } from './field-list.js';
import { MeasureEditor } from './measure-editor.js';
import { ConditionEditor } from './condition-editor.js';
import { DeleteButton } from './delete-button.js';
import { useApp } from './context.js';
import { ItemButtons } from './item-buttons.js';
import { AddLink, LinkRows, TargetSelect } from './link-rows.js';
import { IconSelect } from './icon-select.js';
import { MenuButton } from './menu-editor.js';
import { SortEditor } from './sort-editor.js';
import { RolePicks } from './role-picks.js';
import { StudioPreview, useSpecModel, useSpecRoles, useStudioDraft } from './studio-draft.js';

/** Settings that name a field, by the types it may have. */
const FIELD_KEYS: Record<string, readonly string[]> = {
  date: ['date', 'datetime'],
  group: GROUP_TYPES,
};
const UNITS = ['', 'day', 'week', 'month', 'quarter', 'year'];
const FLAG = ['', 'true', 'false'];
const CHOICES: Record<string, readonly string[]> = {
  chart: ['bar', 'line', 'donut'],
  period: UNITS,
  better: ['', 'up', 'down'],
  by: UNITS,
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

/** What every block card needs to turn edits into ops (faz-12/02b). */
interface Editing {
  page: string;
  lang: Lang;
  objects: string[];
  roles: string[];
  add: (ops: PatchOp[] | string) => void;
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
  };

  return (
    <section aria-label={t('studio.blocks', lang)} className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 font-semibold">{t('studio.blocks', lang)}</h3>
        <MenuButton item={`page:${page}`} draft={d} />
      </div>
      {d.bar}
      {!info ? (
        <p className="text-sm text-danger">{t('studio.noPage', lang, { name: page })}</p>
      ) : (
        <fieldset disabled={d.pendingCheck} className="contents" key={d.version}>
          <PageSettings info={info} ed={ed} />
          <BlockList rows={info.blocks} ed={ed} container={`pages.${page}.blocks`} />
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

/** Columns and header of the page (faz-12/02b). */
function PageSettings({ info, ed }: { info: PageInfo; ed: Editing }) {
  const { lang } = ed;
  const set = (key: string, value: string) => ed.add(pageOps(info, key, value, lang));
  const name = t('studio.pageLayout', lang);
  return (
    <div
      role="group"
      aria-label={name}
      className="flex flex-wrap gap-3 rounded-sd-sm border border-border p-2 text-sm"
    >
      <label className="flex flex-col gap-1">
        {t('studio.label', lang)}
        <Input
          aria-label={`${name} ${t('studio.label', lang)}`}
          defaultValue={info.text.label}
          placeholder={info.text.labelFallback || info.name}
          onBlur={(e) => set('label', e.target.value)}
          className="w-48"
        />
      </label>
      <label className="flex flex-col gap-1">
        {t('studio.icon', lang)}
        <IconSelect
          label={`${name} ${t('studio.icon', lang)}`}
          value={info.settings['icon'] ?? ''}
          onChange={(v) => set('icon', v)}
        />
      </label>
      {(['columns', 'band'] as const).map((key) => (
        <label key={key} className="flex flex-col gap-1">
          {key}
          <NativeSelect
            aria-label={`${name} ${key}`}
            value={info.settings[key] ?? ''}
            onChange={(e) => set(key, e.target.value)}
            className="w-24"
          >
            {CHOICES[key]!.map((c) => (
              <option key={c} value={c}>
                {c || '—'}
              </option>
            ))}
          </NativeSelect>
        </label>
      ))}
      {(['subtitle', 'cover'] as const).map((key) => (
        <label key={key} className="flex flex-col gap-1">
          {key}
          <Input
            aria-label={`${name} ${key}`}
            data-text={BLOCK_TEXT_FORMS[key]}
            defaultValue={info.settings[key] ?? ''}
            placeholder={key === 'cover' ? 'assets/cover.jpg' : ''}
            onBlur={(e) => set(key, e.target.value)}
            className="w-56"
          />
        </label>
      ))}
      <RolePicks
        legend={t('studio.shownTo', lang)}
        name={`${name} ${t('studio.shownTo', lang)}`}
        hint={t('studio.everyone', lang)}
        roles={ed.roles}
        value={(info.settings['roles'] ?? '').split(', ').filter(Boolean)}
        onChange={(roles) => set('roles', roles.join(', '))}
      />
      <div className="flex w-full flex-col gap-1">
        actions
        <LinkRows
          name={`${name} actions`}
          rows={info.actions}
          onOps={ed.add}
          onAdd={(link) => ed.add(addActionOps(info, link))}
          onRemove={(i) => ed.add(removeActionOps(info, i))}
        />
      </div>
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
  const kinds: readonly BlockKind[] = owner ? INNER_KINDS : BLOCK_KINDS;
  const [kind, setKind] = useState<BlockKind>('kpi');
  const add = (object: string, link?: NewLink) => {
    const files = model.objects
      .find((o) => o.name === object)
      ?.fields.find((f) => f.type === 'attachment')?.name;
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
        className="w-32"
      >
        {kinds.map((k) => (
          <option key={k} value={k}>
            {k}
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
          className="w-48"
        >
          <option value="">{t('studio.blockObject', lang)}</option>
          {(kind === 'component' ? (model.components ?? []).map((c) => c.name) : ed.objects).map(
            (o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ),
          )}
        </NativeSelect>
      )}
    </div>
  );
}

function BlockCard({ block, ed, number }: { block: BlockRow; ed: Editing; number: string }) {
  const { lang, objects } = ed;
  const model = useSpecModel();
  const components = (model.components ?? []).map((c) => c.name);
  const about = blockObject(block.settings, model.objects);
  const filterFields = about ? condFields(modelRows(about, lang), lang) : [];
  const numbers = filterFields.filter((f) => NUMBER_TYPES.includes(f.type)).map((f) => f.name);
  const name = t('studio.blockN', lang, { n: number, kind: block.kind || '?' });
  const onSet = (key: string, value: string) => ed.add(blockOps(ed.page, block, key, value, lang));
  return (
    <li
      role="group"
      aria-label={name}
      className="flex flex-col gap-2 rounded-sd-sm border border-border p-2 text-sm"
    >
      <div className="flex items-center gap-1">
        <span className="flex-1 font-medium">{name}</span>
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
      {block.kind && block.kind !== 'tabs' ? (
        <div className="flex flex-wrap gap-3">
          {BLOCK_SETTINGS[block.kind].map((key) => {
            const label = `${name} ${key}`;
            const value = block.settings[key] ?? '';
            if (key === 'links')
              return (
                <LinkRows
                  key={key}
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
            if (key === 'images') return <Pictures key={key} block={block} ed={ed} name={name} />;
            if (key === 'to')
              return (
                <div key={key} className="flex flex-col gap-1">
                  {key}
                  <TargetSelect
                    name={label}
                    value={value}
                    empty="—"
                    onChange={(v) => onSet(key, v)}
                  />
                </div>
              );
            if (key === 'text')
              return (
                <label key={key} className="flex w-full flex-col gap-1">
                  {key}
                  <textarea
                    aria-label={label}
                    data-text={BLOCK_TEXT_FORMS[key]}
                    defaultValue={value}
                    rows={Math.min(8, Math.max(2, value.split('\n').length))}
                    onBlur={(e) => onSet(key, e.target.value)}
                    className="rounded-sd-sm border border-border bg-surface p-2 font-mono text-xs"
                  />
                </label>
              );
            if (key === 'filter' || key === 'goal_filter')
              return (
                <ConditionEditor
                  key={key}
                  label={key}
                  name={label}
                  value={value}
                  fields={filterFields}
                  onChange={(v) => onSet(key, v)}
                />
              );
            if (key === 'sort')
              return (
                <SortEditor
                  key={key}
                  name={label}
                  sort={sortKeys(value)}
                  fields={filterFields.filter((f) => f.type !== 'multiselect').map((f) => f.name)}
                  onChange={(v) => onSet(key, sortText(v))}
                />
              );
            if (key === 'measure')
              return (
                <div key={key} className="flex flex-col gap-1">
                  {key}
                  <MeasureEditor
                    name={label}
                    fieldName={`${label} ${t('list.field', lang)}`}
                    value={value}
                    numbers={numbers}
                    empty="—"
                    onChange={(v) => onSet(key, v)}
                  />
                </div>
              );
            if (key === 'goal') {
              const typed = !value || !Number.isNaN(Number(value));
              return (
                <div key={key} className="flex flex-col gap-1">
                  {key}
                  <span className="flex flex-wrap gap-2">
                    <NativeSelect
                      aria-label={`${label} ${t('studio.goalKind', lang)}`}
                      value={typed ? '' : 'measure'}
                      onChange={(e) => onSet(key, e.target.value ? 'count' : '10')}
                      className="w-32"
                    >
                      <option value="">{t('studio.goalNumber', lang)}</option>
                      <option value="measure">{t('studio.goalMeasure', lang)}</option>
                    </NativeSelect>
                    {typed ? (
                      <Input
                        aria-label={label}
                        defaultValue={value}
                        onBlur={(e) => onSet(key, e.target.value)}
                        className="w-28"
                      />
                    ) : (
                      <MeasureEditor
                        name={label}
                        fieldName={`${label} ${t('list.field', lang)}`}
                        value={value}
                        numbers={numbers}
                        onChange={(v) => onSet(key, v)}
                      />
                    )}
                  </span>
                </div>
              );
            }
            if (key === 'fields')
              return (
                <FieldList
                  key={key}
                  label={key}
                  name={label}
                  addLabel={`${label}: ${t('studio.addColumn', lang)}`}
                  itemPrefix={`${label} `}
                  items={value.split(', ').filter(Boolean)}
                  fields={(about?.fields ?? [])
                    .filter((f) => f.type !== 'table')
                    .map((f) => f.name)}
                  onChange={(v) => onSet(key, v.join(', '))}
                />
              );
            const fieldTypes = FIELD_KEYS[key];
            const picked =
              key === 'view'
                ? (model.views ?? [])
                    .filter((v) => v.object === about?.name && v.type === 'list')
                    .map((v) => v.name)
                : key === 'field'
                  ? (about?.fields ?? []).filter((f) => f.type === 'attachment').map((f) => f.name)
                  : fieldTypes
                    ? filterFields.filter((f) => fieldTypes.includes(f.type)).map((f) => f.name)
                    : undefined;
            if (picked)
              return (
                <label key={key} className="flex flex-col gap-1">
                  {key}
                  <Choice
                    name={label}
                    value={value}
                    options={picked}
                    empty="—"
                    onChange={(v) => onSet(key, v)}
                    className="w-36"
                  />
                </label>
              );
            const choices =
              key === 'object'
                ? objects
                : key === 'name' && block.kind === 'component'
                  ? components
                  : CHOICES[key];
            return (
              <label key={key} className="flex flex-col gap-1">
                {key}
                {choices ? (
                  <NativeSelect
                    aria-label={label}
                    value={value}
                    onChange={(e) => onSet(key, e.target.value)}
                    className="w-36"
                  >
                    {!choices.includes(value) ? <option value={value}>{value}</option> : null}
                    {choices.map((c) => (
                      <option key={c} value={c}>
                        {c || '—'}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input
                    aria-label={label}
                    data-text={BLOCK_TEXT_FORMS[key]}
                    defaultValue={value}
                    onBlur={(e) => onSet(key, e.target.value)}
                    className={key === 'label' || key === 'description' ? 'w-56' : 'w-36'}
                  />
                )}
              </label>
            );
          })}
        </div>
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
    </li>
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
      images
      {rows.length ? (
        <table aria-label={`${name} ${t('studio.pictures', lang)}`}>
          <thead>
            <tr className="text-left text-muted">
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
