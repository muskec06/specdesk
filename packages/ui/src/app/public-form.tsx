// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `/f/<name>`: a form for people without an account (faz-21/04b, D-232). It stands apart from
 * the app: no session is needed or used, and the server says what to ask.
 */
import { ZoneContext } from './zone.js';
import { defaultValue, formatSize, type Field } from '@specdesk/spec/browser';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { NativeSelect } from '../components/fields.js';
import { t } from '../i18n-more.js';
import { appLangs, label, type Lang } from '../i18n.js';
import { choiceText } from '../model/form-choice.js';
import {
  SourceError,
  type ApiIssue,
  type AppSource,
  type AskedField,
  type PublicForm,
} from '../model/source.js';
import { AuthPage, useBrand } from './auth-page.js';
import { loadPrefs } from './context.js';
import { FilePicker, fileProblem } from './file-field.js';
import { labelClass, toApi, Widget } from './widgets.js';
import { ruleText, sayIssue } from '../model/say-error.js';

type Values = Record<string, unknown>;
type Files = Record<string, File[]>;

/** The visitor's language among those the form speaks; its first one otherwise. */
function langOf(form: PublicForm | undefined): Lang {
  const langs = appLangs({ app: form ?? {} });
  const wanted = globalThis.navigator.languages.map((l) => l.slice(0, 2));
  return langs.find((l) => l === wanted.find((w) => langs.includes(w as Lang))) ?? langs[0]!;
}

const first = (form: PublicForm): Values =>
  Object.fromEntries(
    form.fields.flatMap((f) => {
      const v = defaultValue(f, new Date(), form.timezone);
      return v === undefined || v === null ? [] : [[f.name, v]];
    }),
  );

const MESSAGES: Record<string, 'required' | 'format' | 'range'> = {
  DV001: 'required',
  DV002: 'format',
  DV007: 'format',
  DV008: 'format',
  DV012: 'format',
  DV004: 'range',
  DV005: 'range',
  DV021: 'range',
  DV022: 'range',
};

/** A problem in the visitor's words; what a hook says is passed on as it is. */
function message(i: ApiIssue, f: Field, lang: Lang, rules: PublicForm['rules'] = []): string {
  if (i.code === 'DV029') return ruleText(rules, i.message, lang);
  if (i.code === 'DV030') return ruleText([f.pattern_message ?? {}], i.message, lang);
  if (i.code === 'DV013') return t('public.gone', lang);
  if (i.code === 'DV003') return t('public.long', lang, { n: f.max_length ?? '' });
  const known = MESSAGES[i.code];
  return known ? t(`public.${known}`, lang) : sayIssue(i, lang);
}

export function PublicFormPage({ source }: { source: AppSource }) {
  const { name = '' } = useParams();
  const [params] = useSearchParams();
  const tenant = params.get('tenant') ?? undefined;
  const brand = useBrand(source);
  const [form, setForm] = useState<PublicForm>();
  const [missing, setMissing] = useState<'none' | 'error'>();
  const [round, setRound] = useState(0);
  const [sent, setSent] = useState(false);
  const lang = useMemo(() => langOf(form), [form]);

  useEffect(() => {
    let live = true;
    setMissing(undefined);
    source.form!(name, tenant).then(
      (f) => live && setForm(f),
      (e: unknown) =>
        live && setMissing(e instanceof SourceError && e.status === 404 ? 'none' : 'error'),
    );
    return () => {
      live = false;
    };
  }, [source, name, tenant, round]);

  /** The lists again, after somebody else may have taken a place; what was typed stays. */
  const again = () => {
    if (form?.fields.some((f) => f.choices))
      source.form!(name, tenant).then(setForm, () => undefined);
  };

  const title = form ? label(form.label, lang) : '';
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dataset['theme'] = loadPrefs().theme;
    if (title) document.title = title;
  }, [lang, title]);

  const page = { source, lang, brand, wide: true };
  const none = (e: FormEvent) => e.preventDefault();
  if (missing === 'none')
    return (
      <AuthPage {...page} title={t('public.none', lang)} onSubmit={none}>
        <p className="text-muted">{t('public.noneText', lang)}</p>
      </AuthPage>
    );
  if (missing)
    return (
      <AuthPage {...page} title="" onSubmit={none}>
        <ErrorState lang={lang} onRetry={() => setRound(round + 1)} />
      </AuthPage>
    );
  if (!form)
    return (
      <AuthPage {...page} title="" onSubmit={none}>
        <Spinner label={t('state.loading', lang)} />
      </AuthPage>
    );
  if (sent)
    return (
      <AuthPage
        {...page}
        title={t('public.sent', lang)}
        onSubmit={(e) => {
          e.preventDefault();
          again();
          setSent(false);
        }}
      >
        <p role="status" className="whitespace-pre-line">
          {form.thanks ? label(form.thanks, lang) : t('public.thanks', lang)}
        </p>
        <Button type="submit" className="self-start" autoFocus>
          {t('public.again', lang)}
        </Button>
      </AuthPage>
    );
  return (
    <ZoneContext value={form.timezone}>
      <Ask
        key={form.name}
        form={form}
        page={page}
        send={(values, files) => source.sendForm!(name, values, files, tenant)}
        onSent={() => setSent(true)}
        onGone={again}
      />
    </ZoneContext>
  );
}

