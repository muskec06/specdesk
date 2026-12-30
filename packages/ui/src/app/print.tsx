// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Print page (D-112): one record as a clean document, outside the app shell. The toolbar
 * (format, paper, language, print) is hidden on paper; the page is always light.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { LANG_NAMES, label, type Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import { loadPrintView, printViews, type PrintItem, type PrintViewModel } from '../model/print.js';
import type { PaperSize } from '@specdesk/spec/browser';
import { cn } from '../cn.js';
import { labelPaper, type Paper } from '../model/label.js';
import { CodePicture } from './code-picture.js';
import { LabelPage } from './label.js';
import { LabelOutput, useLabelOutput } from './print-output.js';
import { useApp } from './context.js';
import { sayProblems } from '../model/say-error.js';

/** Print rules: paper size and margins, repeated table headers, rows kept whole. */
export function printCss(paper: Paper | PaperSize): string {
  return [
    typeof paper === 'string'
      ? `@page { size: ${paper}; margin: 15mm; }`
      : `@page { size: ${paper.width}mm ${paper.height}mm; margin: 0; }`,
    '@media print {',
    '  .no-print { display: none !important; }',
    '  .print-sheet { box-shadow: none !important; border: 0 !important; padding: 0 !important; max-width: none !important; }',
    '  body { background: #fff !important; }',
    '}',
    '.print-label { outline: 1px dashed #bbb; }',
    '@media print { .print-label { outline: 0; } }',
    // A fixed box is drawn again on each page of the paper. It is one of its own: one that is
    // on the screen as well, Chromium draws on the first page only.
    '.print-draft { display: none; position: fixed; inset: 0; margin: auto; width: 100%; height: 100%; }',
    '@media print { .print-draft { display: block; } }',
    '.print-sheet thead { display: table-header-group; }',
    '.print-sheet tr, .print-sheet .print-keep { break-inside: avoid; }',
  ].join('\n');
}

const SELECT =
  'rounded-sd-sm border border-border bg-surface px-2 py-1 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

export function PrintPage() {
  const { model, source, me, lang: appLang, langs } = useApp();
  const { object = '', id = '', view } = useParams();
  const navigate = useNavigate();
  const [lang, setLang] = useState<Lang>(appLang);
  const [paper, setPaper] = useState<Paper>(model.app.paper ?? 'A4');
  const [first, setFirst] = useState(1);
  const [dpi, setDpi] = useLabelOutput();
  const def = model.objects.find((o) => o.name === object);

  // Paper is white: the print page ignores the dark theme while it is open.
  useEffect(() => {
    const el = document.documentElement;
    const before = el.dataset['theme'];
    el.dataset['theme'] = 'light';
    return () => {
      if (before === undefined) delete el.dataset['theme'];
      else el.dataset['theme'] = before;
    };
  }, []);

  const q = useQuery({
    queryKey: ['print', object, id, view ?? '', lang, me.roles.join(',')],
    queryFn: async () =>
      (await loadPrintView(source, model, object, id, view, {
        lang,
        roles: me.roles,
        userId: me.user.id,
      })) ?? null,
    enabled: !!def,
  });
  useEffect(() => {
    if (q.data) document.title = `${q.data.title} ${q.data.recordName}`;
  }, [q.data]);

  if (!def) return <Navigate to="/" replace />;
  const formats = printViews(model, object);
  const back = `/${object}/${encodeURIComponent(id)}`;

  const labels = q.data?.label;
  const page = labels && labelPaper(labels, paper);
  const zpl = labels && 'paper' in labels && dpi;
  let body;
  if (q.isError)
    body = (
      <ErrorState
        lang={lang}
        lines={sayProblems(q.error, lang, model.objects)}
        onRetry={() => void q.refetch()}
      />
    );
  else if (q.isPending) body = <Spinner label={t('state.loading', lang)} />;
  else if (!q.data) body = <ErrorState lang={lang} lines={[t('form.notFound', lang)]} />;
  else if (labels) body = <LabelPage vm={q.data} paper={paper} first={first} />;
  else body = <PrintSheet vm={q.data} />;

  return (
    <main className="min-h-screen bg-surface-2 py-6 text-text print:bg-white print:py-0">
      <style>{printCss(page?.page ?? paper)}</style>
      <div
        role="toolbar"
        aria-label={t('action.print', lang)}
        className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center gap-3 px-2"
      >
        <Link to={back} className="text-sm text-muted hover:underline">
          ← {t('print.back', lang)}
        </Link>
        {formats.length > 1 ? (
          <label className="flex items-center gap-1 text-sm">
            {t('print.format', lang)}
            <select
              className={SELECT}
              value={view ?? formats[0]!.name}
              onChange={(e) => void navigate(`${back}/print/${encodeURIComponent(e.target.value)}`)}
            >
              {formats.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.label ? label(f.label, lang) : f.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {labels && 'paper' in labels ? null : (
          <label className="flex items-center gap-1 text-sm">
            {t('print.paper', lang)}
            <select
              className={SELECT}
              value={paper}
              onChange={(e) => setPaper(e.target.value as Paper)}
            >
              <option value="A4">A4</option>
              <option value="Letter">Letter</option>
            </select>
          </label>
        )}
        {page && page.places.length > 1 ? (
          <label className="flex items-center gap-1 text-sm">
            {t('label.first', lang)}
            <select
              className={SELECT}
              value={first}
              onChange={(e) => setFirst(Number(e.target.value))}
            >
              {page.places.map((_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex items-center gap-1 text-sm">
          {t('print.language', lang)}
          <select className={SELECT} value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            {langs.map((l) => (
              <option key={l} value={l}>
                {LANG_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
        {labels && 'paper' in labels && source.pdfUrl ? (
          <LabelOutput
            lang={lang}
            dpi={dpi}
            onChange={setDpi}
            className="flex items-center gap-1 text-sm"
          />
        ) : null}
        {q.data && source.pdfUrl ? (
          <Button asChild size="sm" variant="secondary" className="ml-auto">
            <a
              href={source.pdfUrl(object, id, {
                ...(q.data.view ? { view: q.data.view } : {}),
                lang,
                paper,
                ...(first > 1 && page?.places[first - 1] ? { first } : {}),
                ...(zpl ? { zpl } : {}),
              })}
              download={`${q.data.recordName}.${zpl ? 'zpl' : 'pdf'}`}
            >
              {t(zpl ? 'print.zpl' : 'print.pdf', lang)}
            </a>
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="primary"
          className={q.data && source.pdfUrl ? undefined : 'ml-auto'}
          disabled={!q.data}
          onClick={() => window.print()}
        >
          {t('action.print', lang)}
        </Button>
      </div>
      <article
        lang={lang}
        className={cn(
          'print-sheet relative mx-auto rounded-sd border border-border bg-white text-black shadow-sm',
          !labels && 'max-w-[210mm] p-[15mm] text-sm',
        )}
        // As wide as the paper, the border around it.
        style={labels && { width: 'max-content', boxSizing: 'content-box' }}
      >
        {body}
      </article>
    </main>
  );
}

function Pairs({ items }: { items: PrintItem[] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
      {items.map((i) => (
        <div key={i.field} className="print-keep contents">
          <dt className="text-neutral-600">{i.label}</dt>
          <dd>
            {i.text || '—'}
            {i.drawn ? <CodePicture code={i.drawn} /> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Across the page, over whatever is on it. A picture, and not elements of the page: as such
 * Chromium leaves out the turn when it draws them again on each sheet.
 */
function DraftMark({ word, className }: { word: string; className: string }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297"><text x="105" y="148" font-family="sans-serif" font-size="${300 / word.length}" font-weight="700" text-anchor="middle" dominant-baseline="middle" transform="rotate(-54.7 105 148)" fill="#000" fill-opacity="0.1">${word}</text></svg>`;
  return (
    <img alt={word} src={`data:image/svg+xml,${encodeURIComponent(svg)}`} className={className} />
  );
}

/** The document itself: company, title, header fields, sections, child tables, totals. */
export function PrintSheet({ vm }: { vm: PrintViewModel }) {
  const { source } = useApp();
  const logo = vm.company?.ownLogo
    ? source.organisationLogoUrl?.(vm.company.ownLogo)
    : vm.company?.logo
      ? source.assetUrl?.(vm.company.logo)
      : undefined;
  return (
    <div className="flex flex-col gap-5" data-print={vm.view ?? 'default'}>
      {vm.draft
        ? [
            'no-print pointer-events-none absolute inset-x-0 top-0 z-10 max-h-full w-full',
            'print-draft',
          ].map((c) => <DraftMark key={c} className={c} word={t('print.draft', vm.lang)} />)
        : null}
      {vm.company ? (
        <header className="flex items-start justify-between gap-4 border-b border-neutral-300 pb-3">
          <div>
            <p className="text-base font-semibold">{vm.company.name}</p>
            {vm.company.address ? (
              <p className="whitespace-pre-line text-neutral-600">{vm.company.address}</p>
            ) : null}
          </div>
          {logo ? (
            <img
              src={logo}
              alt={vm.company.name}
              className="h-10 w-auto max-w-[60mm] object-contain"
            />
          ) : null}
        </header>
      ) : null}
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-semibold">
            {vm.title} {vm.recordName}
          </h1>
          {vm.subtitle ? <p className="text-neutral-600">{vm.subtitle}</p> : null}
        </div>
        {vm.drawn ? <CodePicture code={vm.drawn} caption="under" /> : null}
      </div>
      {vm.header.length ? (
        <div className="flex flex-wrap gap-x-8 gap-y-1">
          {vm.header.map((i) => (
            <div key={i.field}>
              <span className="text-neutral-600">{i.label}: </span>
              {i.text || '—'}
              {i.drawn ? <CodePicture code={i.drawn} /> : null}
            </div>
          ))}
        </div>
      ) : null}
      {vm.sections.map((s, n) => (
        <section key={n} className="print-keep flex flex-col gap-1">
          {s.label ? <h2 className="font-semibold">{s.label}</h2> : null}
          <Pairs items={s.items} />
        </section>
      ))}
      {vm.tables.map((tb) => (
        <section key={tb.field} className="flex flex-col gap-1">
          <h2 className="font-semibold">{tb.label}</h2>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-neutral-400">
                {tb.columns.map((c) => (
                  <th
                    key={c.field}
                    scope="col"
                    className={`px-1 py-1 font-semibold ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tb.rows.map((r, ri) => (
                <tr key={ri} className="border-b border-neutral-200">
                  {r.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`px-1 py-1 align-top ${tb.columns[ci]!.align === 'right' ? 'text-right tabular-nums' : ''}`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {vm.totals.length ? (
        <dl className="print-keep ml-auto grid grid-cols-[max-content_max-content] gap-x-6 gap-y-1">
          {vm.totals.map((i) => (
            <div key={i.field} className="contents">
              <dt className="text-neutral-600">{i.label}</dt>
              <dd className="text-right font-semibold tabular-nums">{i.text || '—'}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {vm.footer ? (
        <footer className="border-t border-neutral-300 pt-3 text-neutral-600">{vm.footer}</footer>
      ) : null}
      {vm.company?.foot?.length ? (
        <p className="text-center text-xs text-neutral-600">{vm.company.foot.join('  ·  ')}</p>
      ) : null}
    </div>
  );
}
