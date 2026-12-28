// SPDX-License-Identifier: AGPL-3.0-or-later
import { NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { useApp } from './context.js';
import { STACK } from './studio-parts.js';

/** Their own names in every language. */
export const CODE_NAMES: Record<string, string> = { qr: 'QR', code128: 'Code 128' };
export const CODES = Object.keys(CODE_NAMES);

/** The code of the record on a form or print (D-312). */
export function CodeChoice({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  return (
    <label className={STACK}>
      {t('studio.recordCode', lang)}
      <NativeSelect
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-auto min-w-48 self-start"
      >
        <option value="">—</option>
        <option value="qr">{t('studio.codeAddress', lang)}</option>
        <option value="code128">{t('studio.codeNumber', lang)}</option>
      </NativeSelect>
    </label>
  );
}
