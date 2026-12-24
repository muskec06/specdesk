// SPDX-License-Identifier: AGPL-3.0-or-later
import { t } from '../i18n.js';
import type { TransitionModel } from '../model/views.js';
import { useApp } from './context.js';

/** Who approved a step that needs several people, and who is still needed (D-254). */
export function Approvals({ steps }: { steps: TransitionModel[] }) {
  const { lang } = useApp();
  const open = steps.filter((x) => x.approvals);
  if (!open.length) return null;
  return (
    <section
      aria-label={t('approval.title', lang)}
      className="flex flex-col gap-1.5 rounded-sd border border-border bg-surface-2 px-3 py-2 text-sm"
    >
      {open.map((x) => (
        <p key={x.name} className="flex flex-wrap items-center gap-x-2">
          <span className="font-medium">{x.label}</span>
          <span aria-hidden className="inline-flex gap-1">
            {Array.from({ length: x.approvals!.need }, (_, i) => (
              <span
                key={i}
                className={
                  i < x.approvals!.have
                    ? 'h-2 w-2 rounded-full bg-accent'
                    : 'h-2 w-2 rounded-full border border-muted'
                }
              />
            ))}
          </span>
          <span className="text-muted">{x.approvals!.text}</span>
        </p>
      ))}
    </section>
  );
}
