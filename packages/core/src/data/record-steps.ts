// SPDX-License-Identifier: AGPL-3.0-or-later
/** Steps of a workflow: transitions, their approvals, corrections. */
import {
  amendBlocker,
  amendValues,
  approvalsNeeded,
  isReplaced,
  localDate,
  notByNamed,
  notByRan,
  rolesHere,
  transitionBlockers,
  transitionsFrom,
  transitionValues,
  type Actor,
  type Blocker,
  type ObjectDef,
  type Transition,
} from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { HookDoc } from '../hooks/types.js';
import { queueEmails } from '../notify/emails.js';
import { noticeUsers } from '../notify/notify.js';
import { titleRefs } from '../notify/title.js';
import { forgetApprovals, giveApproval, readApprovals, tally } from './approvals.js';
import { whoRan } from './audit.js';
import { DataError } from './errors.js';
import { ruleTitle } from './notices.js';
import { withLinked } from './linked.js';
import { checkLimits } from './permissions.js';
import { memberView } from './record-access.js';
import type { RecordBase } from './record-base.js';
import { leaveKept, missingOrConflict } from './record-base.js';
import type { RecordHooks } from './record-hooks.js';
import type { RecordLinks } from './record-links.js';
import { someRows } from './record-lists.js';
import type { RecordSaves } from './record-save.js';
import type { Ctx, Doc, RecordService, TransitionOption } from './record-types.js';
import type { RecordValues } from './record-values.js';
import { representedBy, withStandIns, type Represented } from './stand-ins.js';
import { uuidv7 } from './uuid.js';
import { validateRecord, ValidationError } from './validate.js';

const BLOCKER_CODES = {
  state: 'DV015',
  if: 'DV016',
  require: 'DV017',
  role: 'PE001',
  approval: 'DV027',
  not_by: 'DV031',
} as const;

function blockerOut(object: string, b: Blocker): TransitionOption['blockers'][number] {
  return {
    code: BLOCKER_CODES[b.kind],
    target: b.field === undefined ? object : `${object}.${b.field}`,
    message: b.message,
  };
}

