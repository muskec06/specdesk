// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Agent proposals (faz-15/05b): people approve or reject what agents propose, on the
 * proposals page (keyboard: J/K, A, R, X selects) and on a record's activity. Several
 * selected proposals are decided one request each (faz-16/04a): each is still checked.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { Badge, ErrorState, Spinner } from '../components/feedback.js';
import { Checkbox, Textarea } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n.js';
import { loadProposals, type ProposalModel } from '../model/proposals.js';
import { SourceError } from '../model/source.js';
import { useApp } from './context.js';

const errorLines = (e: unknown): string[] =>
  e instanceof SourceError
    ? e.issues.flatMap((i) => [`${i.target} ${i.code} ${i.message}`, ...(i.hint ? [i.hint] : [])])
    : [e instanceof Error ? e.message : String(e)];

/** Approve and reject, refreshing what a decision changes. */
export function useDecide() {
  const { source } = useApp();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[]>();
  const run = async (f: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(undefined);
    try {
      await f();
      return true;
    } catch (e) {
      setError(errorLines(e));
      return false;
    } finally {
      setBusy(false);
      for (const key of ['proposals', 'activity', 'form', 'list', 'comments', 'board', 'work'])
        void client.invalidateQueries({ queryKey: [key] });
    }
  };
  /** Decides each id in turn; failures are listed as `title: issue`, the rest go on. */
  const many = async (
    items: { id: string; title: string }[],
    f: (id: string) => Promise<unknown>,
  ): Promise<{ done: number; failed: string[] }> => {
    setBusy(true);
    setError(undefined);
    const failed: string[] = [];
    let done = 0;
    for (const p of items) {
      try {
        await f(p.id);
        done++;
      } catch (e) {
        failed.push(`${p.title}: ${errorLines(e).join(' ')}`);
      }
    }
    setBusy(false);
    for (const key of ['proposals', 'activity', 'form', 'list', 'comments', 'board', 'work'])
      void client.invalidateQueries({ queryKey: [key] });
    return { done, failed };
  };
  return {
    busy,
    error,
    clear: () => setError(undefined),
    approveMany: (items: { id: string; title: string }[]) =>
      many(items, (id) => source.approveProposal!(id)),
    rejectMany: (items: { id: string; title: string }[], note: string) =>
      many(items, (id) => source.rejectProposal!(id, note.trim() || undefined)),
    approve: (id: string) => run(() => source.approveProposal!(id)),
    reject: (id: string, note: string) =>
      run(() => source.rejectProposal!(id, note.trim() || undefined)),
  };
}

/** The note dialog of a rejection. */
function RejectDialog({
  open,
  busy,
  onCancel,
  onReject,
}: {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onReject: (note: string) => void;
}) {
  const { lang } = useApp();
  const [note, setNote] = useState('');
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setNote('');
          onCancel();
        }
      }}
      title={t('proposals.reject', lang)}
      footer={
        <>
          <Button onClick={onCancel}>{t('assign.cancel', lang)}</Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={() => {
              onReject(note);
              setNote('');
            }}
          >
            {t('proposals.reject', lang)}
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-1 text-sm">
        {t('proposals.noteLabel', lang)}
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
      </label>
    </Dialog>
  );
}

/** Approve / Reject buttons for one open proposal (the record's activity). */
export function ProposalActions({ id }: { id: string }) {
  const { source, lang } = useApp();
  const d = useDecide();
  const [rejecting, setRejecting] = useState(false);
  if (!source.approveProposal) return null;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2">
        <Button size="sm" loading={d.busy} onClick={() => void d.approve(id)}>
          {t('proposals.approve', lang)}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>
          {t('proposals.reject', lang)}
        </Button>
      </div>
      {d.error ? <ErrorState lang={lang} lines={d.error} /> : null}
      <RejectDialog
        open={rejecting}
        busy={d.busy}
        onCancel={() => setRejecting(false)}
        onReject={(note) =>
          void d.reject(id, note).then((ok) => {
            if (ok) setRejecting(false);
          })
        }
      />
    </div>
  );
}

