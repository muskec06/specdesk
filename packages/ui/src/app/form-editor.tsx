// SPDX-License-Identifier: AGPL-3.0-or-later
import { studioName } from '../model/studio-names.js';
import { cn } from '../cn.js';
import { CARD, HEAD, NAME, RowButton, STACK } from './studio-parts.js';
import type { Field, ObjectDef } from '@specdesk/spec/browser';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { label, type Lang } from '../i18n.js';
import { t } from '../i18n-studio.js';
import {
  askable,
  fieldsOps,
  FORM_TEXTS,
  formLabelOps,
  formRole,
  formRows,
  formTextOps,
  newFormSteps,
  offerShowOps,
  offerWhereOps,
  removeFormOps,
  requiredOps,
  setOps,
  showable,
  type FormRow,
} from '../model/form-editor.js';
import { condFields } from '../model/conditions.js';
import { modelRows, nameFrom } from '../model/object-editor.js';
import { SourceError } from '../model/source.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { CheckList } from './check-list.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import { useObjectNames } from './new-fields.js';
import {
  StudioPreview,
  useSpecModel,
  useSpecRoles,
  useStudioDraft,
  type StudioDraft,
} from './studio-draft.js';

/** Forms for people without an account (`forms` in app.yaml, faz-21/04d). */
export function FormEditor({
  checked,
  files,
}: {
  checked: StudioDiagnostic[];
  /** Spec files on disk: a package's object without one has no place for a role. */
  files: string[];
}) {
  const { lang } = useApp();
  const d = useStudioDraft('app.yaml', checked);
  const [open, setOpen] = useState<string>();
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const forms = formRows(d.text ?? '', lang, d.diagnostics);
  const form = open === '' ? undefined : (forms.find((f) => f.name === open) ?? forms[0]);
  const elsewhere = d.diagnostics.filter((x) => !form?.problems.includes(x));

  return (
    <section className="flex flex-col gap-3">
      {d.bar}
      {forms.length ? (
        <div role="tablist" className="flex flex-wrap gap-1">
          {[...forms.map((f) => f.name), ''].map((name) => (
            <Button
              key={name}
              role="tab"
              size="sm"
              aria-selected={name === (form?.name ?? '')}
              variant={name === (form?.name ?? '') ? 'secondary' : 'ghost'}
              onClick={() => setOpen(name)}
            >
              {name ? titleOf(forms.find((f) => f.name === name)!) : t('studio.form.new', lang)}
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">{t('studio.form.none', lang)}</p>
      )}
      {form ? (
        <FormSettings key={form.name} d={d} form={form} forms={forms} />
      ) : (
        <NewForm d={d} taken={forms.map((f) => f.name)} files={files} onMade={setOpen} />
      )}
      <CheckList diagnostics={elsewhere} />
    </section>
  );
}

const titleOf = (f: FormRow) => f.texts.label.label || f.texts.label.labelFallback || f.name;
const optionLabel = (field: Field, value: string, lang: Lang) =>
  label(field.options?.find((o) => o.value === value)?.label ?? { en: value }, lang);

function FormSettings({ d, form, forms }: { d: StudioDraft; form: FormRow; forms: FormRow[] }) {
  const { lang } = useApp();
  const model = useSpecModel();
  const def = model.objects.find((o) => o.name === form.object);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        {t('studio.form.info', lang, { object: form.object, role: form.role })}
      </p>
      <div className={cn(CARD, 'flex flex-col gap-4')}>
        <Address name={form.name} />
        <CheckList diagnostics={form.problems} />
        <fieldset disabled={d.pendingCheck} key={d.version} className="flex flex-col gap-4 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FORM_TEXTS.map((k) => (
              <label key={k} className={STACK}>
                {t(`studio.form.${k}`, lang)}
                <Input
                  defaultValue={form.texts[k].label}
                  placeholder={form.texts[k].labelFallback}
                  onBlur={(e) => d.add(formTextOps(form, k, e.target.value, lang))}
                />
              </label>
            ))}
          </div>
          {def ? (
            <>
              <Asked d={d} form={form} def={def} />
              <FixedValues d={d} form={form} def={def} />
            </>
          ) : (
            <p className="text-muted">{t('studio.form.noObject', lang)}</p>
          )}
        </fieldset>
        <Button
          className="self-start"
          variant="danger-quiet"
          size="sm"
          onClick={() => d.add(removeFormOps(forms, form.name))}
        >
          {t('studio.form.remove', lang, { name: form.name })}
        </Button>
      </div>
      <StudioPreview path="app.yaml" d={d} route={`/f/${form.name}`} />
    </div>
  );
}

