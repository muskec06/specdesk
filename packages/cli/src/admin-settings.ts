// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What an admin decides on a screen, by command (faz-40/03): automatic emails, keeping times, the
 * details of the organisation and the rules for signing in. `--user` says which admin decides, for
 * the history. Agents get none of these over MCP (D-176).
 */
import { readFile } from 'node:fs/promises';
import {
  ADMIN_ROLE,
  createEmailRules,
  lateReminders,
  createKeeping,
  createOrganisations,
  createPlatform,
  createSecondStep,
  createSessions,
  KEEPING_AHEAD,
  ORGANISATION_TEXTS,
  REMINDERS_CRON,
  SECRET_KEY_LENGTH,
  sql,
  type Db,
  type OrganisationText,
} from '@specdesk/core';
import {
  emailIn,
  nextRun,
  parseCron,
  type EmailRule,
  type NotifyRule,
  type SpecModel,
} from '@specdesk/spec';
import { actingUser } from './acting-user.js';
import { oneLine } from './email-text.js';
import type { CliResult } from './index.js';
import { sinceHint } from './late.js';
import { emailsAt, platformFits, saidAt } from './trial.js';

export const SETTINGS_USAGE = [
  '  emails <app-dir> [on|off <object>.<email> --user <admin>] [--apply]   automatic emails: what leaves, on or off',
  '  keeping <app-dir> [on|off <object> --user <admin>] [--apply]   records past their keeping time, on or off',
  '      on: prints what it would do; --apply turns it on',
  '  organisation [<key>=<text> ...] [--logo <file>|none] --user <admin>   name, address, tax_no, phone, email, website',
  '  sign-in <app-dir> [--second-step a,b|everybody|none] [--new-device-mail on|off] --user <admin>',
];

export interface SettingsValues {
  user?: string | undefined;
  tenant?: string | undefined;
  apply?: boolean | undefined;
  logo?: string | undefined;
  'second-step'?: string | undefined;
  'new-device-mail'?: string | undefined;
}
type Env = Record<string, string | undefined>;
type Tenant = { id: string; name: string };
type Admin = { tenantId: string; userId: string; name: string };

const EVERYBODY = '*';
const done = (...lines: string[]): CliResult => ({ code: 0, stdout: lines.join('\n'), stderr: '' });
const refuse = (target: string, code: string, message: string, hint?: string): never => {
  throw new Told(`${target} ${code} ${message}${hint ? `\n  hint: ${hint}` : ''}`);
};

/** What is wrong with the arguments, before a database is opened. */
export function settingsArgs(
  cmd: string,
  pos: readonly string[],
  v: SettingsValues,
): string | undefined {
  if (cmd === 'emails' || cmd === 'keeping') {
    const [, sub, name] = pos;
    const what = cmd === 'emails' ? '<object>.<email>' : '<object>';
    if (!pos.length) return `${cmd} needs an app directory`;
    if (sub === undefined)
      return v.apply ? `${cmd} --apply goes with on or off ${what}` : undefined;
    if ((sub !== 'on' && sub !== 'off') || name === undefined || pos.length > 3)
      return `${cmd} takes on or off and one ${what}`;
    return v.user === undefined ? `${cmd} ${sub} needs --user <email of an admin>` : undefined;
  }
  const device = v['new-device-mail'];
  if (cmd === 'sign-in') {
    if (pos.length !== 1) return 'sign-in needs 1 argument(s)';
    if (device !== undefined && device !== 'on' && device !== 'off')
      return `--new-device-mail is on or off, not '${device}'`;
  }
  const keys = Object.keys(ORGANISATION_TEXTS);
  if (cmd === 'organisation')
    for (const p of pos)
      if (!keys.includes(p.split('=')[0]!) || !p.includes('='))
        return `organisation takes <key>=<text> with ${keys.join(', ')}, not '${p}'`;
  const changes =
    cmd === 'sign-in'
      ? device !== undefined || v['second-step'] !== undefined
      : pos.length > 0 || v.logo !== undefined;
  return changes && v.user === undefined
    ? `${cmd} needs --user <email of an admin> to change something`
    : undefined;
}

