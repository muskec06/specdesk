// SPDX-License-Identifier: AGPL-3.0-or-later
/** The chosen records of a list as one PDF: labels on a sheet, or a page for each (faz-32/05). */
import { useState } from 'react';
import { Button } from '../components/button.js';
import { NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { PRINT_MAX, type Paper } from '../model/label.js';
import { printViews } from '../model/print.js';
import { sayProblems } from '../model/say-error.js';
import { useApp } from './context.js';
import { SheetPlaces } from './label.js';
import { save } from './save.js';

export function BulkPrint({ object, ids }: { object: string; ids: string[] }) {
  const { source, model, lang } = useApp();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('');
  const [paper, setPaper] = useState<Paper>('A4');
  const [first, setFirst] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[]>([]);
  const formats = printViews(model, object);
  const spec = formats.find((f) => f.name === view) ?? formats[0];
  const title = spec?.label ? label(spec.label, lang) : t('action.print', lang);
  const start = spec?.sheet ? Math.min(first, spec.sheet.columns * spec.sheet.rows) : 1;
  const tooMany = ids.length > PRINT_MAX;

  async function run() {
    setBusy(true);
    setError([]);
    try {
      const pdf = await source.printMany!(object, ids, {
        ...(spec ? { view: spec.name } : {}),
        lang,
        paper,
        ...(spec?.sheet ? { first: start } : {}),
      });
      save(pdf, `${title}.pdf`);
      setOpen(false);
    } catch (e) {
      setError(sayProblems(e, lang, model.objects));
    }
    setBusy(false);
  }

  return (
    <>
      <Button size="sm" icon="printer" onClick={() => setOpen(true)}>
        {t('action.print', lang)}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('bulk.printTitle', lang, { n: ids.length })}
        description={t(spec?.paper || spec?.sheet ? 'bulk.printLabels' : 'bulk.printPages', lang)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{t('action.cancel', lang)}</Button>
            <Button variant="primary" loading={busy} disabled={tooMany} onClick={() => void run()}>
              {t('print.pdf', lang)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          {formats.length > 1 ? (
            <label className="flex flex-col gap-1">
              {t('print.format', lang)}
              <NativeSelect value={spec!.name} onChange={(e) => setView(e.target.value)}>
                {formats.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.label ? label(f.label, lang) : f.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : null}
          {spec?.paper ? null : (
            <label className="flex flex-col gap-1">
              {t('print.paper', lang)}
              <NativeSelect value={paper} onChange={(e) => setPaper(e.target.value as Paper)}>
                <option value="A4">A4</option>
                <option value="Letter">Letter</option>
              </NativeSelect>
            </label>
          )}
          {spec?.sheet ? (
            <div className="flex flex-col gap-1">
              <span>
                {t('label.first', lang)}: {start}
              </span>
              <SheetPlaces
                sheet={spec.sheet}
                first={start}
                count={ids.length}
                lang={lang}
                onFirst={setFirst}
              />
            </div>
          ) : null}
          {tooMany ? (
            <p role="alert" className="text-danger">
              {t('bulk.printMax', lang, { n: PRINT_MAX })}
            </p>
          ) : null}
          {error.map((l) => (
            <p key={l} role="alert" className="text-danger">
              {l}
            </p>
          ))}
        </div>
      </Dialog>
    </>
  );
}
