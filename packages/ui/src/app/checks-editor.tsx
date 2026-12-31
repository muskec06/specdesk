// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: rules between the fields of a record (D-283). */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Input } from '../components/fields.js';
import { appLangs } from '../i18n.js';
import { t } from '../i18n-studio.js';
import type { FieldRow } from '../model/object-editor.js';
import {
  familyOf,
  fieldWords,
  firstSides,
  leftsFor,
  mustOf,
  ruleAsks,
  newRuleName,
  opsFor,
  refsOf,
  rightsFor,
  ruleNameOps,
  ruleOps,
  rulesOf,
  sidesOf,
  withLeft,
  type RuleOp,
  type RuleRow,
} from '../model/check-editor.js';
import { Choice } from './choice.js';
import { useApp } from './context.js';
import { useSpecModel, type StudioDraft } from './studio-draft.js';
import { CARD, RowButton, STACK } from './studio-parts.js';

const KEYS: Record<RuleOp, string> = {
  '>=': 'min',
  '>': 'more',
  '<=': 'max',
  '<': 'less',
  '=': 'same',
  '!=': 'other',
};

export function ChecksEditor({
  d,
  path,
  fields,
  lost,
}: {
  d: StudioDraft;
  path: string;
  fields: FieldRow[];
  /** Rules that went with a field in this draft. */
  lost: string[];
}) {
  const { lang, source } = useApp();
  const model = useSpecModel();
  const text = d.text ?? '';
  const all = rulesOf(text, d.diagnostics);
  // A rule of two fields can be shown as its formula, to make more of it.
  const [typed, setTyped] = useState<Record<string, boolean>>({});
  // One text for all while the app names no languages.
  const languages = model.app.languages?.length ? appLangs(model) : (['en'] as const);
  const label = (name: string, l = lang) =>
    name === 'today()' || name === 'now()'
      ? t(name === 'now()' ? 'studio.checks.now' : 'studio.checks.today', l)
      : fieldWords(text, name, l);
  /** Words for the start; they follow the fields until somebody writes better ones. */
  const words = (must: string): Record<string, string> => {
    const [a = '', b = ''] = refsOf(must);
    return Object.fromEntries(
      languages.map((l) => {
        const said = model.app.languages?.length ? l : lang;
        return [
          l,
          b
            ? t('studio.checks.words', said, { a: label(a, said), b: label(b, said) })
            : t('studio.checks.word', said, { a: label(a, said) }),
        ];
      }),
    );
  };
  const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

  const tag = d.file.data?.tag;
  const rules = JSON.stringify(all.filter((c) => !c.others).map((c) => [c.name, c.must]));
  const broken = useQuery({
    queryKey: ['studio', 'broken', path, tag, rules],
    queryFn: () => source.studioBroken!(path, d.ops),
    enabled: Boolean(source.studioBroken && tag && all.length && !d.pendingCheck),
    retry: false,
  });
  const gone = lost.filter((n) => !all.some((c) => c.name === n));

  return (
    <section aria-label={t('studio.checks', lang)} className={cn(CARD, 'flex flex-col gap-3')}>
      <h3 className="text-sm font-semibold">{t('studio.checks', lang)}</h3>
      {gone.length ? (
        <p role="status" className="text-sm text-warning">
          {t('studio.checks.lost', lang, { names: gone.join(', ') })}
        </p>
      ) : null}
      <fieldset disabled={d.pendingCheck} className="contents">
        {all.map((c) => {
          const set = (next: Partial<RuleRow>) => {
            const row = { ...c, ...next };
            if (next.must !== undefined && same(c.message, words(c.must)))
              row.message = words(next.must);
            d.add(ruleOps(all, c.name, row));
          };
          const of = (key: string) => `${c.name} ${key}`;
          const sides = typed[c.name] ? undefined : sidesOf(c.must);
          const family = familyOf(fields.find((f) => f.name === sides?.left));
          const found = broken.data?.find((b) => b.check === c.name);
          return (
            <div
              key={`${c.name}/${d.version}`}
              role="group"
              aria-label={c.name}
              className="flex flex-col gap-2 border-t border-border pt-3 text-sm first:border-0 first:pt-0"
            >
              <div className="flex flex-wrap items-end gap-3">
                <label className={STACK}>
                  {t('studio.emails.name', lang)}
                  <Input
                    aria-label={of(t('studio.emails.name', lang))}
                    defaultValue={c.name}
                    onBlur={(x) => {
                      const ops = ruleNameOps(all, c.name, x.target.value);
                      if (ops.length) d.add(ops);
                      else x.target.value = c.name;
                    }}
                    className="w-44"
                  />
                </label>
                {c.others ? (
                  <code className="min-w-64 flex-1 text-xs break-words">{ruleAsks(c)}</code>
                ) : sides ? (
                  <>
                    <label className={STACK}>
                      {t('studio.checks.left', lang)}
                      <Choice
                        name={of(t('studio.checks.left', lang))}
                        value={sides.left}
                        options={leftsFor(fields)}
                        show={(x) => label(x)}
                        onChange={(left) => set({ must: mustOf(withLeft(sides, left, fields)) })}
                      />
                    </label>
                    <label className={STACK}>
                      {t('studio.checks.op', lang)}
                      <Choice
                        name={of(t('studio.checks.op', lang))}
                        value={sides.op}
                        options={opsFor(family)}
                        show={(x) =>
                          t(
                            `studio.checks.${family === 'time' ? 'time' : 'is'}.${KEYS[x as RuleOp]}` as 'studio.checks.is.min',
                            lang,
                          )
                        }
                        onChange={(op) => set({ must: mustOf({ ...sides, op: op as RuleOp }) })}
                      />
                    </label>
                    <label className={STACK}>
                      {t('studio.checks.right', lang)}
                      <Choice
                        name={of(t('studio.checks.right', lang))}
                        value={sides.right}
                        options={rightsFor(sides.left, fields)}
                        show={(x) => label(x)}
                        onChange={(right) => set({ must: mustOf({ ...sides, right }) })}
                      />
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={of(t('studio.checks.formula', lang))}
                      onClick={() => setTyped((x) => ({ ...x, [c.name]: true }))}
                    >
                      {t('studio.checks.formula', lang)}
                    </Button>
                  </>
                ) : (
                  <label className={cn(STACK, 'min-w-64 flex-1')}>
                    {t('studio.checks.must', lang)}
                    <Input
                      data-text="formula"
                      aria-label={of(t('studio.checks.must', lang))}
                      defaultValue={c.must}
                      placeholder="status != 'open' or room != null"
                      onBlur={(x) => {
                        const must = x.target.value.trim();
                        if (!must) x.target.value = c.must;
                        else if (must !== c.must) set({ must });
                      }}
                      className="w-full font-mono"
                    />
                  </label>
                )}
                <span className="self-end">
                  <RowButton
                    does="remove"
                    label={of(t('studio.remove', lang))}
                    onClick={() => d.add(ruleOps(all, c.name))}
                  />
                </span>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                {languages.map((l) => {
                  const name = `${t('studio.checks.message', lang)}${languages.length > 1 ? ` (${l})` : ''}`;
                  return (
                    <label key={l} className={cn(STACK, 'min-w-64 flex-1')}>
                      {name}
                      <Input
                        lang={l}
                        aria-label={of(name)}
                        defaultValue={c.message[l] ?? ''}
                        maxLength={200}
                        onBlur={(x) => {
                          const v = x.target.value.trim();
                          const next = { ...c.message, [l]: v };
                          // A refusal needs words: the last ones stay.
                          if (!Object.values(next).some(Boolean))
                            x.target.value = c.message[l] ?? '';
                          else if (v !== (c.message[l] ?? '')) set({ message: next });
                        }}
                        className="w-full"
                      />
                    </label>
                  );
                })}
                <label className={STACK}>
                  {t('studio.checks.field', lang)}
                  <Choice
                    name={of(t('studio.checks.field', lang))}
                    value={c.field}
                    options={fields
                      .filter((f) => f.settings['hidden'] !== 'true')
                      .map((f) => f.name)}
                    show={(x) => label(x)}
                    empty={t('studio.checks.first', lang)}
                    onChange={(field) => set({ field })}
                  />
                </label>
              </div>
              {c.problems.map((p, i) => (
                <p key={i} className="text-danger">
                  <span className="font-mono">{p.code}</span> {p.message}{' '}
                  <span className="text-muted">{p.hint}</span>
                </p>
              ))}
              {found ? (
                <p role="status" className="text-warning">
                  {t(
                    found.count === 1 && !found.more
                      ? 'studio.checks.broken1'
                      : 'studio.checks.broken',
                    lang,
                    {
                      n: `${found.count}${found.more ? '+' : ''}`,
                      example: found.example,
                    },
                  )}
                </p>
              ) : null}
            </div>
          );
        })}
        <p className="text-sm text-muted">
          {t(all.length ? 'studio.checks.hint' : 'studio.checks.none', lang)}
        </p>
        {fields.length ? (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() => {
              const first = firstSides(fields);
              const must = first ? mustOf(first) : `${fields[0]!.name} != null`;
              const name = newRuleName(all, must);
              d.add(
                ruleOps(all, name, { name, must, message: words(must), field: '', problems: [] }),
              );
            }}
          >
            {t('studio.checks.add', lang)}
          </Button>
        ) : null}
      </fieldset>
    </section>
  );
}