/** Who decides: an admin of the organisation, as on the screen. */
async function adminOf(db: Db, v: SettingsValues): Promise<Admin> {
  const who = await actingUser(createPlatform(db), v.user!, v.tenant);
  if (typeof who === 'string') throw new Told(who);
  if (!who.roles?.includes(ADMIN_ROLE))
    refuse('user', 'AU006', `'${v.user}' needs the ${ADMIN_ROLE} role`);
  const [t] = await db.query<{ name: string }>(
    sql`SELECT name FROM sd_core.tenants WHERE id = ${who.tenantId}`,
  );
  return { tenantId: who.tenantId, userId: who.userId!, name: oneLine(t!.name) };
}
/** A refusal that says its place and code itself. */
class Told extends Error {}

async function tenantsOf(db: Db, id: string | undefined): Promise<Tenant[]> {
  const all = await db.query<Tenant>(sql`SELECT id, name FROM sd_core.tenants ORDER BY name, id`);
  const some = id === undefined ? all : all.filter((t) => t.id === id);
  if (id !== undefined && !some.length) refuse('tenant', 'PL003', `no tenant '${id}'`);
  return some.map((t) => ({ ...t, name: oneLine(t.name) }));
}

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const emailWhen = (e: EmailRule): string =>
  (e.date === undefined
    ? e.on === 'create'
      ? 'when a record is made'
      : `after ${e.on}`
    : `${e.before ? `${days(e.before)} before` : e.after ? `${days(e.after)} after` : 'on'} ${e.date}`) +
  (e.where ? ` where ${e.where}` : '');
const stateOf = (r: { on: boolean; changed: boolean }, what: string) =>
  r.on ? 'on' : r.changed ? `off (the ${what} changed)` : 'off';

async function emails(
  db: Db,
  model: SpecModel,
  pos: readonly string[],
  v: SettingsValues,
  env: Env,
  now: Date,
): Promise<CliResult> {
  const [, sub, name] = pos;
  const mail = !!env['SMTP_URL'];
  const rules = createEmailRules(db, model, mail);
  const noServer =
    'no mail server: set SMTP_URL and MAIL_FROM as the server has them (SMTP_URL=file:./mails writes files)';
  if (sub === undefined) {
    const lines: string[] = [];
    const late = await lateReminders(db, model, now);
    const tenants = await tenantsOf(db, undefined);
    for (const t of await tenantsOf(db, v.tenant))
      for (const r of (await rules.list(t.id)).rules) {
        const old = late.find(
          (l) => l.email && l.tenantId === t.id && l.object === r.object && l.name === r.rule.name,
        );
        lines.push(
          `${t.name}: ${r.object}.${r.rule.name} ${emailWhen(r.rule)}, to ${r.rule.to.join(', ')}: ${stateOf(r, 'email')}; 30 days: ${r.sent} sent, ${r.waiting} waiting, ${r.failed} not delivered${old ? `; ${old.n} since ${old.first} too old to go by themselves` : ''}`,
          ...(old && r.on
            ? [
                sinceHint([old], pos[0]!, {
                  rule: `${r.object}.${r.rule.name}`,
                  tenantId: tenants.length > 1 ? t.id : undefined,
                }),
              ]
            : []),
        );
      }
    if (!lines.length) return done('no automatic emails (emails in an object file)');
    if (!mail) lines.push(noServer);
    lines.push(
      'read and turn on: specdesk admin emails <app-dir> on <object>.<email> --user <admin>',
    );
    return done(...lines);
  }
  const who = await adminOf(db, v);
  const { rules: all } = await rules.list(who.tenantId);
  const r = all.find((x) => `${x.object}.${x.rule.name}` === name);
  if (!r)
    return refuse(
      'emails',
      'PL050',
      `no email '${name}' in the spec`,
      all.map((x) => `${x.object}.${x.rule.name}`).join(', ') || 'emails in an object file',
    );
  const said = `${who.name}: ${name}`;
  if (sub === 'off') {
    if (!r.on && !r.changed) return done(`${said} is off already`);
    await rules.set(who, r.object, r.rule.name, false);
    return done(`${said} is off; what waited to be written does not go`);
  }
  if (r.on) return done(`${said} is on already`);
  if (!mail && v.apply) refuse('emails', 'PL050', 'this installation has no mail server', noServer);
  const lines = [`${said} ${emailWhen(r.rule)}, to ${r.rule.to.join(', ')}`];
  const own = [r.rule.subject, r.rule.text].flatMap((x) =>
    typeof x === 'string' ? [] : Object.keys(x),
  );
  for (const lang of own.length ? [...new Set(own)] : [undefined]) {
    if (lang) lines.push(`  [${lang}]`);
    lines.push(
      `  Subject: ${oneLine(emailIn(r.rule.subject, lang ?? 'en'))}`,
      ...emailIn(r.rule.text, lang ?? 'en')
        .trimEnd()
        .split('\n')
        .map((l) => (l ? `  ${oneLine(l)}` : '')),
    );
  }
  if (r.rule.print) lines.push(`  File: the PDF of ${r.rule.print}`);
  if (r.hidden.length) lines.push(`warning: not everybody here may read ${r.hidden.join(', ')}`);
  if (r.rule.date === undefined)
    lines.push('none goes now; from the next one on each goes without anybody reading it first');
  else {
    const old = await platformFits(db);
    if (old) return { code: 1, stdout: old, stderr: '' };
    const zone = model.app.timezone;
    const next = nextRun(parseCron(REMINDERS_CRON), now, zone);
    const n = await emailsAt(db, model, next, { ...who, object: r.object, rule: r.rule.name });
    lines.push(
      `${n} would go at the next look, ${saidAt(next, zone)}; each goes without anybody reading it first`,
    );
  }
  if (!v.apply)
    return done(
      ...lines,
      mail ? 'nothing is changed; --apply turns it on' : `nothing is changed; ${noServer}`,
    );
  await rules.set(who, r.object, r.rule.name, true, r.key);
  return done(...lines, `${said} is on`);
}

