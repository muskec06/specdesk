// SPDX-License-Identifier: AGPL-3.0-or-later
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as MenuPrimitive from '@radix-ui/react-dropdown-menu';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { useState, type ReactElement, type ReactNode } from 'react';
import { cn } from '../cn.js';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
}

export function Dialog({ open, onOpenChange, title, description, children, footer }: DialogProps) {
  // Radix gives the focus back to a trigger only, and these dialogs are opened from anywhere.
  // Noted before the dialog is there: a box in it with `autoFocus` takes the focus at once.
  const [was, setWas] = useState(false);
  const [from, setFrom] = useState<Element | null>(null);
  if (open !== was) {
    setWas(open);
    if (open) setFrom(document.activeElement);
  }
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="sd-fade-in fixed inset-0 z-40 bg-black/40" />
        <DialogPrimitive.Content
          // A phone gets a sheet at the bottom, where the thumb is.
          className={cn(
            'sd-pop-in fixed left-1/2 top-1/2 z-40 max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-sd border border-border bg-surface p-6 shadow-pop',
            'max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[90dvh] max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:p-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]',
          )}
          {...(description ? {} : { 'aria-describedby': undefined })}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            // Something else may have taken the focus on purpose, such as a new page.
            const free =
              document.activeElement === null || document.activeElement === document.body;
            if (free && from instanceof HTMLElement && from.isConnected) from.focus();
          }}
        >
          <DialogPrimitive.Title className="text-base font-semibold">{title}</DialogPrimitive.Title>
          {description ? (
            <DialogPrimitive.Description className="mt-1 text-sm text-muted">
              {description}
            </DialogPrimitive.Description>
          ) : null}
          <div className="mt-4">{children}</div>
          {footer ? (
            <div className="mt-6 flex justify-end gap-2 max-sm:*:flex-1">{footer}</div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export interface MenuItem {
  label: string;
  /** Where two may have the same label. */
  id?: string;
  /** Opens a menu of its own. */
  items?: MenuItem[];
  onSelect?: () => void;
  /** A file to download. */
  href?: string;
  /** Its name, where the address does not give one. */
  download?: string;
  danger?: boolean;
  disabled?: boolean;
}

const MENU =
  'sd-pop-in z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-[10rem] overflow-y-auto rounded-sd-sm border border-border bg-surface p-1 shadow-lg';
const MENU_ITEM =
  'cursor-default rounded-sd-sm px-2 py-1.5 text-sm outline-none touch:flex touch:min-h-11 touch:items-center data-[highlighted]:bg-surface-2';

function MenuItems({ items }: { items: MenuItem[] }) {
  return items.map((i) =>
    i.items ? (
      <MenuPrimitive.Sub key={i.id ?? i.label}>
        <MenuPrimitive.SubTrigger
          className={cn(MENU_ITEM, 'flex items-center gap-2 data-[state=open]:bg-surface-2')}
        >
          <span className="min-w-0 max-w-56 flex-1 truncate" title={i.label}>
            {i.label}
          </span>
          <span aria-hidden className="text-muted">
            ›
          </span>
        </MenuPrimitive.SubTrigger>
        <MenuPrimitive.Portal>
          <MenuPrimitive.SubContent className={MENU} collisionPadding={8}>
            <MenuItems items={i.items} />
          </MenuPrimitive.SubContent>
        </MenuPrimitive.Portal>
      </MenuPrimitive.Sub>
    ) : (
      <MenuPrimitive.Item
        key={i.id ?? i.label}
        {...(i.onSelect ? { onSelect: i.onSelect } : {})}
        {...(i.href ? { asChild: true } : {})}
        {...(i.disabled ? { disabled: true } : {})}
        className={cn('block', MENU_ITEM, i.danger && 'text-danger')}
      >
        {i.href ? (
          <a href={i.href} download={i.download ?? true}>
            {i.label}
          </a>
        ) : (
          i.label
        )}
      </MenuPrimitive.Item>
    ),
  );
}

export function DropdownMenu({ trigger, items }: { trigger: ReactElement; items: MenuItem[] }) {
  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger asChild>{trigger}</MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Content align="end" collisionPadding={8} className={MENU}>
          <MenuItems items={items} />
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}

export function Tooltip({ content, children }: { content: string; children: ReactElement }) {
  return (
    <TooltipPrimitive.Provider delayDuration={300}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            sideOffset={4}
            className="sd-fade-in z-50 rounded-sd-sm bg-text px-2 py-1 text-xs text-bg"
          >
            {content}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
