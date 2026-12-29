// SPDX-License-Identifier: AGPL-3.0-or-later
/** Silencing what one is told of for a time; on a record the alerts of its live values (D-345). */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { DropdownMenu } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { sayProblems } from '../model/say-error.js';
import { loadSilence } from '../model/silence.js';
import { useApp } from './context.js';

const TIMES = [
  ['watch.hours', 4],
  ['watch.day', 24],
  ['watch.week', 168],
  ['watch.month', 720],
] as const;

export function SilenceMenu({
  name,
  busy,
  silenced,
  onPick,
}: {
  /** Of what, read aloud. */
  name: string;
  busy: boolean;
  silenced: boolean;
  /** Hours from now; null: tell again. */
  onPick: (hours: number | null) => void;
}) {
  const { lang } = useApp();
  return (
    <DropdownMenu
      trigger={
        <Button
          size="sm"
          variant="secondary"
          // Not `loading`: a disabled button would lose the focus of the menu.
          aria-busy={busy}
          aria-label={`${t('watch.silence', lang)}: ${name}`}
        >
          {t('watch.silence', lang)}
        </Button>
      }
      items={[
        ...TIMES.map(([key, hours]) => ({ label: t(key, lang), onSelect: () => onPick(hours) })),
        ...(silenced ? [{ label: t('watch.again', lang), onSelect: () => onPick(null) }] : []),
      ]}
    />
  );
}

/** For who is told of the record; for others only while it is silenced. */
export function RecordSilence({ object, id }: { object: string; id: string }) {
  const { source, model, lang } = useApp();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[]>();
  const q = useQuery({
    queryKey: ['silence', object, id, lang],
    queryFn: () => loadSilence(source, model, object, id, { lang }),
  });
  const s = q.data;
  const quiet = !!s?.silenced;
  useEffect(() => {
    // It ends by itself: a page that stays open does not go on saying it.
    if (!quiet) return;
    const timer = setInterval(
      () => void client.invalidateQueries({ queryKey: ['silence', object, id] }),
      60_000,
    );
    return () => clearInterval(timer);
  }, [client, object, id, quiet]);
  if (!s || (!s.told && !quiet)) return null;
  const pick = async (hours: number | null) => {
    setBusy(true);
    setError(undefined);
    try {
      await source.setSilence!(object, id, hours);
    } catch (e) {
      setError(sayProblems(e, lang, model.objects));
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: ['silence', object, id] });
    }
  };
  return (
    <>
      {error ? <ErrorState lang={lang} lines={error} /> : null}
      <div className="flex items-center gap-3 rounded-sd border border-border bg-surface-2 px-3 py-2 text-sm">
        <p className="min-w-0 flex-1" aria-live="polite">
          {t('silence.alerts', lang)}: {s.silenced ?? t('silence.told', lang)}
        </p>
        {s.told && source.setSilence ? (
          <SilenceMenu
            name={t('silence.alerts', lang)}
            busy={busy}
            silenced={quiet}
            onPick={(hours) => void pick(hours)}
          />
        ) : null}
      </div>
    </>
  );
}
