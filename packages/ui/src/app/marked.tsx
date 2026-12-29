// SPDX-License-Identifier: AGPL-3.0-or-later
import { MARK_SIGNS } from '@specdesk/spec/browser';
import type { ReactNode } from 'react';
import { cn } from '../cn.js';
import { t } from '../i18n.js';
import type { Mark } from '../model/marks.js';
import { useApp } from './context.js';

const MARKED = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  success: 'bg-success-soft text-success',
};

/** A number with what it means (D-298): a sign, a word for who hears it, and a bar below. */
export function Marked({
  mark,
  start,
  children,
}: {
  mark: Mark | undefined;
  /** Stands at the start of its line, as on a phone. */
  start?: boolean;
  children: ReactNode;
}) {
  const { lang } = useApp();
  if (!mark) return children;
  const { tone, bar, median } = mark;
  const beside = median === undefined ? '' : t('mark.median', lang, { median });
  return (
    <>
      {tone ? (
        <span
          title={beside || undefined}
          className={cn(
            'rounded-sd-sm px-1.5 py-0.5 font-medium [print-color-adjust:exact]',
            !start && '-mr-1.5',
            MARKED[tone],
          )}
        >
          <span aria-hidden="true">{MARK_SIGNS[tone]} </span>
          <span className="sr-only">
            {[t(`mark.${tone}`, lang), beside].filter(Boolean).join(', ')}:{' '}
          </span>
          {children}
        </span>
      ) : (
        children
      )}
      {bar ? (
        <span aria-hidden="true" className="mt-1 block h-1">
          <span
            className={cn(
              'block h-1 rounded-full bg-accent [print-color-adjust:exact]',
              !start && 'ml-auto',
            )}
            style={{ width: `${Math.max(2, Math.round(bar * 100))}%` }}
          />
        </span>
      ) : null}
    </>
  );
}
