// SPDX-License-Identifier: AGPL-3.0-or-later
import { studioName } from '../model/studio-names.js';
import { cn } from '../cn.js';
import { CARD, HEAD, NAME, RowButton, STACK } from './studio-parts.js';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import {
  OPS,
  addTransitionOps,
  amendOps,
  finalOps,
  finalStates,
  initialOps,
  lockedOps,
  newWorkflowOps,
  redrawOps,
  permissionOps,
  permissionRows,
  removeTransitionOps,
  transitionOps,
  workflowDiagram,
  workflowOf,
  type Transition,
  type TransitionEdit,
  type Workflow,
} from '../model/access-editor.js';
import { condFields, linkedCondFields, type CondField } from '../model/conditions.js';
import { sendViews } from '../model/send.js';
import {
  noticeText,
  withNoticeText,
  type FieldRow,
  type NoticeText,
  type PatchOp,
} from '../model/object-editor.js';
import { ConditionEditor } from './condition-editor.js';
import { Choice } from './choice.js';
import { Picks } from '../components/picks.js';
import { RolePicks } from './role-picks.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import { useSpecModel, useSpecRoles, type StudioDraft } from './studio-draft.js';

/** Roles × operations of one object, with the `own` row rule (Phase 7/06). */
export function PermissionsEditor({ d, fields }: { d: StudioDraft; fields: FieldRow[] }) {
  const { lang } = useApp();
  const roles = useSpecRoles();
  const model = useSpecModel();
  const rowFields = [...condFields(fields, lang), ...linkedCondFields(fields, model.objects, lang)];
  const rows = permissionRows(d.text ?? '', roles, d.diagnostics);
  return (
    <section aria-label={t('studio.permissions', lang)} className={cn(CARD, 'flex flex-col gap-3')}>
      <h3 className="text-sm font-semibold">{t('studio.permissions', lang)}</h3>
      <fieldset disabled={d.pendingCheck} className="contents">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-1.5">{t('studio.role', lang)}</th>
              {OPS.map((o) => (
                <th key={o} className="py-1 pr-1.5">
                  {studioName('op', o, lang)}
                </th>
              ))}
              <th className="py-1 pr-1.5">{t('studio.rowRule', lang)}</th>
              <th className="py-1 pr-1.5">{t('studio.rowFilter', lang)}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.role}/${d.version}`} className="border-t border-border align-top">
                <td className="py-1 pr-1.5 font-mono">
                  {r.role}
                  {r.problems.map((p, i) => (
                    <p key={i} className="font-sans text-xs text-danger">
                      {p.code} {p.message}
                    </p>
                  ))}
                </td>
                {OPS.map((o) => (
                  <td key={o} className="py-1 pr-1.5">
                    <Checkbox
                      aria-label={`${r.role} ${studioName('op', o, lang)}`}
                      checked={r.ops.includes(o)}
                      onCheckedChange={(v) =>
                        d.add(
                          permissionOps(
                            r,
                            v === true ? [...r.ops, o] : r.ops.filter((x) => x !== o),
                            r.only,
                          ),
                        )
                      }
                    />
                  </td>
                ))}
                <td className="py-1 pr-1.5">
                  <NativeSelect
                    aria-label={`${r.role} ${t('studio.rowRule', lang)}`}
                    value={r.only}
                    disabled={!r.ops.length}
                    onChange={(e) => d.add(permissionOps(r, r.ops, e.target.value))}
                    className="w-auto min-w-40"
                  >
                    <option value="">{t('studio.allRows', lang)}</option>
                    <option value="own">{t('studio.ownRows', lang)}</option>
                  </NativeSelect>
                </td>
                <td className="py-1 pr-1.5">
                  <fieldset disabled={!r.ops.length} className="contents">
                    <ConditionEditor
                      label={t('studio.rowFilter', lang)}
                      heading={false}
                      name={`${r.role} ${t('studio.rowFilter', lang)}`}
                      value={r.where}
                      fields={rowFields}
                      like={false}
                      placeholder="status=published"
                      onChange={(where) => d.add(permissionOps(r, r.ops, r.only, where))}
                    />
                  </fieldset>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </fieldset>
    </section>
  );
}

/** Status workflow of one object: transitions and a state diagram drawn from the spec. */
export function WorkflowEditor({
  d,
  object,
  fields,
}: {
  d: StudioDraft;
  object: string;
  fields: FieldRow[];
}) {
  const { lang } = useApp();
  const prints = sendViews(useSpecModel(), object).map((v) => v.name);
  const roles = useSpecRoles();
  const [drawn, setDrawn] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // Kept here: a line starts over with every change.
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const wf = workflowOf(d.text ?? '', lang, d.diagnostics);
  const selects = fields.filter((f) => f.type === 'select');
  const people = peopleOf(roles, fields);
  const optionsOf = (f: FieldRow) => (f.settings['options'] ?? '').split('|').filter(Boolean);
  return (
    <section aria-label={t('studio.workflow', lang)} className={cn(CARD, 'flex flex-col gap-3')}>
      <h3 className="text-sm font-semibold">{t('studio.workflow', lang)}</h3>
      <fieldset disabled={d.pendingCheck} className="contents">
        {!wf ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">{t('studio.noWorkflow', lang)}</span>
            {selects.map((f) => {
              const line = drawn[f.name] ?? optionsOf(f).join(' > ');
              return (
                <div key={f.name} className="flex w-full flex-wrap items-end gap-2">
                  <label className={cn(STACK, 'min-w-60 flex-1')}>
                    {t('studio.drawWorkflow', lang, { field: f.name })}
                    <Input
                      value={line}
                      onChange={(e) => setDrawn({ ...drawn, [f.name]: e.target.value })}
                      className="font-mono"
                    />
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      d.add(newWorkflowOps(f.name, optionsOf(f), f.default, drawn[f.name]))
                    }
                  >
                    {t('studio.addWorkflow', lang, { field: f.name })}
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <div key={d.version} className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-end gap-3">
              <span>
                {t('studio.workflowField', lang)}: <code>{wf.field}</code>
              </span>
              <label className={STACK}>
                {t('studio.initial', lang)}
                <NativeSelect
                  value={wf.initial}
                  onChange={(e) => d.add(initialOps(wf, e.target.value))}
                  className="w-auto min-w-40"
                >
                  <option value="">{t('studio.byDefault', lang)}</option>
                  {wf.states.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <div
                role="group"
                aria-label={t('studio.final', lang)}
                className="flex flex-col gap-1"
              >
                <span className={HEAD}>
                  {t('studio.final', lang)}
                  {wf.final.length ? '' : ` (${t('studio.byDefault', lang)})`}
                </span>
                <div className="flex flex-wrap gap-2">
                  {wf.states.map((s) => (
                    <label key={s} className="flex items-center gap-1">
                      <Checkbox
                        aria-label={`${s} ${t('studio.final', lang)}`}
                        checked={finalStates(wf).includes(s)}
                        onCheckedChange={(v) => {
                          const cur = finalStates(wf);
                          d.add(
                            finalOps(wf, v === true ? [...cur, s] : cur.filter((x) => x !== s)),
                          );
                        }}
                      />
                      {s}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            {wf.line === undefined ? null : (
              // Another change of the workflow starts from its line as it is then.
              <Redraw
                key={wf.line}
                text={d.text ?? ''}
                field={wf.field}
                line={wf.line}
                onOps={d.add}
              />
            )}
            <div className="flex flex-col items-start gap-1" title={t('studio.locked.hint', lang)}>
              <span className={HEAD}>{t('studio.locked', lang)}</span>
              <Picks
                name={t('studio.locked', lang)}
                prefix={`${t('studio.locked', lang)} `}
                options={wf.states.map((s) => ({ value: s, label: s }))}
                value={wf.locked}
                onChange={(x) => d.add(lockedOps(wf, x))}
              />
            </div>
            <div
              role="group"
              aria-label={t('studio.amend', lang)}
              className="flex flex-wrap items-start gap-x-6 gap-y-2"
            >
              <label className="flex items-center gap-1.5" title={t('studio.amend.hint', lang)}>
                <Checkbox
                  aria-label={t('studio.amend', lang)}
                  checked={wf.amend !== undefined}
                  onCheckedChange={(v) => d.add(amendOps(wf, v === true ? {} : undefined))}
                />
                {t('studio.amend', lang)}
              </label>
              {wf.amend ? (
                <>
                  <Picks
                    name={t('studio.amend.from', lang)}
                    prefix={`${t('studio.amend.from', lang)} `}
                    options={wf.states.map((s) => ({ value: s, label: s }))}
                    value={wf.amend.from.length ? wf.amend.from : finalStates(wf)}
                    onChange={(from) => d.add(amendOps(wf, { from }))}
                  />
                  <RolePicks
                    legend={t('studio.amend.roles', lang)}
                    name={t('studio.amend.roles', lang)}
                    hint={t('studio.byDefault', lang)}
                    roles={roles}
                    value={wf.amend.roles}
                    onChange={(x) => d.add(amendOps(wf, { roles: x }))}
                  />
                </>
              ) : null}
            </div>
            <Diagram
              wf={wf}
              defaultState={fields.find((f) => f.name === wf.field)?.default ?? ''}
            />
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-2">{t('studio.transition', lang)}</th>
                  <th className="py-1 pr-2">{t('studio.from', lang)}</th>
                  <th className="py-1 pr-2">{t('studio.to', lang)}</th>
                  <th className="py-1 pr-2">{t('studio.roles', lang)}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {wf.transitions.map((tr) => (
                  <TransitionLine
                    key={tr.name}
                    wf={wf}
                    tr={tr}
                    roles={roles}
                    fields={fields.map((f) => f.name)}
                    conditionFields={condFields(fields, lang, false)}
                    prints={prints}
                    people={people}
                    open={opened[tr.name] ?? false}
                    onOpen={(o) => setOpened((x) => ({ ...x, [tr.name]: o }))}
                    onOps={d.add}
                  />
                ))}
              </tbody>
            </table>
            <div
              role="group"
              aria-label={t('studio.newTransition', lang)}
              className="flex flex-wrap items-center gap-2"
            >
              <Input
                aria-label={t('studio.transitionName', lang)}
                placeholder={t('studio.transitionName', lang)}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-40"
              />
              <StateSelect
                label={t('studio.from', lang)}
                states={wf.states}
                value={from}
                onChange={setFrom}
              />
              <StateSelect
                label={t('studio.to', lang)}
                states={wf.states}
                value={to}
                onChange={setTo}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const r = addTransitionOps(wf, name, from, to);
                  d.add(r);
                  if (typeof r !== 'string') setName('');
                }}
              >
                {t('studio.addTransition', lang)}
              </Button>
            </div>
          </div>
        )}
      </fieldset>
    </section>
  );
}

/** The workflow as one line: another one changes it, and says first what that means (faz-37/05). */
function Redraw({
  text,
  field,
  line,
  onOps,
}: {
  text: string;
  field: string;
  line: string;
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const [typed, setTyped] = useState(line);
  const r = typed.trim() === line ? undefined : redrawOps(text, typed);
  const said =
    typeof r === 'object'
      ? (['added', 'changed', 'gone'] as const).filter((k) => r[k].length)
      : undefined;
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (r !== undefined) onOps(typeof r === 'string' ? r : r.ops);
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className={cn(STACK, 'min-w-60 flex-1')}>
          {t('studio.drawWorkflow', lang, { field })}
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} className="font-mono" />
        </label>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          disabled={typeof r !== 'object' || !r.ops.length}
        >
          {t('studio.redraw', lang)}
        </Button>
      </div>
      <div role="status" className="text-xs text-muted">
        {typeof r === 'string' ? <p className="text-danger">{r}</p> : null}
        {said?.map((k) => (
          <p key={k} className={k === 'gone' ? 'text-danger' : undefined}>
            {t(`studio.redraw.${k}`, lang)}:{' '}
            {(r as Exclude<typeof r, string | undefined>)[k].join('; ')}
          </p>
        ))}
      </div>
    </form>
  );
}

function StateSelect({
  label,
  states,
  value,
  onChange,
}: {
  label: string;
  states: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <NativeSelect
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-auto min-w-36"
    >
      <option value="">{label}</option>
      {states.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Roles, fields that link to a user, `$creator`: who a notice can go to. */
export const peopleOf = (roles: string[], fields: FieldRow[]): string[] => [
  ...roles,
  '$creator',
  ...fields.filter((f) => f.settings['to'] === 'user').map((f) => f.name),
];

/** Who hears about a transition or a date, and in which words. */
export function Notify({
  tr,
  title,
  people,
  last = false,
  onChange,
}: {
  tr: Pick<Transition, 'name' | 'notify'>;
  /** Text of a new notice. */
  title: NoticeText;
  people: string[];
  /** The last one stays: nobody told is no notice. */
  last?: boolean;
  onChange: (notify: Transition['notify']) => void;
}) {
  const { lang } = useApp();
  const name = `${tr.name} ${t('studio.notify', lang)}`;
  const set = (i: number, next: Partial<Transition['notify'][number]>) =>
    onChange(tr.notify.map((x, j) => (j === i ? { ...x, ...next } : x)));
  return (
    <div className="flex flex-col gap-1">
      {tr.notify.map((x, i) => (
        <div
          key={i}
          role="group"
          aria-label={`${name} ${i + 1}`}
          className="flex flex-wrap items-center gap-1"
        >
          <Choice
            name={`${name} ${i + 1} ${t('studio.notifyWho', lang)}`}
            value={x.to}
            options={people}
            show={(x) => studioName('who', x, lang)}
            onChange={(to) => set(i, { to })}
            className="w-auto min-w-40"
          />
          <Input
            aria-label={`${name} ${i + 1} ${t('studio.notifyText', lang)}`}
            defaultValue={noticeText(x.title, lang)}
            onBlur={(e) => {
              const title = e.target.value.trim();
              if (title && title !== noticeText(x.title, lang))
                set(i, { title: withNoticeText(x.title, title, lang) });
            }}
            className="w-64"
          />
          {last && tr.notify.length === 1 ? null : (
            <RowButton
              does="remove"
              label={`${name} ${i + 1} ${t('studio.remove', lang)}`}
              onClick={() => onChange(tr.notify.filter((_, j) => j !== i))}
            />
          )}
        </div>
      ))}
      <Choice
        name={`${name}: ${t('studio.addNotify', lang)}`}
        value=""
        options={people}
        show={(x) => studioName('who', x, lang)}
        empty={t('studio.addNotify', lang)}
        onChange={(to) => onChange([...tr.notify, { to, title }])}
        className="w-auto min-w-40 self-start"
      />
    </div>
  );
}

function TransitionLine({
  wf,
  tr,
  roles,
  fields,
  conditionFields,
  prints,
  people,
  open,
  onOpen,
  onOps,
}: {
  wf: Workflow;
  tr: Transition;
  roles: string[];
  fields: string[];
  /** What its condition can name. */
  conditionFields: CondField[];
  prints: string[];
  /** Who can be notified. */
  people: string[];
  open: boolean;
  onOpen: (open: boolean) => void;
  onOps: StudioDraft['add'];
}) {
  const { lang } = useApp();
  const edit = (e: Parameters<typeof transitionOps>[1]) => onOps(transitionOps(tr, e, lang));
  const count = (tr.if ? 1 : 0) + tr.require.length + tr.notBy.length + tr.set.length;
  return (
    <>
      <tr className="border-t border-border align-top">
        <td className="py-1 pr-2">
          <p className={NAME}>{tr.name}</p>
          <Input
            aria-label={`${tr.name} ${t('studio.label', lang)}`}
            defaultValue={tr.label}
            onBlur={(e) => edit({ label: e.target.value })}
            className="w-36"
          />
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${tr.name} ${t('studio.conditions', lang)}`}
            aria-expanded={open}
            onClick={() => onOpen(!open)}
          >
            {t('studio.conditions', lang)}
            {count ? ` (${count})` : ''}
          </Button>
          {tr.problems.map((p, i) => (
            <p key={i} className="text-xs text-danger">
              {p.code} {p.message}
            </p>
          ))}
        </td>
        <td className="py-1 pr-2">
          <div className="flex flex-col">
            {wf.states.map((s) => (
              <label key={s} className="flex items-center gap-1">
                <Checkbox
                  aria-label={`${tr.name} ${t('studio.from', lang)} ${s}`}
                  checked={tr.from.includes(s)}
                  onCheckedChange={(v) =>
                    edit({
                      from: wf.states.filter((x) => (x === s ? v === true : tr.from.includes(x))),
                    })
                  }
                />
                {s}
              </label>
            ))}
          </div>
        </td>
        <td className="py-1 pr-2">
          <NativeSelect
            aria-label={`${tr.name} ${t('studio.to', lang)}`}
            value={tr.to}
            onChange={(e) => edit({ to: e.target.value })}
            className="w-auto min-w-32"
          >
            {wf.states.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </td>
        <td className="py-1 pr-2">
          <div className="flex flex-col">
            {roles.map((r) => (
              <label key={r} className="flex items-center gap-1">
                <Checkbox
                  aria-label={`${tr.name} ${t('studio.roles', lang)} ${r}`}
                  checked={tr.roles.includes(r)}
                  onCheckedChange={(v) =>
                    edit({
                      roles: roles.filter((x) => (x === r ? v === true : tr.roles.includes(x))),
                    })
                  }
                />
                {r}
              </label>
            ))}
            {tr.roles.length ? null : (
              <span className="text-xs text-muted">{t('studio.rolesDefault', lang)}</span>
            )}
          </div>
        </td>
        <td className="py-1">
          <RowButton
            does="remove"
            label={`${tr.name} ${t('studio.remove', lang)}`}
            onClick={() => onOps(removeTransitionOps(wf, tr.name))}
          />
        </td>
      </tr>
      <tr className="align-top">
        <td className="pr-2 pb-2">
          <span className={HEAD}>{t('studio.notify', lang)}</span>
        </td>
        <td colSpan={4} className="pb-2">
          <Notify
            tr={tr}
            title={`{record_name}: ${tr.label}`}
            people={people}
            onChange={(notify) => edit({ notify })}
          />
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={6} className="pb-2">
            <Conditions
              tr={tr}
              fields={fields}
              conditionFields={conditionFields}
              prints={prints}
              others={[
                'created_by',
                ...people.filter((p) => fields.includes(p)),
                ...wf.transitions.map((x) => x.name).filter((x) => x !== tr.name),
              ]}
              onEdit={edit}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** What a transition needs before it runs, and the fields it writes (faz-19/03a). */
function Conditions({
  tr,
  fields,
  conditionFields,
  prints,
  others,
  onEdit,
}: {
  tr: Transition;
  fields: string[];
  conditionFields: CondField[];
  /** Prints of the object that can go out by email. */
  prints: string[];
  /** What names people who may not run it (D-318). */
  others: string[];
  onEdit: (e: TransitionEdit) => void;
}) {
  const { lang } = useApp();
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  return (
    <div className="flex flex-wrap items-start gap-6 rounded-sd-sm bg-surface-2 p-2">
      <ConditionEditor
        label={t('studio.if', lang)}
        name={`${tr.name} ${t('studio.if', lang)}`}
        value={tr.if}
        fields={conditionFields}
        refs={conditionFields}
        syntax="expr"
        placeholder="total > 0"
        onChange={(text) => onEdit({ if: text })}
      />
      <div className="flex flex-col items-start gap-2">
        <label className={STACK} title={t('studio.approvals.hint', lang)}>
          {t('studio.approvals', lang)}
          <Choice
            name={`${tr.name} ${t('studio.approvals', lang)}`}
            value={tr.approvals.need}
            options={['1', '2', '3', '4', '5', 'each']}
            empty={t('studio.approvals.none', lang)}
            show={(x) => (x === 'each' ? t('studio.approvals.each', lang) : x)}
            onChange={(need) => onEdit({ approvals: { ...tr.approvals, need } })}
          />
        </label>
        {tr.approvals.need ? (
          <ConditionEditor
            label={t('studio.approvals.when', lang)}
            name={`${tr.name} ${t('studio.approvals.when', lang)}`}
            value={tr.approvals.when}
            fields={conditionFields}
            refs={conditionFields}
            syntax="expr"
            placeholder="total > 50000"
            onChange={(when) => onEdit({ approvals: { ...tr.approvals, when } })}
          />
        ) : null}
        {prints.length || tr.send ? (
          <label className={STACK} title={t('studio.sendAfter.hint', lang)}>
            {t('studio.sendAfter', lang)}
            <Choice
              name={`${tr.name} ${t('studio.sendAfter', lang)}`}
              value={tr.send}
              options={prints}
              empty={t('studio.sendNot', lang)}
              onChange={(send) => onEdit({ send })}
            />
          </label>
        ) : null}
      </div>
      <FieldList
        label={t('studio.require', lang)}
        name={`${tr.name} ${t('studio.require', lang)}`}
        addLabel={t('studio.addRequire', lang)}
        items={tr.require}
        fields={fields}
        ordered={false}
        onChange={(require) => onEdit({ require })}
      />
      <div title={t('studio.notBy.hint', lang)}>
        <FieldList
          label={t('studio.notBy', lang)}
          name={`${tr.name} ${t('studio.notBy', lang)}`}
          addLabel={t('studio.addNotBy', lang)}
          items={tr.notBy}
          fields={others}
          ordered={false}
          onChange={(notBy) => onEdit({ notBy })}
        />
      </div>
      <div
        role="group"
        aria-label={`${tr.name} ${t('studio.sets', lang)}`}
        className="flex flex-col gap-1"
      >
        <p className={HEAD}>{t('studio.sets', lang)}</p>
        {tr.set.map((x) => (
          <div key={x.field} className="flex items-center gap-2">
            <span className={cn('w-44', NAME)}>{x.field}</span>
            <Input
              data-text="value"
              aria-label={`${x.field} ${t('studio.setValue', lang)}`}
              defaultValue={x.value}
              onBlur={(e) => onEdit({ set: { field: x.field, value: e.target.value } })}
              className="w-56"
            />
            <RowButton
              does="remove"
              label={`${x.field} ${t('studio.remove', lang)}`}
              onClick={() => onEdit({ set: { field: x.field, value: '' } })}
            />
          </div>
        ))}
        <div className="flex items-center gap-2">
          <NativeSelect
            aria-label={t('studio.setField', lang)}
            value={field}
            onChange={(e) => setField(e.target.value)}
            className="w-auto min-w-40"
          >
            <option value="">{t('studio.setField', lang)}</option>
            {fields
              .filter((f) => !tr.set.some((x) => x.field === f))
              .map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
          </NativeSelect>
          <Input
            aria-label={t('studio.setValue', lang)}
            data-text="value"
            placeholder="now(), $user"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-56"
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={!field || !value.trim()}
            className="shrink-0 whitespace-nowrap"
            onClick={() => onEdit({ set: { field, value } })}
          >
            {t('studio.addSet', lang)}
          </Button>
        </div>
      </div>
    </div>
  );
}

const W = 190;
const H = 56;
const BOX = { w: 104, h: 32 };

/** State diagram laid out from the spec (no free drawing). */
function Diagram({ wf, defaultState }: { wf: Workflow; defaultState: string }) {
  const { lang } = useApp();
  const g = workflowDiagram(wf, defaultState);
  const at = new Map(g.nodes.map((n) => [n.state, n]));
  const cx = (x: number) => x * W + 12 + BOX.w / 2;
  const cy = (y: number) => y * H + 12 + BOX.h / 2;
  return (
    <div>
      <svg
        role="img"
        aria-label={t('studio.diagram', lang)}
        width={g.width * W + 24}
        height={g.height * H + 24}
        viewBox={`0 0 ${g.width * W + 24} ${g.height * H + 24}`}
        className="h-auto max-w-full rounded-sd-sm border border-border bg-surface-2 text-xs"
      >
        <defs>
          <marker
            id="sd-arrow"
            viewBox="0 0 8 8"
            refX="8"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M0 0 L8 4 L0 8 z" className="fill-muted" />
          </marker>
        </defs>
        {g.edges.map((e, i) => {
          const a = at.get(e.from);
          const b = at.get(e.to);
          if (!a || !b) return null;
          const [x1, y1, x2, y2] = [cx(a.x), cy(a.y), cx(b.x), cy(b.y)];
          // Stop the line at the target box edge.
          const dx = x2 - x1;
          const dy = y2 - y1;
          const k = Math.min(
            dx ? BOX.w / 2 / Math.abs(dx) : Infinity,
            dy ? BOX.h / 2 / Math.abs(dy) : Infinity,
            1,
          );
          return (
            <g key={i}>
              <title>{`${e.name}: ${e.from} → ${e.to}`}</title>
              <line
                x1={x1 + dx * k}
                y1={y1 + dy * k}
                x2={x2 - dx * k}
                y2={y2 - dy * k}
                strokeWidth={2}
                className="stroke-muted"
                markerEnd="url(#sd-arrow)"
              />
              <text
                x={(x1 + x2) / 2}
                y={(y1 + y2) / 2 - 4}
                textAnchor="middle"
                className="fill-current"
              >
                {e.label}
              </text>
            </g>
          );
        })}
        {g.nodes.map((n) => (
          <g key={n.state}>
            <rect
              x={n.x * W + 12}
              y={n.y * H + 12}
              width={BOX.w}
              height={BOX.h}
              rx={6}
              strokeWidth={n.final ? 3 : 1}
              className={
                n.initial ? 'fill-accent-soft stroke-accent' : 'fill-surface stroke-border'
              }
            />
            <text
              x={cx(n.x)}
              y={cy(n.y) + 4}
              textAnchor="middle"
              className="fill-current font-mono"
            >
              {n.state}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
