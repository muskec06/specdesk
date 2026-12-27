// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: fields no two records have the same values in, together (D-306). */
import { useQuery } from '@tanstack/react-query';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { t } from '../i18n-studio.js';
import {
  fieldWords,
  firstTogether,
  togetherFields,
  uniqueOf,
  uniqueOps,
} from '../model/check-editor.js';
import type { FieldRow } from '../model/object-editor.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import type { StudioDraft } from './studio-draft.js';
import { CARD, RowButton } from './studio-parts.js';

export function UniqueEditor({
  d,
  path,
  fields,
}: {
  d: StudioDraft;
  path: string;
  fields: FieldRow[];
}) {
  const { lang, source } = useApp();
  const text = d.text ?? '';
  const all = uniqueOf(text, d.diagnostics);
  const groups = all.map((g) => g.fields);
  const set = (next: string[][]) => d.add(uniqueOps(next));
  const tag = d.file.data?.tag;
  const broken = useQuery({
    queryKey: ['studio', 'broken', path, tag, JSON.stringify(groups)],
    queryFn: () => source.studioBroken!(path, d.ops),
    enabled: Boolean(source.studioBroken && tag && all.length && !d.pendingCheck),
    retry: false,
  });
  const next = firstTogether(fields, groups);
  return (
    <section aria-label={t('studio.unique2', lang)} className={cn(CARD, 'flex flex-col gap-3')}>
      <h3 className="text-sm font-semibold">{t('studio.unique2', lang)}</h3>
      <fieldset disabled={d.pendingCheck} className="contents">
        {all.map((g, i) => {
          const name = g.fields.map((f) => fieldWords(text, f, lang)).join(' + ');
          const found = broken.data?.find((b) => b.check === `unique ${g.fields.join(', ')}`);
          return (
            <div
              key={`${i}/${d.version}`}
              role="group"
              aria-label={name}
              className="flex flex-col gap-2 border-t border-border pt-3 text-sm first:border-0 first:pt-0"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <FieldList
                  label={name}
                  addLabel={`${name} ${t('studio.unique2.addField', lang)}`}
                  addText={t('studio.unique2.addField', lang)}
                  show={(f) => fieldWords(text, f, lang)}
                  itemPrefix={`${name} `}
                  items={g.fields}
                  fields={togetherFields(fields)}
                  onChange={(v) => {
                    // One field alone is no group: the bin takes it all away.
                    if (v.length > 1) set(groups.map((x, k) => (k === i ? v : x)));
                  }}
                />
                <RowButton
                  does="remove"
                  label={`${name} ${t('studio.remove', lang)}`}
                  onClick={() => set(groups.filter((_, k) => k !== i))}
                />
              </div>
              {g.problems.map((p, k) => (
                <p key={k} className="text-danger">
                  <span className="font-mono">{p.code}</span> {p.message}{' '}
                  <span className="text-muted">{p.hint}</span>
                </p>
              ))}
              {found ? (
                <p role="status" className="text-warning">
                  {t('studio.unique2.taken', lang, { n: found.count, example: found.example })}
                </p>
              ) : null}
            </div>
          );
        })}
        <p className="text-sm text-muted">
          {t(all.length ? 'studio.unique2.hint' : 'studio.unique2.none', lang)}
        </p>
        {next ? (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() => set([...groups, next])}
          >
            {t('studio.unique2.add', lang)}
          </Button>
        ) : null}
      </fieldset>
    </section>
  );
}