/** The link for visitors, once the running app has the form. */
function Address({ name }: { name: string }) {
  const { lang, me, model } = useApp();
  if (!model.app.forms?.some((f) => f.name === name))
    return <p className="text-sm text-muted">{t('studio.form.later', lang)}</p>;
  const url = `${globalThis.location.origin}/f/${name}?tenant=${me.tenant_id}`;
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className={cn(STACK, 'min-w-0 flex-1')}>
        {t('studio.form.address', lang)}
        <Input readOnly value={url} onFocus={(e) => e.target.select()} />
      </label>
      <Button variant="secondary" onClick={() => void navigator.clipboard?.writeText(url)}>
        {t('action.copy', lang)}
      </Button>
      <a className="py-2 text-accent hover:underline" href={url} target="_blank" rel="noreferrer">
        {t('studio.form.open', lang)}
      </a>
    </div>
  );
}

/** The fields in order; each can be needed here and have its own name on the form. */
function Asked({ d, form, def }: { d: StudioDraft; form: FormRow; def: ObjectDef }) {
  const { lang } = useApp();
  const model = useSpecModel();
  const { fields, refused, shows } = askable(def, form.role, model.objects);
  const free = fields.map((f) => f.name).filter((n) => form.set[n] === undefined);
  return (
    <>
      <FieldList
        label={t('studio.form.fields', lang)}
        addLabel={t('studio.form.addField', lang)}
        items={form.fields}
        fields={free}
        onChange={(items) => d.add(fieldsOps(form, items, shows))}
        extra={(name) => {
          const f = def.fields.find((x) => x.name === name);
          return (
            <>
              <label className="flex items-center gap-1">
                <Checkbox
                  aria-label={`${name} ${t('studio.form.needed', lang)}`}
                  disabled={f?.required ?? false}
                  checked={Boolean(f?.required) || form.required.includes(name)}
                  onCheckedChange={(on) =>
                    d.add(
                      requiredOps(
                        form,
                        on === true
                          ? [...form.required, name]
                          : form.required.filter((x) => x !== name),
                      ),
                    )
                  }
                />
                {t('studio.form.needed', lang)}
              </label>
              <Input
                aria-label={`${name} ${t('studio.form.called', lang)}`}
                className="ml-2 w-48"
                defaultValue={form.labels[name]?.label ?? ''}
                placeholder={form.labels[name]?.labelFallback || (f ? label(f.label, lang) : '')}
                onBlur={(e) => d.add(formLabelOps(form, name, e.target.value, lang))}
              />
            </>
          );
        }}
      />
      {form.fields.map((name) => {
        const target = model.objects.find(
          (o) => form.offer[name] && o.name === def.fields.find((f) => f.name === name)?.to,
        );
        return target ? <Offer key={name} d={d} form={form} link={name} target={target} /> : null;
      })}
      {refused.length ? (
        <details>
          <summary className="cursor-pointer text-muted">
            {t('studio.form.refused', lang, { n: refused.length })}
          </summary>
          <ul className="mt-1 flex flex-col gap-1 pl-3">
            {refused.map((r) => (
              <li key={r.name}>
                <span className="font-mono">{r.name}</span>{' '}
                <span className="text-muted">{t(`studio.form.why.${r.why}`, lang)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

/** `offer` of a link: the records on its list and what everybody sees of them (faz-28/03). */
function Offer({
  d,
  form,
  link,
  target,
}: {
  d: StudioDraft;
  form: FormRow;
  link: string;
  target: ObjectDef;
}) {
  const { lang, model } = useApp();
  const { where, show } = form.offer[link]!;
  const can = showable(target, model.objects, lang);
  const texts = new Map(can.map((x) => [x.name, x.text]));
  const title = t('studio.form.offer', lang, { field: link, object: label(target.label, lang) });
  return (
    <div
      role="group"
      aria-label={title}
      className="flex flex-col gap-3 rounded-sd border border-border p-3"
    >
      <p className={HEAD}>{title}</p>
      <p className="text-muted">
        {t(where ? 'studio.form.offerSome' : 'studio.form.offerAll', lang, {
          object: label(target.label, lang),
        })}
      </p>
      <ConditionEditor
        label={t('studio.form.offerWhere', lang)}
        name={`${link} ${t('studio.form.offerWhere', lang)}`}
        value={where}
        fields={condFields(modelRows(target, lang), lang)}
        like={false}
        onChange={(v) => d.add(offerWhereOps(form, link, v))}
      />
      <FieldList
        label={t('studio.form.offerShow', lang)}
        name={`${link} ${t('studio.form.offerShow', lang)}`}
        addLabel={`${link} ${t('studio.form.offerAdd', lang)}`}
        addText={t('studio.form.offerAdd', lang)}
        items={show}
        fields={can.map((x) => x.name)}
        show={(f) => texts.get(f) ?? studioName('field', f, lang)}
        itemPrefix={`${link} `}
        onChange={(items) => d.add(offerShowOps(form, link, items))}
      />
    </div>
  );
}

/** `set`: values the visitor does not see, the same in every record sent with the form. */
function FixedValues({ d, form, def }: { d: StudioDraft; form: FormRow; def: ObjectDef }) {
  const { lang } = useApp();
  // Chosen but without a value yet: not in the spec.
  const [added, setAdded] = useState('');
  const can = askable(def, form.role).fields.filter(
    (f) => f.type !== 'attachment' && !form.fields.includes(f.name),
  );
  const names = Object.keys(form.set);
  const shown = added && !names.includes(added) ? [...names, added] : names;
  const title = t('studio.form.set', lang);
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-1">
      <p className={HEAD}>{title}</p>
      {shown.map((name) => {
        const f = def.fields.find((x) => x.name === name);
        return (
          <div key={name} className="flex items-center gap-1">
            <span className={cn('w-44', NAME)}>{name}</span>
            {f ? (
              <SetValueInput
                field={f}
                value={String(form.set[name] ?? '')}
                onChange={(v) => d.add(setOps(form, f, v))}
              />
            ) : null}
            <RowButton
              does="remove"
              label={`${title}: ${name} ${t('studio.remove', lang)}`}
              onClick={() => {
                setAdded('');
                if (f) d.add(setOps(form, f, ''));
              }}
            />
          </div>
        );
      })}
      <NativeSelect
        aria-label={t('studio.form.addSet', lang)}
        value=""
        onChange={(e) => setAdded(e.target.value)}
        className="w-auto min-w-56"
      >
        <option value="">{t('studio.form.addSet', lang)}</option>
        {can
          .filter((f) => !shown.includes(f.name))
          .map((f) => (
            <option key={f.name}>{f.name}</option>
          ))}
      </NativeSelect>
    </div>
  );
}

function SetValueInput({
  field,
  value,
  onChange,
}: {
  field: Field;
  value: string;
  onChange: (v: string) => void;
}) {
  const { lang } = useApp();
  const name = `${field.name} ${t('studio.setValue', lang)}`;
  const options =
    field.type === 'bool'
      ? ['true', 'false']
      : field.type === 'select'
        ? (field.options ?? []).map((o) => (typeof o === 'string' ? o : o.value))
        : undefined;
  if (!options)
    return (
      <Input
        aria-label={name}
        className="w-48"
        defaultValue={value}
        onBlur={(e) => onChange(e.target.value)}
      />
    );
  return (
    <NativeSelect
      aria-label={name}
      className="w-auto min-w-48"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="" />
      {options.map((o) => (
        <option key={o} value={o}>
          {field.type === 'bool' ? studioName('value', o, lang) : optionLabel(field, o, lang)}
        </option>
      ))}
    </NativeSelect>
  );
}

/** A title and an object; the role that may only create is made with the form. */
function NewForm({
  d,
  taken,
  files,
  onMade,
}: {
  d: StudioDraft;
  taken: string[];
  files: string[];
  onMade: (name: string) => void;
}) {
  const { source, lang, reloadModel } = useApp();
  const model = useSpecModel();
  const client = useQueryClient();
  const roles = useSpecRoles();
  const objects = model.objects.filter((o) => files.includes(`objects/${o.name}.yaml`));
  const [title, setTitle] = useState('');
  const [object, setObject] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Lists this form would open to everybody, until the maker agrees. */
  const [opens, setOpens] = useState('');
  const [agreed, setAgreed] = useState(false);
  const objectName = useObjectNames();
  const def = objects.find((o) => o.name === object);
  const role = formRole(roles, model.objects);
  const name = nameFrom(title);

  const create = async () => {
    if (!def) return;
    if (taken.includes(name)) return setError(t('studio.form.taken', lang, { name }));
    const steps = newFormSteps(
      { name, title, role, def, objects: model.objects, agreed },
      d.text ?? '',
      lang,
    );
    if ('opens' in steps)
      return setOpens(
        steps.opens
          .map((x) => {
            const f = model.objects
              .find((o) => o.name === x.object)
              ?.fields.find((y) => y.name === x.show);
            return `${objectName(x.object)} (${f ? label(f.label, lang) : x.show})`;
          })
          .join(', '),
      );
    if ('naming' in steps) return setError(t('studio.form.naming', lang, steps));
    if ('needs' in steps)
      return setError(
        t('studio.form.needs', lang, {
          object,
          fields: steps.needs
            .map((n) => `${n.name} (${t(`studio.form.why.${n.why}`, lang)})`)
            .join(', '),
        }),
      );
    setBusy(true);
    setError('');
    try {
      for (const { path, ops } of steps) {
        // Tried first: a step the check refuses is not written.
        const { tag } = await source.studioFile!(path);
        const tried = await source.studioPatch!(path, ops, { dryRun: true, base: tag });
        if (!tried.ok) {
          const x = tried.diagnostics[0];
          setError(
            x ? `${x.file}:${x.line} ${x.code} ${x.message}` : t('studio.savedErrors', lang),
          );
          return;
        }
        await source.studioPatch!(path, ops, { dryRun: false, base: tag });
      }
      onMade(name);
      await reloadModel();
    } catch (e) {
      setError(e instanceof SourceError ? (e.issues[0]?.message ?? e.message) : String(e));
    } finally {
      await client.invalidateQueries({ queryKey: ['studio'] });
      setBusy(false);
    }
  };

  const known = model.objects.some((o) => o.permissions[role]);
  const dirty = d.ops.length > 0;
  return (
    <form
      aria-label={t('studio.form.new', lang)}
      className={cn(CARD, 'flex flex-col items-start gap-3 text-sm')}
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label className={STACK}>
        {t('studio.form.title', lang)}
        <Input value={title} onChange={(e) => setTitle(e.target.value)} className="w-64" />
      </label>
      <label className={STACK}>
        {t('studio.form.object', lang)}
        <NativeSelect
          value={object}
          onChange={(e) => {
            setObject(e.target.value);
            setError('');
            setOpens('');
            setAgreed(false);
          }}
          className="w-auto min-w-64"
        >
          <option value="" />
          {objects.map((o) => (
            <option key={o.name} value={o.name}>
              {label(o.label, lang)}
            </option>
          ))}
        </NativeSelect>
      </label>
      <p className="text-muted">
        {dirty
          ? t('studio.form.saveFirst', lang)
          : t(known ? 'studio.form.roleKnown' : 'studio.form.role', lang, { role })}
      </p>
      {opens ? (
        <div role="group" className="flex flex-col gap-2">
          <p role="alert">{t('studio.form.opens', lang, { list: opens })}</p>
          <label className="flex items-center gap-2">
            <Checkbox checked={agreed} onCheckedChange={(on) => setAgreed(on === true)} />
            {t('studio.form.agree', lang)}
          </label>
        </div>
      ) : null}
      <Button
        type="submit"
        variant="primary"
        loading={busy}
        disabled={!name || !def || dirty || (opens !== '' && !agreed)}
      >
        {t('studio.form.create', lang)}
      </Button>
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
