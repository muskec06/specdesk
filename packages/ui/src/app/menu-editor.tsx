// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n.js';
import {
  addGroupOps,
  groupOps,
  hiddenOf,
  hiddenOps,
  menuChoices,
  menuOf,
  moveGroupOps,
  moveItemOps,
  putOnMenuOps,
  removeGroupOps,
} from '../model/menu-editor.js';
import type { PatchOp } from '../model/object-editor.js';
import { pageNames } from '../model/page-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { useApp } from './context.js';
import { RolePicks } from './role-picks.js';
import { useSpecRoles, useStudioDraft, type StudioDraft } from './studio-draft.js';

const APP_FILE = 'views/_app.yaml';

/** Menu groups and items of views/_app.yaml (Phase 7/07b). */
export function MenuEditor({ checked }: { checked: StudioDiagnostic[] }) {
  const { lang, model } = useApp();
  const roles = useSpecRoles();
  const d = useStudioDraft(APP_FILE, checked);
  const [label, setLabel] = useState('');
  const [first, setFirst] = useState('');
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const menu = menuOf(d.text ?? '', lang, d.diagnostics);
  const choices = menuChoices(
    model.objects.map((o) => o.name),
    pageNames(d.text ?? ''),
    model.views,
  );
  const hidden = hiddenOf(d.text ?? '');
  const objects = model.objects.map((o) => o.name);
  const placed = new Set(menu?.flatMap((g) => g.items) ?? []);
  const off = objects.filter((o) => !placed.has(o) || hidden.includes(o));

  return (
    <section aria-label={t('studio.menu', lang)} className="flex flex-col gap-3">
      <h3 className="font-semibold">{t('studio.menu', lang)}</h3>
      {d.bar}
      <fieldset disabled={d.pendingCheck} className="contents">
        {!menu ? <p className="text-sm text-muted">{t('studio.menuDefault', lang)}</p> : null}
        <ol className="flex flex-col gap-2 text-sm" key={d.version}>
          {menu?.map((g) => {
            const name = t('studio.groupN', lang, { n: g.index + 1 });
            const edit = (next: { label?: string; items?: string[]; roles?: string[] }) =>
              d.add(groupOps(g, next, lang));
            const moveItem = (i: number, by: number) => {
              const next = [...g.items];
              const [x] = next.splice(i, 1);
              next.splice(Math.max(0, Math.min(next.length, i + by)), 0, x!);
              edit({ items: next });
            };
            return (
              <li
                key={g.index}
                role="group"
                aria-label={name}
                className="flex flex-col gap-2 rounded-sd-sm border border-border p-2"
              >
                <div className="flex flex-wrap items-center gap-1">
                  <Input
                    aria-label={`${name} ${t('studio.groupLabel', lang)}`}
                    placeholder={t('studio.groupLabel', lang)}
                    defaultValue={g.label}
                    onBlur={(e) => edit({ label: e.target.value })}
                    className="w-48"
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${name} ${t('studio.up', lang)}`}
                    onClick={() => d.add(moveGroupOps(g.index, -1))}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${name} ${t('studio.down', lang)}`}
                    onClick={() => d.add(moveGroupOps(g.index, 1))}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => d.add(removeGroupOps(menu, g.index))}
                  >
                    {t('studio.removeGroup', lang, { name })}
                  </Button>
                </div>
                <RolePicks
                  legend={t('studio.shownTo', lang)}
                  name={`${name} ${t('studio.shownTo', lang)}`}
                  hint={t('studio.everyone', lang)}
                  roles={roles}
                  value={g.roles}
                  onChange={(next) => edit({ roles: next })}
                />
                {g.problems.map((p, i) => (
                  <p key={i} className="text-danger">
                    <span className="font-mono">{p.code}</span> {p.message}{' '}
                    <span className="text-muted">{p.hint}</span>
                  </p>
                ))}
                <ul className="flex flex-col gap-1">
                  {g.items.map((item, i) => (
                    <li key={item} className="flex items-center gap-1">
                      <span className="w-44 font-mono">{item}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${item} ${t('studio.up', lang)}`}
                        onClick={() => moveItem(i, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${item} ${t('studio.down', lang)}`}
                        onClick={() => moveItem(i, 1)}
                      >
                        ↓
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${item} ${t('studio.remove', lang)}`}
                        onClick={() => edit({ items: g.items.filter((x) => x !== item) })}
                      >
                        ×
                      </Button>
                      {menu.length > 1 ? (
                        <NativeSelect
                          aria-label={`${item} ${t('studio.moveTo', lang)}`}
                          value=""
                          onChange={(e) =>
                            e.target.value &&
                            d.add(moveItemOps(menu, item, g.index, Number(e.target.value)))
                          }
                          className="w-40"
                        >
                          <option value="">{t('studio.moveTo', lang)}</option>
                          {menu.map((o) =>
                            o.index === g.index ? null : (
                              <option key={o.index} value={o.index}>
                                {o.label || t('studio.groupN', lang, { n: o.index + 1 })}
                              </option>
                            ),
                          )}
                        </NativeSelect>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <NativeSelect
                  aria-label={`${name} ${t('studio.addItem', lang)}`}
                  value=""
                  onChange={(e) => e.target.value && edit({ items: [...g.items, e.target.value] })}
                  className="w-56"
                >
                  <option value="">{t('studio.addItem', lang)}</option>
                  {choices
                    .filter((c) => !placed.has(c) && !hidden.includes(c))
                    .map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                </NativeSelect>
              </li>
            );
          })}
        </ol>
        <div
          role="group"
          aria-label={t('studio.newGroup', lang)}
          className="flex flex-wrap items-center gap-2 text-sm"
        >
          <Input
            aria-label={t('studio.newGroupLabel', lang)}
            placeholder={t('studio.groupLabel', lang)}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="w-48"
          />
          <NativeSelect
            aria-label={t('studio.newGroupItem', lang)}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            className="w-48"
          >
            <option value="">{t('studio.newGroupItem', lang)}</option>
            {choices
              .filter((c) => !hidden.includes(c))
              .map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
          </NativeSelect>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const r = addGroupOps(menu, label, first);
              d.add(r);
              if (typeof r !== 'string') {
                setLabel('');
                setFirst('');
              }
            }}
          >
            {t('studio.addGroup', lang)}
          </Button>
        </div>
        {off.length ? (
          <div
            role="group"
            aria-label={t('studio.hiddenObjects', lang)}
            className="flex flex-col gap-1 text-sm"
          >
            <p className="font-medium">{t('studio.hiddenObjects', lang)}</p>
            <p className="text-muted">{t('studio.hiddenHint', lang)}</p>
            <div className="flex flex-wrap gap-3">
              {off.map((o) => (
                <label key={o} className="flex items-center gap-1">
                  <Checkbox
                    aria-label={`${o} ${t('studio.set.hidden', lang)}`}
                    checked={hidden.includes(o)}
                    onCheckedChange={(v) => d.add(hiddenOps(hidden, o, v === true))}
                  />
                  <span className="font-mono">{o}</span>
                </label>
              ))}
            </div>
          </div>
        ) : null}
      </fieldset>
    </section>
  );
}

/**
 * "Put on the menu" for an object or page that is not on it. In the page editor the menu is
 * in the file being edited, so the ops join that draft; elsewhere they are saved at once.
 */
export function MenuButton({ item, draft }: { item: string; draft?: StudioDraft }) {
  const { source, lang } = useApp();
  const client = useQueryClient();
  const file = useQuery({
    queryKey: ['studio', 'file', APP_FILE],
    queryFn: () => source.studioFile!(APP_FILE),
    enabled: !draft && Boolean(source.studioFile),
    retry: false,
  });
  const text = draft ? draft.text : file.data?.text;
  if (text === undefined) return null;
  const ops: PatchOp[] = putOnMenuOps(menuOf(text), item, hiddenOf(text));
  if (!ops.length) return null;
  const put = async () => {
    if (draft) return draft.add(ops);
    await source.studioPatch!(APP_FILE, ops, { dryRun: false, base: file.data!.tag });
    await client.invalidateQueries({ queryKey: ['studio'] });
  };
  return (
    <Button variant="secondary" size="sm" onClick={() => void put()}>
      {t('studio.putOnMenu', lang)}
    </Button>
  );
}
