// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon, type UiIconName } from './icon.js';
import { cn } from '../cn.js';
import { NOT_KEPT } from '../model/source.js';
import { LOCALES, t, type Lang } from '../i18n.js';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

/** A person's initials on a soft disc; decorative, the name stands beside it. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const words = name.split(/[\s@._-]+/).filter(Boolean);
  const text = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((w) => w?.charAt(0) ?? '')
    .join('')
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      data-initials={text}
      className={cn(
        'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-semibold text-accent before:content-[attr(data-initials)]',
        className,
      )}
    />
  );
}

/** A spinner with an accessible label (empty label = decorative). */
/** The outline of a screen that is on its way. */
export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-row animate-pulse rounded-sd-sm bg-surface-2" />
      ))}
    </div>
  );
}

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
  icon?: UiIconName;
  lang?: Lang;
}

export function EmptyState({
  title,
  description,
  action,
  icon = 'inbox',
  lang = 'en',
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-sd border border-dashed border-border bg-surface p-10 text-center">
      <span className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-muted">
        <Icon name={icon} className="h-5 w-5" />
      </span>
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

/** `target CODE message`: what the studio shows its builders. */
const CODED = /^\S+ [A-Z]{2}\d{3} /;

export function ErrorState({ title, lines = [], onRetry, lang = 'en' }: ErrorStateProps) {
  // Nothing went wrong: the device is offline and has no copy of this.
  if (lines.includes(NOT_KEPT))
    return (
      <div role="status" className="rounded-sd border border-border p-pad text-sm text-muted">
        {title ? <p className="font-medium text-text">{title}</p> : null}
        <p>{t('offline.notKept', lang)}</p>
      </div>
    );
  const rate = /^\S+ DA016 no rate for (\w+) on (\S+) \((.+)\); rates are in (\w+)$/.exec(
    lines[0] ?? '',
  );
  if (rate) {
    const [, currency = '', day = '', record = '', object = ''] = rate;
    return (
      <div
        role="alert"
        className="flex flex-col gap-1 rounded-sd border border-border p-pad text-sm"
      >
        {title ? <p className="font-medium text-text">{title}</p> : null}
        <p>
          {t('money.noRate', lang, {
            currency,
            day: new Date(day).toLocaleDateString(LOCALES[lang], {
              dateStyle: 'medium',
              timeZone: 'UTC',
            }),
            record,
          })}
        </p>
        <Link
          to={`/${object}/new?currency=${currency}&date=${day}`}
          className="self-start text-accent hover:underline"
        >
          {t('money.addRate', lang)}
        </Link>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-sd border border-danger bg-danger-soft p-pad"
    >
      <p className="font-medium text-danger">{title ?? t('state.error', lang)}</p>
      {lines.length ? (
        <ul className={lines.some((l) => CODED.test(l)) ? 'font-mono text-xs' : 'text-sm'}>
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
