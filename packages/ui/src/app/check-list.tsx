// SPDX-License-Identifier: AGPL-3.0-or-later
import { t } from '../i18n-studio.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { useApp } from './context.js';

/** Check messages of a studio file, for editors that do not show them at a field. */
export function CheckList({ diagnostics }: { diagnostics: StudioDiagnostic[] }) {
  const { lang } = useApp();
  if (!diagnostics.length) return null;
  return (
    <ul className="flex flex-col gap-1 text-sm" aria-label={t('studio.check', lang)}>
      {diagnostics.map((x, i) => (
        <li key={i} className="text-danger">
          <span className="font-mono">
            {x.line} {x.code}
          </span>{' '}
          {x.message}
          {x.hint ? <span className="block text-muted">{x.hint}</span> : null}
        </li>
      ))}
    </ul>
  );
}
