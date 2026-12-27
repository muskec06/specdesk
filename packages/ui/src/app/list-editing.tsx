// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field, ObjectDef } from '@specdesk/spec/browser';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../cn.js';
import { label, t } from '../i18n.js';
import { OwnVersions, putRow, rowOf, sameValue } from '../model/cells.js';
import { formatValue } from '../model/format.js';
import { sayProblems } from '../model/say-error.js';
import { SourceError, type DocLike } from '../model/source.js';
import type { ListViewModel } from '../model/views.js';
import { useApp } from './context.js';
import { useUndo } from './undo.js';
import { Widget, toApi } from './widgets.js';
import { useZone } from './zone.js';

/** A cell that no longer says only what the record says. */
interface Draft {
  id: string;
  field: string;
  /** The name of its record, for messages. */
  name: string;
  /** What the person saw when they began; another value there now is somebody else's. */
  base: unknown;
  value: unknown;
  /** The title of a picked record. */
  title: string;
  version: number;
  state: 'open' | 'saving' | 'failed';
  /** What was wrong with it, and the value that was. */
  lines?: string[];
  refused?: unknown;
}

const keyOf = (id: string, field: string) => `${id}/${field}`;
/** Somebody else can only have written in between so often before the person is asked. */
const TRIES = 3;

/**
 * Editing in the cells of a list (faz-31/03): the cells stand in `list.tsx` with `data-cell`,
 * this draws an input into the one that is open. Each cell is saved for itself with the version
 * the person saw; the next one opens without waiting for the answer.
 */
