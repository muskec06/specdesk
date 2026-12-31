// SPDX-License-Identifier: AGPL-3.0-or-later
import { can, type SpecModel } from '@specdesk/spec/browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Dialog } from '../components/overlays.js';
import { label, t, type Lang } from '../i18n.js';
import { recentRecords } from '../model/recent.js';
import { searchGroups } from '../model/search.js';
import { copyHref } from '../model/form-view.js';
import { navigation } from '../model/views.js';
import { useApp } from './context.js';

export interface Command {
  id: string;
  title: string;
  href: string;
}

/** Commands for the signed-in user: open each readable object, create where allowed. */
export function useCommands(): Command[] {
  const { model, me, lang, source } = useApp();
  const { pathname } = useLocation();
  return useMemo(() => {
    const out: Command[] = [];
    // On a record: a copy of it comes first (faz-21/01).
    const [, object, id] = /^\/([a-z]\w*)\/([^/]+)$/.exec(pathname) ?? [];
    const here = model.objects.find((o) => o.name === object);
    if (here && id && id !== 'new' && can(here, me.roles, 'create'))
      out.push({
        id: `copy:${here.name}`,
        title: t('palette.copy', lang, { object: label(here.label, lang) }),
        href: copyHref(here.name, id),
      });
    for (const n of navigation(model, { lang, roles: me.roles })) {
      out.push({
        id: `go:${n.object}`,
        title: t('palette.goto', lang, { object: n.label }),
        href: n.href,
      });
    }
    if (source.assignments)
      for (const n of navigation(model, { lang, roles: me.roles }))
        out.push({
          id: `mine:${n.object}`,
          title: t('palette.assigned', lang, { object: n.label }),
          href: `${n.href}?_assigned=me`,
        });
    for (const p of model.pages ?? []) {
      out.push({
        id: `page:${p.name}`,
        title: t('palette.goto', lang, { object: label(p.label, lang) }),
        href: `/p/${p.name}`,
      });
    }
    for (const d of model.objects) {
      if (!can(d, me.roles, 'create')) continue;
      const object = label(d.label, lang);
      out.push({
        id: `new:${d.name}`,
        title: t('palette.new', lang, { object }),
        href: `/${d.name}/new`,
      });
    }
    // Its address is what people without an account get.
    for (const f of model.app.forms ?? []) {
      if (
        !can(
          model.objects.find((o) => o.name === f.object)!,
          me.roles,
          'read',
        )
      )
        continue;
      out.push({
        id: `form:${f.name}`,
        title: t('palette.form', lang, { name: label(f.label, lang) }),
        href: `/f/${f.name}?tenant=${me.tenant_id}`,
      });
    }
    return out;
  }, [model, me.roles, me.tenant_id, lang, source, pathname]);
}

/** One row of the palette: a command, a record or "All N" of an object (faz-16/02b). */
interface Entry {
  id: string;
  title: string;
  sub?: string;
  href: string;
}

interface Section {
  /** Heading; the commands have none. */
  label?: string;
  entries: Entry[];
}

