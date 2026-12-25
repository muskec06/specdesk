// SPDX-License-Identifier: AGPL-3.0-or-later
/** Several new fields in one go: a line each, the last one always empty (faz-20/05a). */
import { studioName } from '../model/studio-names.js';
import { useSpecModel } from './studio-draft.js';
import { useQuery } from '@tanstack/react-query';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { label } from '../i18n.js';
import { t } from '../i18n-studio.js';
import { FIELD_TYPES, NO_FIELD, nameFrom, type NewField } from '../model/object-editor.js';
import { useApp } from './context.js';

export const TEXT_FORMATS = ['email', 'phone', 'url'];

/** What a link may point at: objects served, those only on disk yet, and `user`. */
export function useTargets(): string[] {
  const { model, source } = useApp();
  const files = useQuery({
    queryKey: ['studio', 'files'],
    queryFn: () => source.studioFiles!(),
    enabled: Boolean(source.studioFiles),
  });
  const written = (files.data ?? []).flatMap(
    (f) => /^objects\/([a-z][a-z0-9_]*)\.yaml$/.exec(f.path)?.[1] ?? [],
  );
  return [...new Set([...model.objects.map((o) => o.name), ...written, 'user'])];
}

/** What people read for an object: its label where the model has it. */
export function useObjectNames(): (name: string) => string {
  const { lang } = useApp();
  const model = useSpecModel();
  return (name) => {
    const def = model.objects.find((o) => o.name === name);
    return def ? label(def.label, lang) : studioName('object', name, lang);
  };
}

export function NewFields({
  prefix = '',
  fields,
  tables = false,
  onChange,
  onEnter,
}: {
  /** Put before every control's name: the child table the fields are for. */
  prefix?: string;
  fields: NewField[];
  /** Whether a field may be a child table. */
  tables?: boolean;
  onChange: (fields: NewField[]) => void;
  /** Enter in a name or option field. */
  onEnter?: () => void;
}) {
  const { lang } = useApp();
  const targets = useTargets();
  const objectName = useObjectNames();
  const lines = [...fields, NO_FIELD];
  const set = (i: number, next: Partial<NewField>) =>
    onChange(
      lines
        .map((x, j) => (j === i ? { ...x, ...next } : x))
        .slice(0, Math.max(fields.length, i + 1)),
    );
  const enter = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || !onEnter) return;
    e.preventDefault();
    onEnter();
  };
  return (
    <div className="flex flex-col gap-1">
      {lines.map((f, i) => {
        const name = `${prefix}${t('studio.newField', lang, { n: i + 1 })}`;
        const own = nameFrom(f.label);
        return (
          <div key={i} role="group" aria-label={name} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={`${name} ${t('studio.name', lang)}`}
              placeholder={t('studio.newName', lang)}
              value={f.label}
              onChange={(e) => set(i, { label: e.target.value })}
              onKeyDown={enter}
              className="w-48"
            />
            <NativeSelect
              aria-label={`${name} ${t('studio.type', lang)}`}
              value={f.type}
              onChange={(e) => set(i, { type: e.target.value, options: '' })}
              className="w-auto min-w-40"
            >
              {FIELD_TYPES.filter((x) => x !== 'link' && (tables || x !== 'table')).map((x) => (
                <option key={x} value={x}>
                  {studioName('type', x, lang)}
                </option>
              ))}
              {TEXT_FORMATS.map((x) => (
                <option key={x} value={`text:${x}`}>
                  {studioName('type', x, lang)}
                </option>
              ))}
              <optgroup label={studioName('type', 'link', lang)}>
                {targets.map((x) => (
                  <option key={x} value={`link:${x}`}>
                    → {x === 'user' ? t('studio.accountTarget', lang) : objectName(x)}
                  </option>
                ))}
              </optgroup>
            </NativeSelect>
            {f.type.endsWith('select') ? (
              <Input
                aria-label={`${name} ${t('studio.set.options', lang)}`}
                data-text="names"
                placeholder={t('studio.optionsHint', lang)}
                value={f.options}
                onChange={(e) => set(i, { options: e.target.value })}
                onKeyDown={enter}
                className="w-56"
              />
            ) : f.type === 'bool' ? (
              <NativeSelect
                aria-label={`${name} ${t('studio.default', lang)}`}
                value={f.options}
                onChange={(e) => set(i, { options: e.target.value })}
                className="w-auto min-w-40"
              >
                <option value="">{t('studio.default', lang)}</option>
                <option value="true">{t('value.yes', lang)}</option>
                <option value="false">{t('value.no', lang)}</option>
              </NativeSelect>
            ) : null}
            <label className="flex items-center gap-1 text-sm">
              <Checkbox
                aria-label={`${name} ${t('studio.required', lang)}`}
                checked={f.required}
                onCheckedChange={(required) => set(i, { required })}
              />
              {t('studio.required', lang)}
            </label>
            {own && own !== f.label.toLowerCase() ? (
              <code className="text-xs text-muted">{own}</code>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
