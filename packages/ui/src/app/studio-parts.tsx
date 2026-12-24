// SPDX-License-Identifier: AGPL-3.0-or-later
/** The parts every studio screen is made of (faz-22/02): the app's card, labels and icons. */
import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '../cn.js';
import { IconButton } from '../components/button.js';
import { Icon } from '../components/icon.js';
import type { Lang } from '../i18n.js';
import { studioName } from '../model/studio-names.js';
import { useApp } from './context.js';

/** The card of the app's forms. */
export const CARD = 'sd-card p-4';
/** A label above its input, like in the app's forms. */
export const STACK =
  'flex max-w-full flex-col gap-1 text-xs font-medium text-muted [&_:is(input,select,textarea)]:font-normal';
/** The heading of a group of inputs. */
export const HEAD = 'text-xs font-medium text-muted';
/** The name of a thing of the spec; a long one breaks rather than widen its row. */
export const NAME = 'min-w-20 font-mono text-text [overflow-wrap:anywhere]';

/** What people read for a field of the screen's object; the lists and pickers inside use it. */
export const FieldNames = createContext<((field: string) => string) | undefined>(undefined);
/** The name of a field: the caller's, the screen's, or that of a system field. */
export function useFieldName(show?: (field: string) => string): (field: string) => string {
  const { lang } = useApp();
  const near = useContext(FieldNames);
  return (f) => (show ?? near)?.(f) ?? studioName('field', f, lang);
}

/** A titled card. */
export function Panel({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cn(CARD, 'flex flex-col gap-3')}>
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** One setting under its name; its key in the YAML shows on hover. */
export function Setting({
  name,
  lang,
  as: As = 'label',
  className,
  children,
}: {
  /** Key of the setting in the spec. */
  name: string;
  lang: Lang;
  /** `div` where the setting has several inputs. */
  as?: 'label' | 'div';
  className?: string;
  children: ReactNode;
}) {
  return (
    <As className={cn(STACK, className)} title={name}>
      <span>{studioName('set', name, lang)}</span>
      {children}
    </As>
  );
}

/** Settings behind their title; what is set shows beside it while they are folded. */
export function Fold({
  title,
  summary,
  open,
  onOpen,
  children,
}: {
  title: string;
  summary: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      onToggle={(e) => {
        // Folds inside this one say so here too.
        if (e.target === e.currentTarget) onOpen(e.currentTarget.open);
      }}
      className="group/fold border-t border-border pt-2"
    >
      <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-muted hover:text-text">
        <Icon
          name="chevron_right"
          className="h-3.5 w-3.5 transition group-open/fold:rotate-90 motion-reduce:transition-none"
        />
        {title}
        {summary ? (
          <span className="truncate font-normal group-open/fold:hidden">· {summary}</span>
        ) : null}
      </summary>
      <div className="mt-2 flex flex-wrap items-start gap-3">{children}</div>
    </details>
  );
}

const ICONS = { up: 'arrow_up', down: 'arrow_down', remove: 'close' } as const;

/** A small button of a row: move it or take it away. */
export function RowButton({
  does,
  label,
  onClick,
  disabled,
}: {
  does: keyof typeof ICONS;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <IconButton
      size="sm"
      className="w-7 text-muted hover:text-text"
      aria-label={label}
      icon={<Icon name={ICONS[does]} />}
      onClick={onClick}
      {...(disabled === undefined ? {} : { disabled })}
    />
  );
}