export function ListEditing({
  def,
  vm,
  table,
  queryKey,
  onHold,
}: {
  def: ObjectDef;
  vm: ListViewModel;
  table: RefObject<HTMLTableElement | null>;
  queryKey: QueryKey;
  /** While somebody is in the cells the rows neither move nor go. */
  onHold: (hold: boolean) => void;
}) {
  const { source, model, me, lang } = useApp();
  const client = useQueryClient();
  const undo = useUndo();
  const zone = useZone();
  const object = def.name;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [said, setSaid] = useState('');
  const drafts = useRef(new Map<string, Draft>());
  const versions = useRef(new OwnVersions());
  const queues = useRef(new Map<string, Promise<void>>());
  const saved = useRef(false);
  const mounted = useRef(true);
  const closing = useRef(false);

  const fieldOf = (name: string): Field => def.fields.find((f) => f.name === name)!;
  const cellAt = (id: string, field: string) =>
    table.current?.querySelector<HTMLElement>(`[data-cell="${keyOf(id, field)}"]`) ?? undefined;
  /** The cells one can write into, row by row. */
  const cells = () => [...(table.current?.querySelectorAll<HTMLElement>('[data-cell]') ?? [])];

  const changed = () => {
    if (!mounted.current) return;
    const inside = !!document.activeElement?.closest('[data-cell]');
    const hold =
      drafts.current.size > 0 || (inside && !!table.current?.contains(document.activeElement));
    if (!hold && saved.current) {
      saved.current = false;
      void client.invalidateQueries({ queryKey: ['list', object] });
    }
    onHold(hold);
    redraw();
  };

  const put = async (doc: DocLike) => {
    const row = await rowOf(source, model, vm, doc, {
      lang,
      roles: me.roles,
      userId: me.user.id,
    });
    client.setQueryData<ListViewModel>(queryKey, (old) => old && putRow(model, old, row));
  };

  const send = async (d: Draft) => {
    const f = fieldOf(d.field);
    const value = toApi(f.type, d.value);
    const done = (doc: DocLike) => {
      saved.current = true;
      // A link picked anew, back in its cell with the name the server gives it.
      return put(doc)
        .catch(() => undefined)
        .then(() => {
          for (const k of ['form', 'history'])
            void client.invalidateQueries({ queryKey: [k, object, d.id] });
          if (!mounted.current) void client.invalidateQueries({ queryKey: ['list', object] });
          drafts.current.delete(keyOf(d.id, d.field));
          setSaid(t('cell.saved', lang, { name: d.name, field: label(f.label, lang) }));
          changed();
        });
    };
    const failed = (lines: string[]) => {
      d.state = 'failed';
      d.lines = lines;
      d.refused = d.value;
      if (!mounted.current)
        undo.problem(
          object,
          t('cell.lost', lang, { name: d.name, field: label(f.label, lang) }),
          lines,
        );
      changed();
    };
    for (let n = 1; ; n++) {
      const version = versions.current.base(d.id, d.version);
      try {
        const doc = await source.update(object, d.id, { [f.name]: value, version });
        versions.current.made(d.id, version, doc.version);
        return await done(doc);
      } catch (e) {
        const clash = e instanceof SourceError && e.issues.some((i) => i.code === 'DA004');
        const now = clash ? await source.get(object, d.id).catch(() => undefined) : undefined;
        if (!now) return failed(sayProblems(e, lang, model.objects));
        // The answer to an earlier try was lost, or both typed the same.
        if (sameValue(f.type, now[f.name], value)) return done(now);
        const other = !sameValue(f.type, now[f.name], d.base);
        d.version = now.version;
        d.base = now[f.name];
        await put(now).catch(() => undefined);
        // They changed another field: this cell is still as the person saw it.
        if (!other && n < TRIES) continue;
        return failed([t('cell.changed', lang)]);
      }
    }
  };

  /** Saves a cell, or takes it back when nothing was changed. */
  const commit = (d: Draft) => {
    const f = fieldOf(d.field);
    if (sameValue(f.type, toApi(f.type, d.value), d.base))
      drafts.current.delete(keyOf(d.id, d.field));
    else {
      d.state = 'saving';
      delete d.lines;
      // One after the other within a record: each needs the version the one before made.
      const before = queues.current.get(d.id) ?? Promise.resolve();
      queues.current.set(
        d.id,
        before.then(() => send(d)),
      );
    }
    changed();
  };

  /** The person looks elsewhere: what was refused is not sent again only because of that. */
  const leave = (d: Draft) => {
    if (d.state !== 'open') return;
    if (!d.lines || d.refused !== d.value) return commit(d);
    d.state = 'failed';
    changed();
  };

  const open = (td: HTMLElement) => {
    const [id, field] = td.dataset['cell']!.split('/') as [string, string];
    const row = vm.rows.find((r) => r.id === id);
    if (!row) return;
    for (const d of drafts.current.values()) leave(d);
    // The choices of a link may hang out of the list, unless it is scrolled sideways.
    const frame = table.current?.parentElement;
    if (frame && fieldOf(field).type === 'link' && frame.scrollWidth <= frame.clientWidth)
      frame.style.overflow = 'visible';
    const kept = drafts.current.get(keyOf(id, field));
    if (kept?.state === 'saving') return td.focus();
    const cell = row.cells[vm.columns.findIndex((c) => c.field === field)]!;
    if (kept) kept.state = 'open';
    else
      drafts.current.set(keyOf(id, field), {
        id,
        field,
        name: row.cells[0]!.text || id,
        base: cell.value,
        value: cell.value,
        title: cell.text,
        version: row.version,
        state: 'open',
      });
    changed();
  };

  const takeBack = (d: Draft) => {
    drafts.current.delete(keyOf(d.id, d.field));
    d.state = 'failed'; // leaving its input is not saving it
    cellAt(d.id, d.field)?.focus();
    changed();
  };

  /** The cell above or below, in the next row that may be written. */
  const beside = (td: HTMLElement, step: 1 | -1): HTMLElement | undefined => {
    const [id, field] = td.dataset['cell']!.split('/') as [string, string];
    const ids = vm.rows.map((r) => r.id);
    for (let i = ids.indexOf(id) + step; i >= 0 && i < ids.length; i += step) {
      const next = cellAt(ids[i]!, field);
      if (next) return next;
    }
    return undefined;
  };

  const onCellKey = (e: globalThis.KeyboardEvent, td: HTMLElement): boolean => {
    const all = cells();
    const row = td.closest('tr')!;
    const near = (step: number) => {
      const next = all[all.indexOf(td) + step];
      return next && row.contains(next) ? next : undefined;
    };
    if (e.key === 'Enter' || e.key === 'F2') open(td);
    else if (e.key === 'ArrowRight') near(1)?.focus();
    else if (e.key === 'ArrowLeft') (near(-1) ?? row).focus();
    else if (e.key === 'ArrowDown') beside(td, 1)?.focus();
    else if (e.key === 'ArrowUp') beside(td, -1)?.focus();
    else if (e.key === 'Escape') {
      const d = drafts.current.get(td.dataset['cell']!);
      if (d?.state === 'failed') takeBack(d);
      else row.focus();
    } else return false;
    return true;
  };

  /** What the listeners of the table call: they are set once, this is drawn often. */
  const on = {
    keydown: (e: globalThis.KeyboardEvent) => {
      const at = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || at.closest('[data-editor]')) return;
      let used = false;
      if (at.matches('[data-cell]')) used = !e.shiftKey && onCellKey(e, at);
      else if (at.matches('tr') && (e.key === 'ArrowRight' || e.key === 'F2')) {
        const first = at.querySelector<HTMLElement>('[data-cell]');
        if (first && e.key === 'F2') open(first);
        else first?.focus();
        used = !!first;
      }
      if (!used) return;
      e.preventDefault();
      e.stopPropagation();
    },
    mousedown: () => {
      closing.current = [...drafts.current.values()].some((d) => d.state === 'open');
    },
    // A click on a cell stays in the list; so does one that only leaves an open cell.
    click: (e: MouseEvent) => {
      const at = e.target as HTMLElement;
      if (at.closest('[data-editor], a, button, [role="checkbox"]')) return;
      const td = at.closest<HTMLElement>('[data-cell]');
      if (!td && !closing.current) return;
      e.stopPropagation();
      td?.focus();
    },
    dblclick: (e: MouseEvent) => {
      const at = e.target as HTMLElement;
      if (at.closest('[data-editor], a, button')) return;
      const td = at.closest<HTMLElement>('[data-cell]');
      if (td) open(td);
    },
    // After the focus has arrived where it goes.
    focus: () => queueMicrotask(changed),
  };
  const latest = useRef(on);
  latest.current = on;
  const release = useRef(onHold);
  release.current = onHold;
  useLayoutEffect(() => {
    mounted.current = true;
    const el = table.current;
    if (!el) return;
    const keydown = (e: globalThis.KeyboardEvent) => latest.current.keydown(e);
    const mousedown = () => latest.current.mousedown();
    const click = (e: MouseEvent) => latest.current.click(e);
    const dblclick = (e: MouseEvent) => latest.current.dblclick(e);
    const focus = () => latest.current.focus();
    el.addEventListener('keydown', keydown);
    el.addEventListener('mousedown', mousedown);
    el.addEventListener('click', click);
    el.addEventListener('dblclick', dblclick);
    el.addEventListener('focusin', focus);
    el.addEventListener('focusout', focus);
    return () => {
      mounted.current = false;
      release.current(false);
      el.removeEventListener('keydown', keydown);
      el.removeEventListener('mousedown', mousedown);
      el.removeEventListener('click', click);
      el.removeEventListener('dblclick', dblclick);
      el.removeEventListener('focusin', focus);
      el.removeEventListener('focusout', focus);
    };
  }, [table]);

  const onEditorKey = (e: KeyboardEvent, d: Draft) => {
    const at = e.target as HTMLElement;
    const button = at.closest('a, button:not([role="checkbox"])');
    if (e.defaultPrevented || (button && e.key === 'Enter')) return;
    const td = cellAt(d.id, d.field);
    if (e.key === 'Escape') {
      e.preventDefault();
      // The value of the record is there again, also after it was refused.
      takeBack(d);
    } else if (e.key === 'Enter' && td && !e.nativeEvent.isComposing) {
      e.preventDefault();
      commit(d);
      (beside(td, 1) ?? td).focus();
    } else if (e.key === 'Tab' && td) {
      e.preventDefault();
      const all = cells();
      commit(d);
      const next = all[all.indexOf(td) + (e.shiftKey ? -1 : 1)];
      if (next) open(next);
      else td.focus();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)
      // The keys of the page (N: a new record) are not meant while a tick box is open.
      e.stopPropagation();
  };

  const parts: ReactNode[] = [];
  for (const [key, d] of drafts.current) {
    const td = cellAt(d.id, d.field);
    if (!td) continue;
    parts.push(
      createPortal(
        <CellDraft
          draft={d}
          def={def}
          lang={lang}
          zone={zone}
          onChange={redraw}
          onKey={(e) => onEditorKey(e, d)}
          onLeave={() => leave(d)}
        />,
        td,
        key,
      ),
    );
  }
  // The text of the record steps aside while a cell has more to say.
  useLayoutEffect(() => {
    if (![...drafts.current.values()].some((d) => d.state === 'open'))
      table.current?.parentElement?.style.removeProperty('overflow');
    for (const td of cells())
      td.toggleAttribute('data-taken', drafts.current.has(td.dataset['cell']!));
  });
  return (
    <>
      {parts}
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  );
}