export function ProposalCard({
  p,
  active = false,
  onFocus,
  cardRef,
  select,
  children,
}: {
  p: ProposalModel;
  /** The card the keys act on (the proposals page). */
  active?: boolean;
  onFocus?: () => void;
  cardRef?: (el: HTMLLIElement | null) => void;
  /** The selection checkbox of an open proposal. */
  select?: ReactNode;
  children?: ReactNode;
}) {
  const { source, lang } = useApp();
  return (
    <li
      ref={cardRef}
      {...(onFocus ? { tabIndex: active ? 0 : -1 } : {})}
      onFocus={onFocus}
      aria-label={p.title}
      aria-current={active ? 'true' : undefined}
      className={`flex flex-col gap-1 rounded-sd border p-pad text-sm outline-none ${
        active ? 'border-accent' : 'border-border'
      }`}
    >
      <p className="flex items-start gap-2">
        {select}
        <span>
          {p.href ? <Link to={p.href}>{p.title}</Link> : <span>{p.title}</span>}
          {' · '}
          <span className="font-medium">{p.who}</span> {p.what}
          <span className="text-xs text-muted"> · {p.at}</span>
        </span>
      </p>
      {p.lines.length ? (
        <ul className="ml-4 list-disc text-xs">
          {p.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {p.body !== undefined ? (
        <blockquote className="ml-1 whitespace-pre-wrap border-l-2 border-border pl-2 text-xs">
          {p.body}
        </blockquote>
      ) : null}
      {p.file && source.pdfUrl ? (
        <a
          className="sd-tap self-start text-xs text-accent hover:underline"
          href={source.pdfUrl(p.object, p.file.id, { ...p.file, paper: 'A4' })}
          target="_blank"
          rel="noreferrer"
        >
          {t('send.look', lang)} (PDF)
        </a>
      ) : null}
      <p className="text-xs text-muted">{p.reason}</p>
      {p.decided ? (
        <p className="text-xs">
          <Badge tone={p.status === 'approved' ? 'success' : 'neutral'}>{p.decided}</Badge>
          {p.note ? <span className="ml-2 text-muted">{p.note}</span> : null}
        </p>
      ) : null}
      {children}
    </li>
  );
}

/** `/_proposals`: open proposals to decide, or the decided ones. */
export function ProposalsPage() {
  const { source, model, lang } = useApp();
  const [decided, setDecided] = useState(false);
  const [index, setIndex] = useState(0);
  const [rejecting, setRejecting] = useState<string>();
  const [done, setDone] = useState<string>();
  const [failed, setFailed] = useState<string[]>([]);
  /** Selected open proposals; `'*'` in rejecting means all of them. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const cards = useRef<(HTMLLIElement | null)[]>([]);
  const d = useDecide();
  const q = useQuery({
    queryKey: ['proposals', 'page', decided, lang],
    queryFn: () => loadProposals(source, model, { lang }, decided),
  });
  const items = q.data?.items ?? [];
  const at = Math.min(index, Math.max(0, items.length - 1));
  const current = items[at];
  const picked = items.filter((p) => selected.has(p.id) && !p.alone);
  const toggle = (id: string, on = !selected.has(id)) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const report = (r: { done: number; failed: string[] }) => {
    setSelected(new Set());
    setFailed(r.failed);
    setDone(t('proposals.bulkDone', lang, { done: r.done, failed: r.failed.length }));
  };

  const move = (to: number) => {
    const i = Math.max(0, Math.min(items.length - 1, to));
    setIndex(i);
    cards.current[i]?.focus();
  };
  const approve = async (id: string) => {
    if (await d.approve(id)) {
      setFailed([]);
      setDone(t('proposals.approved', lang));
    }
  };
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const tag = (e.target as HTMLElement).tagName;
    if (rejecting || e.altKey || e.ctrlKey || e.metaKey || tag === 'TEXTAREA' || tag === 'INPUT')
      return;
    const key = e.key.toLowerCase();
    if (key === 'j' || e.key === 'ArrowDown') move(at + 1);
    else if (key === 'k' || e.key === 'ArrowUp') move(at - 1);
    else if (key === 'a' && current && !decided) void approve(current.id);
    else if (key === 'r' && current && !decided) setRejecting(current.id);
    else if (key === 'x' && current && !decided && !current.alone) toggle(current.id);
    else return;
    e.preventDefault();
  };

  const tab = (value: boolean, text: string) => (
    <Button
      size="sm"
      variant={decided === value ? 'secondary' : 'ghost'}
      aria-pressed={decided === value}
      onClick={() => {
        setDecided(value);
        setIndex(0);
        setDone(undefined);
        setFailed([]);
        setSelected(new Set());
        d.clear();
      }}
    >
      {text}
    </Button>
  );

  return (
    <section className="flex flex-col gap-4" onKeyDown={onKey}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{t('proposals.title', lang)}</h1>
        <div className="flex gap-1">
          {tab(false, t('proposals.open', lang))}
          {tab(true, t('proposals.decided', lang))}
        </div>
      </div>
      {!decided && items.length ? (
        <p className="text-xs text-muted">{t('proposals.keys', lang)}</p>
      ) : null}
      {picked.length && source.approveProposal ? (
        <div
          role="toolbar"
          aria-label={t('proposals.bulk', lang)}
          className="flex flex-wrap items-center gap-2 rounded-sd border border-border bg-surface-2 px-pad py-1.5 text-sm"
        >
          <span>{t('list.selected', lang, { n: picked.length })}</span>
          <Button
            size="sm"
            variant="primary"
            loading={d.busy}
            onClick={() => void d.approveMany(picked).then(report)}
          >
            {t('proposals.approveMany', lang, { n: picked.length })}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting('*')}>
            {t('proposals.rejectMany', lang, { n: picked.length })}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            {t('proposals.clearSelection', lang)}
          </Button>
        </div>
      ) : null}
      {done ? (
        <div role="status" className="text-sm">
          <p>{done}</p>
          {failed.length ? (
            <ul className="text-xs text-danger">
              {failed.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {d.error && !rejecting ? <ErrorState lang={lang} lines={d.error} /> : null}
      {q.isPending ? <Spinner label={t('state.loading', lang)} /> : null}
      {q.isError ? <ErrorState lang={lang} lines={errorLines(q.error)} /> : null}
      {q.isSuccess && !items.length ? <p className="text-sm text-muted">{q.data.empty}</p> : null}
      <ol className="flex flex-col gap-3" aria-label={t('proposals.title', lang)}>
        {items.map((p, i) => (
          <ProposalCard
            key={p.id}
            p={p}
            active={i === at}
            onFocus={() => setIndex(i)}
            cardRef={(el) => {
              cards.current[i] = el;
            }}
            select={
              p.status === 'open' && !p.alone && source.approveProposal ? (
                <Checkbox
                  aria-label={t('proposals.select', lang, { name: p.title })}
                  checked={selected.has(p.id)}
                  onCheckedChange={(v) => toggle(p.id, v)}
                />
              ) : undefined
            }
          >
            {p.status === 'open' && source.approveProposal ? (
              <div className="flex gap-2">
                <Button size="sm" loading={d.busy && i === at} onClick={() => void approve(p.id)}>
                  {t('proposals.approve', lang)}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRejecting(p.id)}>
                  {t('proposals.reject', lang)}
                </Button>
              </div>
            ) : null}
          </ProposalCard>
        ))}
      </ol>
      <RejectDialog
        open={rejecting !== undefined}
        busy={d.busy}
        onCancel={() => setRejecting(undefined)}
        onReject={(note) =>
          rejecting === '*'
            ? void d.rejectMany(picked, note).then((r) => {
                setRejecting(undefined);
                report(r);
              })
            : void d.reject(rejecting!, note).then((ok) => {
                if (ok) {
                  setRejecting(undefined);
                  setDone(t('proposals.rejected', lang));
                } else setRejecting(undefined);
              })
        }
      />
    </section>
  );
}
