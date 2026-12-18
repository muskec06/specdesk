// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n.js';
import {
  BLOCK_KINDS,
  BLOCK_SETTINGS,
  addBlockOps,
  blockOps,
  moveBlockOps,
  pageOf,
  removeBlockOps,
  type BlockKind,
  type BlockRow,
} from '../model/page-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { useApp } from './context.js';
import { MenuButton } from './menu-editor.js';
import { useStudioDraft } from './studio-draft.js';

const CHOICES: Record<string, readonly string[]> = {
  chart: ['bar', 'line', 'donut'],
  period: ['', 'day', 'week', 'month', 'quarter', 'year'],
  by: ['', 'day', 'week', 'month', 'quarter', 'year'],
  span: ['', '1', '2', '3', '4'],
};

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
  const { source, lang, model } = useApp();
  const d = useStudioDraft(path, checked);
  const [kind, setKind] = useState<BlockKind>('kpi');
  const [object, setObject] = useState('');
  const route = `/p/${page}`;
  const preview = useQuery({
    queryKey: ['studio', 'preview', path, d.file.data?.tag, JSON.stringify(d.ops), route],
    queryFn: () => source.studioPreview!(path, d.ops, route),
    enabled: Boolean(source.studioPreview && d.file.data),
    placeholderData: (prev) => prev,
  });
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const info = pageOf(d.text ?? '', page, lang, d.diagnostics);
  const objects = model.objects.map((o) => o.name);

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
        <fieldset disabled={d.pendingCheck} className="contents">
          <ol className="flex flex-col gap-2" key={d.version}>
            {info.blocks.map((b) => (
              <BlockCard
                key={b.index}
                block={b}
                objects={objects}
                onSet={(key, value) => d.add(blockOps(page, b, key, value, lang))}
                onMove={(by) => d.add(moveBlockOps(page, b.index, by))}
                onRemove={() => d.add(removeBlockOps(page, info, b.index))}
              />
            ))}
          </ol>
          <div
            role="group"
            aria-label={t('studio.newBlock', lang)}
            className="flex flex-wrap items-center gap-2"
          >
            <NativeSelect
              aria-label={t('studio.blockKind', lang)}
              value={kind}
              onChange={(e) => setKind(e.target.value as BlockKind)}
              className="w-32"
            >
              {BLOCK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </NativeSelect>
            {kind === 'text' || kind === 'links' ? null : (
              <NativeSelect
                aria-label={t('studio.blockObject', lang)}
                value={object}
                onChange={(e) => setObject(e.target.value)}
                className="w-48"
              >
                <option value="">{t('studio.blockObject', lang)}</option>
                {objects.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </NativeSelect>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => d.add(addBlockOps(page, kind, object, lang))}
            >
              {t('studio.addBlock', lang)}
            </Button>
          </div>
        </fieldset>
      )}
      {source.studioPreview ? (
        <figure className="flex flex-col gap-1">
          <figcaption className="text-sm font-medium">
            {t('studio.preview', lang)} <code className="text-muted">{route}</code>
          </figcaption>
          <pre
            aria-label={t('studio.preview', lang)}
            className="overflow-auto rounded-sd-sm bg-surface-2 p-2 text-xs"
          >
            {preview.data?.text ?? (preview.isError ? String(preview.error) : '…')}
          </pre>
        </figure>
      ) : null}
    </section>
  );
}

function BlockCard({
  block,
  objects,
  onSet,
  onMove,
  onRemove,
}: {
  block: BlockRow;
  objects: string[];
  onSet: (key: string, value: string) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  const { lang } = useApp();
  const name = t('studio.blockN', lang, {
    n: block.index + 1,
    kind: block.kind || block.group?.kind || '?',
  });
  return (
    <li
      role="group"
      aria-label={name}
      className="flex flex-col gap-2 rounded-sd-sm border border-border p-2 text-sm"
    >
      <div className="flex items-center gap-1">
        <span className="flex-1 font-medium">{name}</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${name} ${t('studio.up', lang)}`}
          onClick={() => onMove(-1)}
        >
          ↑
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${name} ${t('studio.down', lang)}`}
          onClick={() => onMove(1)}
        >
          ↓
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${name} ${t('studio.remove', lang)}`}
          onClick={onRemove}
        >
          ×
        </Button>
      </div>
      {block.problems.map((p, i) => (
        <p key={i} className="text-danger">
          <span className="font-mono">{p.code}</span> {p.message}{' '}
          <span className="text-muted">{p.hint}</span>
        </p>
      ))}
      {block.kind ? (
        <div className="flex flex-wrap gap-3">
          {BLOCK_SETTINGS[block.kind].map((key) => {
            const label = `${name} ${key}`;
            const value = block.settings[key] ?? '';
            if (key === 'text' || key === 'links')
              return (
                <label key={key} className="flex w-full flex-col gap-1">
                  {key}
                  <textarea
                    aria-label={label}
                    defaultValue={value}
                    rows={Math.min(8, Math.max(2, value.split('\n').length))}
                    onBlur={(e) => onSet(key, e.target.value)}
                    className="rounded-sd-sm border border-border bg-surface p-2 font-mono text-xs"
                  />
                </label>
              );
            const choices = key === 'object' ? objects : CHOICES[key];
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
                    defaultValue={value}
                    onBlur={(e) => onSet(key, e.target.value)}
                    className={key === 'label' || key === 'filter' ? 'w-56' : 'w-36'}
                  />
                )}
              </label>
            );
          })}
        </div>
      ) : block.group ? (
        <p className="text-muted">
          {block.group.label ? `${block.group.label} · ` : ''}
          {t('studio.groupInSource', lang, { n: block.group.count })}
        </p>
      ) : null}
    </li>
  );
}
