// SPDX-License-Identifier: AGPL-3.0-or-later
/** Silencing what one is told of for a time; alerts of live values on a record (D-345) or a key (D-357). */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { DropdownMenu } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { sayProblems } from '../model/say-error.js';
import type { SignalModel } from '../model/signal-values.js';
import { keySilence, loadSilence } from '../model/silence.js';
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
  light = false,
  keys,
  onPick,
}: {
  /** Of what, read aloud. */
  name: string;
  /** Beside a value: it is not what the eye should go to. */
  light?: boolean;
  busy: boolean;
  silenced: boolean;
  /** Several stand here: one of them is chosen first, or all. */
  keys?: { key: string; silenced: boolean }[];
  /** Hours from now; null: tell again. `key`: only that one. */
  onPick: (hours: number | null, key?: string) => void;
}) {
  const { lang } = useApp();
  const times = (quiet: boolean, key?: string) => [
    ...TIMES.map(([word, hours]) => ({ label: t(word, lang), onSelect: () => onPick(hours, key) })),
    ...(quiet ? [{ label: t('watch.again', lang), onSelect: () => onPick(null, key) }] : []),
  ];
  return (
    <DropdownMenu
      trigger={
        <Button
          size="sm"
          variant={light ? 'ghost' : 'secondary'}
          className={light ? '-my-1.5 -mr-2.5 shrink-0 text-muted! touch:-my-3' : ''}
          // Not `loading`: a disabled button would lose the focus of the menu.
          aria-busy={busy}
          aria-label={`${t('watch.silence', lang)}: ${name}`}
        >
          {t('watch.silence', lang)}
        </Button>
      }
      items={
        keys && keys.length > 1
          ? [
              { id: 'all', label: t('silence.all', lang), items: times(silenced) },
              ...keys.map((k) => ({
                id: `key ${k.key}`,
                label: k.key,
                items: times(k.silenced, k.key),
              })),
            ]
          : times(silenced)
      }
    />
  );
}

/** Beside a block about live values: who silenced what of it, and the menu where keys have no record. */
export function useKeySilence(b: SignalModel, shown: readonly string[]) {
  const { source, model, lang } = useApp();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[]>();
  const queryKey = ['key-silences'];
  const q = useQuery({
    // One question for all blocks of the page.
    queryKey,
    queryFn: () => source.keySilences!(),
    enabled: !!source.keySilences,
    // It ends by itself: a page that stays open does not go on saying it.
    refetchInterval: (x) => (x.state.data?.some((s) => s.silenced.length) ? 60_000 : false),
  });
  const s = q.data && keySilence(q.data, b, model, { lang });
  const pick = async (keys: string[], hours: number | null) => {
    setBusy(true);
    setError(undefined);
    try {
      await source.setKeySilence!(b.def.name, keys, hours);
    } catch (e) {
      setError(sayProblems(e, lang, model.objects));
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey });
    }
  };
  const quiet = !!s?.lines.length;
  const known = [...new Set([...shown, ...(s?.keys ?? [])])].sort((a, b) =>
    a.localeCompare(b, lang, { numeric: true }),
  );
  return {
    menu:
      s?.told && source.setKeySilence && known.length ? (
        <SilenceMenu
          light
          name={b.label}
          busy={busy}
          silenced={quiet}
          keys={known.map((key) => ({ key, silenced: s.keys.includes(key) }))}
          onPick={(hours, key) =>
            void pick(key !== undefined ? [key] : hours === null ? s.keys : known, hours)
          }
        />
      ) : null,
    words: (
      <>
        {error ? <ErrorState lang={lang} lines={error} /> : null}
        {s?.lines.map((line) => (
          <p key={line} className="text-xs text-muted">
            {line}
          </p>
        ))}
      </>
    ),
  };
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
