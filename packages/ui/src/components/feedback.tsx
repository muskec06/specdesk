// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from 'react';
import { cn } from '../cn.js';
import { t, type Lang } from '../i18n.js';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-surface-2 text-success',
  warning: 'bg-surface-2 text-warning',
  danger: 'bg-danger-soft text-danger',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

/** A spinner with an accessible label (empty label = decorative). */
export function Spinner({ size = 'md', label }: { size?: 'sm' | 'md'; label?: string }) {
  const box = size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5';
  const decorative = label === '';
  return (
    <span
      role={decorative ? undefined : 'status'}
      aria-label={decorative ? undefined : (label ?? t('state.loading'))}
      aria-hidden={decorative || undefined}
      className={cn(
        'inline-block animate-spin rounded-full border-2 border-current border-t-transparent',
        box,
      )}
    />
  );
}

export interface EmptyStateProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  lang?: Lang;
}

export function EmptyState({ title, description, action, lang = 'en' }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 p-8 text-center">
      <p className="font-medium">{title ?? t('state.empty', lang)}</p>
      {description ? <p className="text-sm text-muted">{description}</p> : null}
      {action}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  /** Error lines, e.g. `item.item_code DV001 'item_code' is required`. */
  lines?: string[];
  onRetry?: () => void;
  lang?: Lang;
}

export function ErrorState({ title, lines = [], onRetry, lang = 'en' }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-sd border border-danger bg-danger-soft p-pad"
    >
      <p className="font-medium text-danger">{title ?? t('state.error', lang)}</p>
      {lines.length ? (
        <ul className="font-mono text-xs">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
      {onRetry ? (
        <button type="button" className="self-start text-sm underline" onClick={onRetry}>
          {t('action.retry', lang)}
        </button>
      ) : null}
    </div>
  );
}
