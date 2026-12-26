// SPDX-License-Identifier: AGPL-3.0-or-later
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import type { InputHTMLAttributes, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '../cn.js';
import { Icon } from './icon.js';

const FIELD =
  'rounded-sd-sm border border-border bg-surface px-pad text-sm text-text transition-colors hover:border-muted/60 placeholder:text-muted touch:text-base ' +
  'disabled:opacity-60 aria-[invalid=true]:border-danger';

/** Full width, unless the caller gives one: `w-full` would win over `w-40` in the style sheet. */
export const field = (className?: string, own = '') =>
  cn(FIELD, own, /(^|\s)w-/.test(className ?? '') ? 'max-w-full' : 'w-full', className);

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ invalid = false, className, ...rest }: InputProps) {
  return (
    <input aria-invalid={invalid || undefined} className={field(className, 'h-row')} {...rest} />
  );
}

/** A plain <select>: for compact toolbars (filter bar) where a popup list is too heavy. */
export function NativeSelect({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={field(className, 'h-row pr-6')} {...rest} />;
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export function Textarea({ invalid = false, className, rows = 4, ...rest }: TextareaProps) {
  return (
    <textarea
      rows={rows}
      aria-invalid={invalid || undefined}
      className={field(className, 'py-2')}
      {...rest}
    />
  );
}

export interface CheckboxProps {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
}

export function Checkbox({ checked, onCheckedChange, disabled, id, ...aria }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      id={id}
      {...(checked === undefined ? {} : { checked })}
      {...(onCheckedChange ? { onCheckedChange: (c) => onCheckedChange(c === true) } : {})}
      {...(disabled === undefined ? {} : { disabled })}
      className="sd-tap inline-flex h-4 w-4 items-center justify-center rounded-[4px] border border-muted/60 bg-surface align-middle data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=checked]:text-accent-text"
      {...aria}
    >
      <CheckboxPrimitive.Indicator aria-hidden>
        <Icon name="check" className="h-3 w-3 stroke-3" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
