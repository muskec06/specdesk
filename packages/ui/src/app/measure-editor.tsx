// SPDX-License-Identifier: AGPL-3.0-or-later
/** A measure (`sum:grand_total where status=open`) as function, field and conditions (faz-20/05b). */
import { useFieldName } from './studio-parts.js';
import { studioName } from '../model/studio-names.js';
import { useState } from 'react';
import { MEASURE_FNS, parseMeasure } from '@specdesk/spec/browser';
import { Button } from '../components/button.js';
import { t } from '../i18n-studio.js';
import type { CondField } from '../model/conditions.js';
import { measureText, type Measure } from '../model/view-editor-paper.js';
import { Choice } from './choice.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';

export function MeasureEditor(p: {
  /** Accessible name of the function. */
  name: string;
  fieldName: string;
  value: string;
  /** Number fields. */
  numbers: string[];
  /** Fields its conditions may use; without them the measure takes none (page blocks). */
  conditions?: CondField[];
  /** Text of leaving it out. */
  empty?: string;
  /** What people read for a field. */
  show?: (field: string) => string;
  onChange: (text: string) => void;
}) {
  // Starts over when the text changes in the file.
  return <Editor key={p.value} {...p} />;
}

function Editor({
  name,
  fieldName,
  value,
  numbers,
  conditions,
  empty,
  show,
  onChange,
}: Parameters<typeof MeasureEditor>[0]) {
  const { lang } = useApp();
  const fieldText = useFieldName(show);
  const known = parseMeasure(value);
  const [m, setM] = useState<Measure>(known ?? { fn: value });
  const [open, setOpen] = useState(Boolean(m.where ?? m.of ?? m.minus));
  const change = (next: Measure) => {
    setM(next);
    if (next.fn === 'share') setOpen(true);
    // A share says nothing before it has its condition.
    if (next.fn === 'share' && !next.where) return;
    const text = measureText(next);
    if (text !== value) onChange(text);
  };
  const plain = ['', 'count', 'share'].includes(m.fn);
  const fns = MEASURE_FNS.filter(
    (f) => f === 'count' || (f === 'share' ? conditions : numbers.length),
  );
  const parts = (['where', 'of', 'minus'] as const).filter(
    (k) => k === 'where' || (k === 'of' ? m.fn === 'share' : m.fn === 'count' || m.fn === 'sum'),
  );
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          name={name}
          value={m.fn}
          options={fns}
          show={(fn) => studioName('fn', fn, lang)}
          {...(empty === undefined ? {} : { empty })}
          onChange={(fn) => change({ ...m, fn, field: m.field ?? numbers[0] })}
          className="w-auto min-w-32"
        />
        {plain || (!known && m.fn === value) ? null : (
          <Choice
            name={fieldName}
            value={m.field ?? ''}
            options={numbers}
            show={fieldText}
            onChange={(field) => change({ ...m, field })}
          />
        )}
        {conditions ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${name}: ${t('studio.conditions', lang)}`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {t('studio.conditions', lang)}
          </Button>
        ) : null}
      </div>
      {conditions && open
        ? parts.map((k) => (
            <ConditionEditor
              key={k}
              label={t(`studio.measure.${k}`, lang)}
              name={`${name}: ${t(`studio.measure.${k}`, lang)}`}
              value={m[k] ?? ''}
              fields={conditions}
              onChange={(text) => change({ ...m, [k]: text })}
            />
          ))
        : null}
    </div>
  );
}