/** What was picked, as long as it is still on the list. */
const picked = (f: AskedField, value: unknown): string | undefined =>
  f.choices?.find((c) => c.id === value)?.id;

/** A few records stand side by side with all they show; a longer list is a select. */
const cards = (f: AskedField) => f.choices!.length < 8;

function Pick({
  id,
  field,
  value,
  error,
  disabled,
  form,
  onChange,
  lang,
}: {
  id: string;
  field: AskedField;
  value: string | undefined;
  error: boolean;
  disabled: boolean;
  form: PublicForm;
  onChange: (id: string | null) => void;
  lang: Lang;
}) {
  const described = error ? `${id}-error` : undefined;
  const list = field.choices!.map((c) => ({
    id: c.id,
    ...choiceText(field, c.values, {
      lang,
      ...(form.currency ? { currency: form.currency } : {}),
      ...(form.timezone ? { timeZone: form.timezone } : {}),
    }),
  }));
  if (!cards(field))
    return (
      <NativeSelect
        id={id}
        className="w-full"
        value={value ?? ''}
        disabled={disabled}
        aria-required={field.required || undefined}
        aria-invalid={error || undefined}
        aria-describedby={described}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="" />
        {list.map((c) => (
          <option key={c.id} value={c.id}>
            {[c.title, c.more].filter(Boolean).join(' · ')}
          </option>
        ))}
      </NativeSelect>
    );
  return (
    <div
      id={id}
      role="radiogroup"
      tabIndex={-1}
      aria-labelledby={`${id}-label`}
      aria-required={field.required || undefined}
      aria-invalid={error || undefined}
      aria-describedby={described}
      className="flex flex-col gap-2 outline-none"
    >
      {list.map((c) => (
        <label
          key={c.id}
          className={cn(
            'flex min-h-11 cursor-pointer items-center gap-3 rounded-sd border bg-surface px-3 py-2',
            'has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:ring-2 has-focus-visible:ring-accent',
            error ? 'border-danger' : 'border-border',
          )}
        >
          <input
            type="radio"
            name={id}
            className="accent-accent"
            checked={value === c.id}
            disabled={disabled}
            onChange={() => onChange(c.id)}
          />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">{c.title}</span>
            {c.more ? <span className="text-sm text-muted">{c.more}</span> : null}
          </span>
        </label>
      ))}
      {list.length ? null : <p className="text-muted">{t('public.nothing', lang)}</p>}
    </div>
  );
}