export function createSteps(
  base: RecordBase,
  links: RecordLinks,
  derived: RecordValues,
  hooked: RecordHooks,
  saves: RecordSaves,
) {
  const {
    db,
    model,
    opts,
    createRecordService,
    setup,
    clock,
    notifier,
    may,
    physical,
    app,
    audit,
    info,
    ref,
    rowScope,
    shownTo,
    wholeRows,
    fieldIssues,
    checkId,
    amends,
    read,
    checkRowRule,
  } = base;
  const { resolveKeys, checkLinks } = links;

  /** The caller with the roles they have on this record: who approves does so with those. */
  const onRecord = (
    def: ObjectDef,
    doc: Doc,
    who: Ctx,
    linked: Actor['linked'],
    now: Date,
  ): Ctx => {
    const roles = rolesHere(def, doc, { ...who, linked }, now);
    return roles ? { ...who, roles } : who;
  };
  /** The record with what its row rules read over links: they say which roles count on it. */
  const linkedOf = async (tx: Db, def: ObjectDef, doc: Doc) =>
    def.linked ? (await withLinked(tx, def, [doc]))[0]! : doc;

  const { sees, refuseLocked, replacedError, moved, setReplaced, create, copyParts, save } = saves;

  const service: Pick<RecordService, 'transition' | 'amend' | 'transitions'> = {
    async transition(caller, object, id, name, version, topts = {}) {
      let ctx = caller;
      const o = info(object);
      const t = o.def.workflow?.transitions.find((x) => x.name === name);
      if (!t)
        throw new DataError(object, 'DA007', `'${name}' is not a transition of ${object}`, {
          hint: o.def.workflow
            ? `transitions: ${o.def.workflow.transitions.map((x) => x.name).join(', ')}`
            : `${object} has no workflow`,
        });
      checkLimits(ctx, object, 'update');
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const now = topts.now ?? clock();
      const { values: input } = topts;
      const lock = (tx: Db) =>
        tx.query(sql`SELECT id FROM ${ref(o.table)}
          WHERE id = ${id} AND tenant_id = ${ctx.tenantId} FOR NO KEY UPDATE`);
      if (input && Object.keys(input).length)
        return db.transaction(async (tx) => {
          const inner = createRecordService(tx, model, opts);
          // Code of the app does not come back with a newer version: it waits its turn.
          if (topts.system) await lock(tx);
          const before = await read(tx, ctx, object, id, scope);
          if (!before) throw new DataError(object, 'DA003', `record ${id} not found`);
          // Out of a locked state only with what this transition asks for.
          if (!Object.keys(input).every((k) => t.require?.includes(k)))
            refuseLocked(ctx, o, before);
          // Nobody writes their own name out of the way in the same call (D-318).
          const at = { tenantId: ctx.tenantId, app, object, recordId: id };
          const ran = await whoRan(tx, at, notByRan(o.def, t), notByNamed(o.def, t));
          // Nor that of the one they stand in for, which is looked at below.
          const actor = { ...ctx, ran, behalf: topts.for ?? ctx.behalf };
          const same = transitionBlockers(o.def, t, before, actor, now).find(
            (b) => b.kind === 'not_by',
          );
          if (same)
            throw new ValidationError([{ target: object, code: 'DV031', message: same.message }]);
          await inner.update(
            ctx,
            object,
            id,
            { ...input, version: version ?? before.version },
            { now, unlock: true, ...(topts.system ? { system: true } : {}) },
          );
          // The row is ours since the update; a hook of it may have written it once more.
          return inner.transition(ctx, object, id, name, undefined, {
            now,
            ...(topts.system ? { system: true } : {}),
            ...(topts.for === undefined ? {} : { for: topts.for }),
          });
        });
      return db.transaction(async (tx) => {
        // Two people who approve at once: the second one sees the first one's.
        if (((t.approvals || t.notBy) && ctx.roles) || topts.system || moved(o.def)) await lock(tx);
        const before = await read(tx, ctx, object, id, scope);
        if (!before) throw new DataError(object, 'DA003', `record ${id} not found`);
        if (topts.for !== undefined) {
          const day = localDate(now, model.app.timezone);
          const [p] = await representedBy(tx, ctx.tenantId, ctx.userId, day, topts.for);
          if (!p || !(await sees(tx, ctx, o, id, p)))
            throw new DataError(object, 'PE001', 'you do not stand in for that person here today');
          ctx = { ...ctx, roles: p.roles, behalf: p.id };
        }
        if (version !== undefined && before.version !== version)
          throw new DataError(
            object,
            'DA004',
            `record ${id} is at version ${before.version}, not ${version}`,
          );
        const at = { tenantId: ctx.tenantId, app, object, recordId: id };
        const ran = await whoRan(tx, at, notByRan(o.def, t), notByNamed(o.def, t));
        const linked = ctx.roles && (await linkedOf(tx, o.def, before));
        const blockers = transitionBlockers(o.def, t, before, { ...ctx, ran, linked }, now).map(
          (b) => blockerOut(object, b),
        );
        const denied = blockers.find((b) => b.code === 'PE001');
        if (denied) throw new DataError(object, 'PE001', denied.message);
        if (blockers.length)
          throw new ValidationError(
            blockers.map((b) => ({
              target: b.target,
              code: b.code as 'DV015',
              message: b.message,
            })),
          );
        const need = ctx.roles && approvalsNeeded(o.def, t, before, ctx, now);
        if (need) {
          const given = await readApprovals(tx, at, before.version, t.name);
          const here = onRecord(o.def, before, ctx, linked, now);
          const standsAt = tally(t, need, given, here);
          if (standsAt.blocker)
            throw new ValidationError([
              { target: object, code: 'DV027', message: standsAt.blocker.message },
            ]);
          if (!standsAt.last) {
            await giveApproval(tx, at, before.version, t, here);
            await audit(tx, ctx, object, id, 'approval', undefined, undefined, t.name);
            const after = await readApprovals(tx, at, before.version, t.name);
            return {
              ...shownTo(caller, o.def)(before),
              _approvals: tally(t, need, after, here).state,
            };
          }
          await forgetApprovals(tx, at);
        }
        const values = transitionValues(o.def, t, before, ctx, now);
        const checked = validateRecord(o.def, values, 'update', {
          system: true,
          transition: true,
          now,
        });
        await checkLinks(tx, ctx, o.def, checked, before, now, true);
        const doc = await save(
          tx,
          ctx,
          o,
          object,
          id,
          checked.values,
          before,
          version ?? before.version,
          sql``,
          now,
          t.name,
        );
        if (o.def.emails)
          await queueEmails(
            tx,
            model,
            physical,
            { tenantId: ctx.tenantId, userId: ctx.userId, def: o.def, recordId: id, now },
            t.name,
          );
        for (const rule of t.notify ?? []) {
          const userIds = await withStandIns(
            tx,
            ctx.tenantId,
            await noticeUsers(tx, ctx.tenantId, o.def, doc, rule.to),
            localDate(now, model.app.timezone),
          );
          // A linked record says its title only to who may read it: each by themselves then.
          const links = titleRefs(rule.title).some((n) =>
            o.def.fields.some((f) => f.name === n.split('.')[0] && f.type === 'link'),
          );
          // Who may not open the record hears nothing of it, as with reminders.
          const told: string[] = [];
          const seen = new Map<string, HookDoc>();
          for (const u of userIds) {
            const view =
              links || someRows(o.def)
                ? await memberView(tx, model, ctx, o.def, id, { id: u })
                : undefined;
            if (view) seen.set(u, view.doc);
            else if (links || someRows(o.def)) continue;
            told.push(u);
          }
          if (!told.length) continue;
          for (const to of links ? told.map((u) => [u]) : [told])
            await notifier.notify(
              tx,
              {
                tenantId: ctx.tenantId,
                userIds: to,
                app,
                object,
                recordId: id,
                ...(await ruleTitle(
                  tx,
                  model,
                  ctx,
                  o.def,
                  links ? seen.get(to[0]!)! : doc,
                  rule.title,
                  links ? to[0] : '',
                )),
                link: `/${object}/${id}`,
              },
              ctx.userId,
            );
        }
        return shownTo(caller, o.def)(doc);
      });
    },

    async amend(ctx, object, id, version, aopts = {}) {
      if (setup.clock) aopts = { now: clock(), ...aopts };
      const o = info(object);
      if (!amends(o))
        throw new DataError(object, 'DA017', `${object} has no workflow.amend`, {
          hint: 'let a role correct closed records with workflow.amend in the spec',
        });
      const input = aopts.values ?? {};
      may(ctx, o.def, 'create');
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const denied = fieldIssues(ctx, o.def, input);
      const keyed = await resolveKeys(ctx, object, o.def, input);
      return db.transaction(async (tx) => {
        const old = await read(tx, ctx, object, id, scope);
        if (!old) throw new DataError(object, 'DA003', `record ${id} not found`);
        if (isReplaced(old)) throw await replacedError(tx, ctx, o, old['replaced_by']);
        const linked = ctx.roles && (await linkedOf(tx, o.def, old));
        const why = amendBlocker(o.def, old, { ...ctx, linked });
        if (why) throw new DataError(object, why.kind === 'role' ? 'PE001' : 'DA017', why.message);
        const rows = wholeRows(ctx, o.def, keyed.input, old, true);
        // The ids said which rows they are; the correction has rows of its own.
        for (const f of o.def.fields)
          if (f.type === 'table' && Array.isArray(rows.input[f.name]))
            rows.input[f.name] = (rows.input[f.name] as unknown[]).map((r) =>
              typeof r === 'object' && r !== null ? { ...r, id: undefined } : r,
            );
        const checked = validateRecord(
          o.def,
          { ...amendValues(o.def, old), ...rows.input },
          'insert',
          aopts.now ? { now: aopts.now } : {},
        );
        leaveKept(checked, rows.kept);
        const keyTargets = new Set(keyed.issues.map((i) => i.target));
        checked.issues = [
          ...checked.issues.filter((i) => !keyTargets.has(i.target)),
          ...keyed.issues,
          ...denied,
          ...rows.issues,
        ];
        checked.values[o.def.workflow!.field] = o.def.workflow!.initial;
        const next = uuidv7();
        // First: it waits for whoever corrects the record too, and it frees the unique values.
        if (!(await setReplaced(tx, ctx, o, id, null, next, version ?? old.version))) {
          const now = await read(tx, ctx, object, id, scope);
          if (now && isReplaced(now)) throw await replacedError(tx, ctx, o, now['replaced_by']);
          await missingOrConflict(tx, ctx, ref(o.table), object, id, version ?? old.version, scope);
        }
        const doc = await create(tx, ctx, o, next, checked, aopts.now, old);
        const along = await copyParts(tx, ctx, o, id, next, aopts.now);
        await checkRowRule(tx, ctx, o, next, 'create');
        if (!along) return shownTo(ctx, o.def)(doc);
        return shownTo(ctx, o.def)((await read(tx, ctx, object, next))!);
      });
    },

    async transitions(ctx, object, id) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const doc = await read(db, ctx, object, id, scope);
      if (!doc) throw new DataError(object, 'DA003', `record ${id} not found`);
      const now = clock();
      const at = { tenantId: ctx.tenantId, app, object, recordId: id };
      const steps = o.def.workflow?.transitions.filter((t) =>
        t.from.includes(String(doc[o.def.workflow!.field])),
      );
      const ran = await whoRan(
        db,
        at,
        [...new Set(steps?.flatMap((t) => notByRan(o.def, t)))],
        [...new Set(steps?.flatMap((t) => notByNamed(o.def, t)))],
      );
      const linked = ctx.roles && (await linkedOf(db, o.def, doc));
      const list = transitionsFrom(o.def, doc, { ...ctx, ran, linked }, now);
      const given = list.some((x) => x.transition.approvals)
        ? await readApprovals(db, at, doc.version)
        : [];
      /** What stops `who`, and the approvals so far. */
      const stand = (t: Transition, blockers: Blocker[], who: Ctx) => {
        const need = approvalsNeeded(o.def, t, doc, who, now);
        const own = given.filter((g) => g.transition === t.name);
        const here = need && onRecord(o.def, doc, who, linked, now);
        const count = need && here && tally(t, need, own, here);
        // Who may not run it anyway is not told to wait for others.
        const all =
          count && count.blocker && !blockers.some((b) => b.kind === 'role' || b.kind === 'not_by')
            ? [...blockers, count.blocker]
            : blockers;
        return { all, ...(count ? { approvals: count.state } : {}) };
      };
      const people: Represented[] = [];
      if (ctx.roles && !ctx.agent)
        for (const p of await representedBy(
          db,
          ctx.tenantId,
          ctx.userId,
          localDate(now, model.app.timezone),
        ))
          if (await sees(db, ctx, o, id, p)) people.push(p);
      return list.map(({ transition: t, blockers }) => {
        const { all, approvals } = stand(t, blockers, ctx);
        const others = all.length
          ? people.filter((p) => {
              const who: Ctx = { ...ctx, roles: p.roles, behalf: p.id };
              return !stand(t, transitionBlockers(o.def, t, doc, { ...who, ran, linked }, now), who)
                .all.length;
            })
          : [];
        return {
          name: t.name,
          label: t.label,
          to: t.to,
          allowed: all.length === 0,
          blockers: all.map((b) => blockerOut(object, b)),
          ...(others.length
            ? { for: others.map((p) => ({ id: p.id, email: p.email, name: p.name })) }
            : {}),
          ...(approvals ? { approvals } : {}),
        };
      });
    },
  };
  return service;
}