/** The search box text once typing pauses. */
function useSettled(text: string, ms = 200): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const h = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(h);
  }, [text, ms]);
  return settled;
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { lang, source, model, me } = useApp();
  const commands = useCommands();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const q = text.trim().toLocaleLowerCase(lang);
  const settled = useSettled(text.trim());
  const asked = (words: string) => ({
    queryKey: ['search', words, lang],
    queryFn: async () => searchGroups(model, await source.search!(words), words, lang),
  });
  const found = useQuery({
    ...asked(settled),
    enabled: open && settled !== '' && source.search !== undefined,
  });
  const client = useQueryClient();
  /** What stands in the box now, also for an answer that comes later. */
  const last = useRef('');

  const sections: Section[] = [];
  if (!q) {
    const recent = open ? recentRecords(me.user.id) : [];
    if (recent.length)
      sections.push({
        label: t('palette.recent', lang),
        entries: recent.map((r) => ({
          id: `recent:${r.object}:${r.id}`,
          title: r.title,
          sub: objectLabel(model, r.object, lang),
          href: `/${r.object}/${r.id}`,
        })),
      });
    sections.push({ entries: commands });
  } else {
    const matching = commands.filter((c) => c.title.toLocaleLowerCase(lang).includes(q));
    if (matching.length) sections.push({ entries: matching });
    if (settled.toLocaleLowerCase(lang) === q)
      for (const g of found.data ?? [])
        sections.push({
          label: `${g.label} (${g.total})`,
          entries: [
            ...g.hits.map((h) => ({
              id: `rec:${g.object}:${h.id}`,
              title: h.title,
              ...(h.sub ? { sub: h.sub } : {}),
              href: h.href,
            })),
            ...(g.more ? [{ id: `more:${g.object}`, title: g.more.text, href: g.more.href }] : []),
          ],
        });
  }
  const shown = sections.flatMap((x) => x.entries);
  const current = Math.min(active, Math.max(0, shown.length - 1));
  const searching = q !== '' && (settled.toLocaleLowerCase(lang) !== q || found.isFetching);

  const run = (c: Entry | undefined): void => {
    if (!c) return;
    onOpenChange(false);
    setText('');
    setActive(0);
    void navigate(c.href);
  };
  /** A scanner types a whole code and Enter at once: its record opens when the answer is there. */
  const scanned = async (code: string) => {
    if (!source.search) return;
    const groups = await client.fetchQuery(asked(code)).catch(() => []);
    const hits = groups.flatMap((g) => g.hits);
    const same = hits.filter(
      (h) =>
        h.title === code || h.sub?.split(' · ').some((x) => x === code || x.endsWith(`: ${code}`)),
    );
    const [one, ...more] = same.length ? same : hits;
    if (one && !more.length && last.current === code)
      run({ id: one.id, title: one.title, href: one.href });
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') setActive((current + 1) % Math.max(1, shown.length));
    else if (e.key === 'ArrowUp')
      setActive((current - 1 + shown.length) % Math.max(1, shown.length));
    else if (e.key === 'Enter')
      if (searching && !shown.length) void scanned(text.trim());
      else run(shown[current]);
    else return;
    e.preventDefault();
  };

  let index = 0;
  const option = (c: Entry) => {
    const i = index++;
    return (
      <li
        key={c.id}
        id={`cmd-${c.id}`}
        role="option"
        aria-selected={i === current}
        className={cn(
          'flex cursor-pointer items-baseline gap-2 rounded-sd-sm px-2 py-1.5 text-sm',
          i === current && 'bg-accent-soft',
        )}
        onMouseEnter={() => setActive(i)}
        onClick={() => run(c)}
      >
        <span>{c.title}</span>
        {c.sub ? <span className="truncate text-xs text-muted">{c.sub}</span> : null}
      </li>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('palette.title', lang)}>
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="palette-list"
        aria-activedescendant={shown[current] ? `cmd-${shown[current].id}` : undefined}
        aria-label={t('palette.placeholder', lang)}
        placeholder={t('palette.placeholder', lang)}
        className="h-row w-full rounded-sd-sm border border-border bg-surface px-pad text-sm"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          last.current = e.target.value.trim();
          setActive(0);
        }}
        onKeyDown={onKey}
      />
      <div
        id="palette-list"
        role="listbox"
        aria-busy={searching || undefined}
        className="mt-2 max-h-80 overflow-auto"
      >
        {shown.length === 0 ? (
          <p className="p-2 text-sm text-muted">
            {t(searching ? 'palette.searching' : 'palette.none', lang)}
          </p>
        ) : (
          sections.map((sec, k) =>
            sec.label ? (
              <ul key={sec.label} role="group" aria-label={sec.label}>
                <li role="presentation" className="px-2 pt-2 text-xs font-medium text-muted">
                  {sec.label}
                </li>
                {sec.entries.map(option)}
              </ul>
            ) : (
              <ul key={`commands-${k}`} role="group" aria-label={t('palette.commands', lang)}>
                {sec.entries.map(option)}
              </ul>
            ),
          )
        )}
      </div>
    </Dialog>
  );
}

function objectLabel(model: SpecModel, object: string, lang: Lang): string {
  const def = model.objects.find((o) => o.name === object);
  return def ? label(def.label, lang) : object;
}
