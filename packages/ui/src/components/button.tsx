// SPDX-License-Identifier: AGPL-3.0-or-later
import { Slot } from '@radix-ui/react-slot';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../cn.js';
import { Spinner } from './feedback.js';
import { Icon, type UiIconName } from './icon.js';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-quiet' | 'bare';
export type ButtonSize = 'sm' | 'md';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-text sd-solid hover:brightness-110',
  secondary: 'bg-surface text-text border border-border sd-raised hover:bg-surface-2',
  ghost: 'bg-transparent text-text hover:bg-surface-2',
  /** Colors come from the caller, e.g. on the sidebar. */
  bare: '',
  danger: 'bg-danger text-accent-text sd-solid hover:brightness-110',
  // Opens a question first: only that dialog's button is solid red (D-203).
  'danger-quiet': 'bg-transparent text-danger hover:bg-danger-soft',
};
const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-sm gap-1.5 touch:h-11 touch:min-w-11',
  md: 'h-row px-pad text-sm gap-2 touch:min-w-11',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and disables the button. */
  loading?: boolean;
  /** An icon before the text (not with `asChild`). */
  icon?: UiIconName;
  /** Renders the child element (e.g. a link) with button styles. */
  asChild?: boolean;
  children?: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  asChild = false,
  icon,
  className,
  disabled,
  children,
  type,
  ...rest
}: ButtonProps) {
  const classes = cn(
    'inline-flex items-center justify-center rounded-sd-sm font-medium transition',
    'disabled:opacity-50 disabled:pointer-events-none',
    VARIANTS[variant],
    SIZES[size],
    className,
  );
  if (asChild) {
    return (
      <Slot className={classes} {...rest}>
        {children}
      </Slot>
    );
  }
  return (
    <button
      type={type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner size="sm" label="" /> : icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'asChild' | 'icon'> {
  /** Required: the accessible name (icons alone have none). */
  'aria-label': string;
  icon: ReactNode;
}

export function IconButton({ icon, className, variant = 'ghost', ...rest }: IconButtonProps) {
  return (
    <Button variant={variant} className={cn('aspect-square px-0', className)} {...rest}>
      {icon}
    </Button>
  );
}