async function keeping(
  db: Db,
  model: SpecModel,
  [, sub, name]: readonly string[],
  v: SettingsValues,
): Promise<CliResult> {
  const service = createKeeping(db, model);
  type Rule = Awaited<ReturnType<typeof service.list>>[number];
  const told = (org: string, r: Rule): string[] => {
    const { after, then, where } = r.keep;
    return [
      `${org}: ${r.object} ${then} ${r.keep.for} after ${after}${where ? ` where ${where}` : ''}: ${stateOf(r, 'rule')}; ${r.due} past the time${r.linked ? ` (${r.linked} linked, stay)` : ''}, ${r.soon} more in ${KEEPING_AHEAD} days`,
      ...r.rows.map(
        (d) =>
          `  ${d.date} ${d.id} ${oneLine(d.title)}${d.deleted ? ' (deleted)' : ''}${d.linked ? ' (linked)' : ''}`,
      ),
    ];
  };
  if (sub === undefined) {
    const lines: string[] = [];
    for (const t of await tenantsOf(db, v.tenant))
      for (const r of await service.list(t.id)) lines.push(...told(t.name, r));
    return done(
      ...lines,
      lines.length
        ? 'turn on: specdesk admin keeping <app-dir> on <object> --user <admin>, or at /admin/personal'
        : 'no object with a keeping time (keep in the object file)',
    );
  }
  const who = await adminOf(db, v);
  const all = await service.list(who.tenantId);
  const r = all.find((x) => x.object === name);
  if (!r)
    return refuse(
      'keeping',
      'PL046',
      `'${name}' has no keeping time in the spec`,
      all.map((x) => x.object).join(', ') || 'keep in the object file',
    );
  const said = `${who.name}: the keeping time of ${name}`;
  if (sub === 'off') {
    if (!r.on && !r.changed) return done(`${said} is off already`);
    await service.set(who, r.object, false);
    return done(`${said} is off`);
  }
  if (r.on) return done(`${said} is on already`);
  const lines = [
    ...told(who.name, r),
    `${r.due - r.linked} record(s) ${r.keep.then === 'erase' ? 'lose their personal data' : 'are deleted for good'} in the coming night; it cannot be undone, backups made before still hold them`,
  ];
  if (!v.apply) return done(...lines, 'nothing is changed; --apply turns it on');
  await service.set(who, r.object, true, r.rule);
  return done(...lines, `${said} is on`);
}