/** A cell being typed in, on its way, or refused. */
function CellDraft({
  draft: d,
  def,
  lang,
  zone,
  onChange,
  onKey,
  onLeave,
}: {
  draft: Draft;
  def: ObjectDef;
  lang: ReturnType<typeof useApp>['lang'];
  zone: string | undefined;
  onChange: () => void;
  onKey: (e: KeyboardEvent) => void;
  onLeave: () => void;
}) {
  const { source } = useApp();
  const f = def.fields.find((x) => x.name === d.field)!;
  const open = d.state === 'open';
  const box = useRef<HTMLDivElement>(null);
  // A pick that hangs on another field of the record needs the record.
  const needs = open && !!f.filter?.includes('{');
  const [record, setRecord] = useState<DocLike>();
  useEffect(() => {
    if (!needs) return;
    let on = true;
    source.get(def.name, d.id).then(
      (doc) => on && setRecord(doc),
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [needs, source, def.name, d.id]);
  const waits = needs && !record;
  useLayoutEffect(() => {
    if (!open || waits) return;
    const el = box.current?.querySelector<HTMLElement>('input, select, textarea, button');
    el?.focus();
    if (el instanceof HTMLInputElement) el.select();
  }, [open, waits]);

  const id = `cell-${d.id}-${d.field}`;
  const name = label(f.label, lang);
  const problem = d.lines?.length ? (
    <>
      {open ? null : <br />}{' '}
      <span
        id={`${id}-error`}
        role="alert"
        className="mt-1 inline-block max-w-64 text-xs whitespace-normal text-danger"
      >
        {d.lines.join(' ')}
      </span>
    </>
  ) : null;
  if (!open || waits) {
    const text =
      typeof d.value !== 'string' || f.type === 'select' || /^date/.test(f.type)
        ? formatValue(f, d.value, { lang, ...(zone ? { timeZone: zone } : {}) })
        : f.type === 'link'
          ? d.title
          : d.value;
    return (
      <div className={problem ? undefined : 'opacity-60'} aria-busy={d.state === 'saving'}>
        <span className={cn(problem && 'text-danger')}>{text || '—'}</span>
        {problem}
      </div>
    );
  }
  return (
    <div
      ref={box}
      data-editor
      className="min-w-28 text-left font-normal text-text"
      onKeyDown={onKey}
      onBlur={(e: FocusEvent<HTMLDivElement>) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        // The window went to the back, not the person elsewhere in it.
        if (document.activeElement && e.currentTarget.contains(document.activeElement)) return;
        onLeave();
      }}
    >
      <Widget
        id={id}
        field={f}
        label={name}
        ariaLabel={`${name}, ${d.name}`}
        value={d.value}
        text={d.title}
        error={d.lines?.[0]}
        options={f.options?.map((o) => ({ value: o.value, label: label(o.label, lang) }))}
        valueOf={(n) => record?.[n]}
        onTitle={(_key, x) => {
          d.title = x;
        }}
        onChange={(v) => {
          d.value = v;
          if (v === null) d.title = '';
          onChange();
        }}
        lang={lang}
      />
      {problem}
    </div>
  );
}
