// SPDX-License-Identifier: AGPL-3.0-or-later
import { can } from '@specdesk/spec/browser';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Dialog } from '../components/overlays.js';
import { label, t } from '../i18n.js';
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
  return useMemo(() => {
    const out: Command[] = [];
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
    return out;
  }, [model, me.roles, lang, source]);
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { lang } = useApp();
  const commands = useCommands();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const q = text.trim().toLocaleLowerCase(lang);
  const shown = q ? commands.filter((c) => c.title.toLocaleLowerCase(lang).includes(q)) : commands;
  const current = Math.min(active, Math.max(0, shown.length - 1));

  const run = (c: Command | undefined): void => {
    if (!c) return;
    onOpenChange(false);
    setText('');
    setActive(0);
    void navigate(c.href);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') setActive((current + 1) % Math.max(1, shown.length));
    else if (e.key === 'ArrowUp')
      setActive((current - 1 + shown.length) % Math.max(1, shown.length));
    else if (e.key === 'Enter') run(shown[current]);
    else return;
    e.preventDefault();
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
          setActive(0);
        }}
        onKeyDown={onKey}
      />
      <ul id="palette-list" role="listbox" className="mt-2 max-h-80 overflow-auto">
        {shown.length === 0 ? (
          <li className="p-2 text-sm text-muted">{t('palette.none', lang)}</li>
        ) : (
          shown.map((c, i) => (
            <li
              key={c.id}
              id={`cmd-${c.id}`}
              role="option"
              aria-selected={i === current}
              className={cn(
                'cursor-pointer rounded-sd-sm px-2 py-1.5 text-sm',
                i === current && 'bg-accent-soft',
              )}
              onMouseEnter={() => setActive(i)}
              onClick={() => run(c)}
            >
              {c.title}
            </li>
          ))
        )}
      </ul>
    </Dialog>
  );
}
