// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a record says now, above its form (faz-36/03b). */
import { cn } from '../cn.js';
import { t } from '../i18n-more.js';
import { recordReadings, recordWatch, signalsOf } from '../model/record-signals.js';
import { useApp } from './context.js';
import { useKept } from './follow-signals.js';

export function RecordSignals({ object, id }: { object: string; id: string }) {
  const { model, lang } = useApp();
  const defs = signalsOf(model, object);
  const rows = useKept(recordWatch(defs, id), undefined, (known, now) =>
    recordReadings(defs, id, known.get, now, lang),
  );
  return (
    <section aria-label={t('signal.now', lang)} className="sd-card px-4 py-3">
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="text-sm text-muted">{r.label}</dt>
            <dd className={cn('text-xl font-semibold tabular-nums', r.old && 'text-muted')}>
              {r.text}
            </dd>
            {/* Its line is there from the start: nothing moves when a value grows old. */}
            <dd className="min-h-4 text-xs text-muted">{r.old}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