async function organisation(db: Db, pos: readonly string[], v: SettingsValues): Promise<CliResult> {
  const orgs = createOrganisations(db);
  const shown = async (t: Tenant) => {
    const o = await orgs.get(t.id);
    return [
      `${t.id}${o.filled ? '' : ' (not filled in: prints have company of app.yaml)'}`,
      ...(Object.keys(ORGANISATION_TEXTS) as OrganisationText[]).map(
        (k) => `  ${k}: ${o[k]?.split('\n').map(oneLine).join(' / ') ?? '-'}`,
      ),
      `  logo: ${o.logo ? 'yes' : '-'}`,
    ];
  };
  if (!pos.length && v.logo === undefined) {
    const lines: string[] = [];
    for (const t of await tenantsOf(db, v.tenant)) lines.push(...(await shown(t)));
    return done(...(lines.length ? lines : ['no organisation']));
  }
  // Read first: a file that is not there leaves the texts as they were too.
  let logo: Buffer | null | undefined;
  if (v.logo !== undefined)
    try {
      logo = v.logo === 'none' ? null : await readFile(v.logo);
    } catch (e) {
      throw new Told(`${v.logo}: ${(e as Error).message.split('\n')[0]}`);
    }
  const who = await adminOf(db, v);
  if (logo !== undefined) await orgs.setLogo(who, logo);
  if (pos.length)
    await orgs.save(
      who,
      Object.fromEntries(
        pos.map((p) => [
          p.slice(0, p.indexOf('=')),
          p.slice(p.indexOf('=') + 1).replaceAll('\\n', '\n'),
        ]),
      ),
    );
  return done(...(await shown({ id: who.tenantId, name: who.name })));
}

async function signIn(db: Db, model: SpecModel, v: SettingsValues, env: Env): Promise<CliResult> {
  const key = env['SECRET_KEY'];
  const steps = createSecondStep(db, {
    issuer: model.app.name,
    key: key && key.length >= SECRET_KEY_LENGTH ? key : undefined,
  });
  const sessions = createSessions(db, { app: model.app.name, label: () => model.app.name });
  const asked = v['second-step'];
  const device = v['new-device-mail'];
  let of = v.tenant;
  if (asked !== undefined || device !== undefined) {
    const who = await adminOf(db, v);
    of = who.tenantId;
    if (asked !== undefined) {
      const roles =
        asked === 'none'
          ? []
          : asked === 'everybody'
            ? [EVERYBODY]
            : asked.split(',').filter(Boolean);
      // An unset variable of a script must not turn it off for everybody.
      if (!roles.length && asked !== 'none')
        refuse('second_step', 'PL044', 'no role given', 'roles, everybody, or none to turn it off');
      const known = [...new Set([...model.app.roles, ADMIN_ROLE])];
      const bad = roles.find((r) => r !== EVERYBODY && !known.includes(r));
      if (bad !== undefined)
        refuse(
          'second_step',
          'PL044',
          `no role '${bad}'`,
          `${known.join(', ')}, everybody or none`,
        );
      await steps.setPolicy(who, roles);
    }
    if (device !== undefined) await sessions.setMailsNewDevice(who, device === 'on');
  }
  const lines: string[] = [];
  for (const t of await tenantsOf(db, of)) {
    const roles = await steps.policy(t.id);
    lines.push(
      `${t.name}: second step ${roles.includes(EVERYBODY) ? 'for everybody' : roles.length ? `for ${roles.join(', ')}` : 'for who wants it'}; email about a new device ${(await sessions.mailsNewDevice(t.id)) ? 'on' : 'off'}`,
    );
  }
  return done(...(lines.length ? lines : ['no organisation']));
}

export const SETTINGS = ['emails', 'keeping', 'organisation', 'sign-in'];

export async function settingsCommand(
  db: Db,
  model: SpecModel | undefined,
  cmd: string,
  pos: readonly string[],
  v: SettingsValues,
  env: Env,
  now = new Date(),
): Promise<CliResult> {
  try {
    if (cmd === 'emails') return await emails(db, model!, pos, v, env, now);
    if (cmd === 'keeping') return await keeping(db, model!, pos, v);
    if (cmd === 'sign-in') return await signIn(db, model!, v, env);
    return await organisation(db, pos, v);
  } catch (e) {
    if (e instanceof Told) return { code: 1, stdout: '', stderr: e.message };
    throw e;
  }
}

/** The notices somebody with these roles hears by role, `ticket.overdue` for each. */
export function noticesOf(model: SpecModel, roles: readonly string[]): string[] {
  const hears = (rules: readonly NotifyRule[] | undefined) =>
    rules?.some((n) => roles.includes(n.to)) === true;
  const out = model.objects.flatMap((o) => [
    ...(o.workflow?.transitions ?? [])
      .filter((t) => hears(t.notify))
      .map((t) => `${o.name}.${t.name}`),
    ...(o.reminders ?? []).filter((r) => hears(r.notify)).map((r) => `${o.name}.${r.name}`),
  ]);
  for (const v of model.views ?? [])
    if (v.type === 'report' && v.measures.some((m) => m.watch?.to.some((r) => roles.includes(r))))
      out.push(`${v.object}/${v.name}`);
  return [...new Set(out)];
}
