// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n.js';
import { SourceError } from '../model/source.js';
import { useApp } from './context.js';

/** Names who stands in for the user on some days, and says for whom they do (faz-24/03c). */
export function Away({ away, standing }: { away: string | undefined; standing: string[] }) {
  const { source, me, lang, offline } = useApp();
  const client = useQueryClient();
  const [who, setWho] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[]>();
  const people = useQuery({
    queryKey: ['members'],
    queryFn: () => source.members(),
    enabled: !offline && !away,
  });
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      await client.invalidateQueries({ queryKey: ['work'] });
      setWho('');
    } catch (e) {
      setError(e instanceof SourceError ? e.lines() : [String(e)]);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (who && from && to && !busy) void run(() => source.setStandIn!({ user: who, from, to }));
  };
  const field = 'flex min-w-0 flex-col gap-1 text-xs font-medium text-muted';
  return (
    <section aria-labelledby="work-away" className="flex flex-col gap-2">
      <h2 id="work-away" className="text-base font-semibold">
        {t('away.title', lang)}
      </h2>
      <div className="flex flex-col gap-3 sd-card p-pad text-sm">
        {standing.map((x) => (
          <p key={x}>{x}</p>
        ))}
        {away ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1">{away}</p>
            {offline ? null : (
              <Button size="sm" loading={busy} onClick={() => void run(() => source.endStandIn!())}>
                {t('away.end', lang)}
              </Button>
            )}
          </div>
        ) : offline ? null : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <p className="text-muted">{t('away.text', lang)}</p>
            <div className="flex flex-wrap items-end gap-3">
              <label className={field}>
                {t('away.who', lang)}
                <NativeSelect required value={who} onChange={(e) => setWho(e.target.value)}>
                  <option value="">—</option>
                  {(people.data ?? [])
                    .filter((m) => m.id !== me.user.id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name ?? m.email}
                      </option>
                    ))}
                </NativeSelect>
              </label>
              <label className={field}>
                {t('away.from', lang)}
                <Input
                  required
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label className={field}>
                {t('away.to', lang)}
                <Input
                  required
                  type="date"
                  min={from}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              <Button type="submit" loading={busy}>
                {t('away.save', lang)}
              </Button>
            </div>
          </form>
        )}
        {error ? <ErrorState lang={lang} lines={error} /> : null}
      </div>
    </section>
  );
}