function Ask({
  form,
  page,
  send,
  onSent,
  onGone,
}: {
  form: PublicForm;
  page: Omit<Parameters<typeof AuthPage>[0], 'title' | 'onSubmit' | 'children'>;
  send: (values: Values, files: Files) => Promise<void>;
  onSent: () => void;
  /** A pick was refused: the list has changed. */
  onGone: () => void;
}) {
  const { lang } = page;
  const [values, setValues] = useState(() => first(form));
  const [files, setFiles] = useState<Files>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trap = useRef<HTMLInputElement>(null);

  /** Shows the problems and goes to the first of them. */
  const show = (next: Record<string, string>, text?: string) => {
    setErrors(next);
    setFailed(text ?? t('public.check', lang));
    const at = form.fields.find((f) => next[f.name]);
    // After the messages are there, so a screen reader reads them with the field.
    if (at) setTimeout(() => box.current?.querySelector<HTMLElement>(`#f-${at.name}`)?.focus());
  };
  const clear = (name: string) => {
    if (!errors[name]) return;
    const rest = Object.fromEntries(Object.entries(errors).filter(([k]) => k !== name));
    setErrors(rest);
    if (!Object.keys(rest).length) setFailed(undefined);
  };

  const add = (f: Field, list: File[]) => {
    const next = f.multiple ? [...(files[f.name] ?? []), ...list] : list.slice(0, 1);
    if (!list.length) return;
    const all = Object.entries({ ...files, [f.name]: next }).flatMap(([, x]) => x);
    const { bytes = Infinity, files: most = Infinity } = form.limits ?? {};
    const problem =
      list.map((x) => fileProblem(f, x, lang)).find(Boolean) ??
      (next.length > most
        ? t('public.files', lang, { n: most })
        : // The values travel with the files.
          all.reduce((n, x) => n + x.size, 0) > bytes * 0.97
          ? t('public.bytes', lang, { max: formatSize(bytes) })
          : undefined);
    if (problem) return setErrors({ ...errors, [f.name]: problem });
    clear(f.name);
    setFiles({ ...files, [f.name]: next });
  };

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    const out: Values = {};
    const empty: Record<string, string> = {};
    for (const f of form.fields) {
      const v =
        f.type === 'attachment'
          ? files[f.name]?.length
          : toApi(f.type, f.choices ? picked(f, values[f.name]) : values[f.name]);
      if (v && f.type !== 'attachment') out[f.name] = v;
      else if (v === 0 || v === false) out[f.name] = v;
      // Asked here too: a try counts at the server.
      const none = !v && v !== 0 && v !== false;
      if (f.required && (none || (Array.isArray(v) && !v.length)))
        empty[f.name] = t('public.required', lang);
    }
    if (Object.keys(empty).length) return show(empty);
    if (trap.current?.value) out[form.trap] = trap.current.value;
    setBusy(true);
    setFailed(undefined);
    setErrors({});
    try {
      await send(out, files);
      return onSent();
    } catch (x) {
      setBusy(false);
      const status = x instanceof SourceError ? x.status : 0;
      const issues = x instanceof SourceError ? x.issues : [];
      const found = Object.fromEntries(
        issues.flatMap((i) => {
          const f = form.fields.find((y) => y.name === i.target);
          return f ? [[f.name, message(i, f, lang, form.rules)]] : [];
        }),
      );
      if (issues.some((i) => i.code === 'DV013')) onGone();
      if (Object.keys(found).length) return show(found);
      const why = status === 429 ? 'later' : status === 422 ? 'refused' : 'failed';
      show({}, t(`public.${why}`, lang));
    }
  }

  return (
    <AuthPage {...page} title={label(form.label, lang)} onSubmit={(e) => void submit(e)}>
      {form.intro ? (
        <p className="-mt-2 whitespace-pre-line text-muted">{label(form.intro, lang)}</p>
      ) : null}
      <div ref={box} className="flex flex-col gap-4">
        {form.fields.map((f) => {
          const id = `f-${f.name}`;
          const text = label(f.label, lang);
          const error = errors[f.name];
          const own =
            f.type !== 'attachment' && f.type !== 'multiselect' && !(f.choices && cards(f));
          const chosen = files[f.name] ?? [];
          return (
            <div key={f.name} className="flex flex-col gap-1">
              {own ? (
                <label htmlFor={id} className={labelClass(f.required)}>
                  {text}
                </label>
              ) : (
                <span id={`${id}-label`} className={labelClass(f.required)}>
                  {text}
                </span>
              )}
              {f.type === 'attachment' ? (
                <div
                  role="group"
                  aria-labelledby={`${id}-label`}
                  aria-describedby={error ? `${id}-error` : undefined}
                  className="flex flex-col gap-2 text-sm"
                >
                  {chosen.length ? (
                    <ul className="flex flex-col gap-1">
                      {chosen.map((x, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <span className="min-w-0 truncate">{x.name}</span>
                          <span className="shrink-0 text-muted">{formatSize(x.size)}</span>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('file.remove', lang, { name: x.name })}
                            onClick={() => {
                              clear(f.name);
                              setFiles({ ...files, [f.name]: chosen.filter((y) => y !== x) });
                            }}
                          >
                            ×
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <FilePicker
                    id={id}
                    field={f}
                    has={chosen.length > 0}
                    disabled={busy}
                    onFiles={(list) => add(f, list)}
                    lang={lang}
                  />
                </div>
              ) : f.choices ? (
                <Pick
                  id={id}
                  field={f}
                  value={picked(f, values[f.name])}
                  error={Boolean(error)}
                  disabled={busy}
                  form={form}
                  onChange={(v) => {
                    setValues((all) => ({ ...all, [f.name]: v }));
                    clear(f.name);
                  }}
                  lang={lang}
                />
              ) : (
                <Widget
                  id={id}
                  field={f}
                  label={text}
                  value={values[f.name]}
                  text=""
                  error={error}
                  options={f.options?.map((o) => ({ value: o.value, label: label(o.label, lang) }))}
                  onChange={(v) => {
                    setValues((all) => ({ ...all, [f.name]: v }));
                    clear(f.name);
                  }}
                  lang={lang}
                />
              )}
              {error ? (
                <p id={`${id}-error`} className="text-xs text-danger">
                  {error}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      {/* Only programs fill this in: out of sight, out of the tab order, unknown to autofill. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input ref={trap} type="text" name={form.trap} tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <p role="alert" className={cn('text-sm text-danger', !failed && 'hidden')}>
        {failed}
      </p>
      <Button type="submit" variant="primary" loading={busy}>
        {t('public.send', lang)}
      </Button>
    </AuthPage>
  );
}
