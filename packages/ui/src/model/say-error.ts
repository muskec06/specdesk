// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the server says, in the words of the person at the screen (faz-27/05, faz-28/04, D-281).
 * View models and text output keep `CODE message` for tests and agents; screens say it with
 * these. A code nobody here knows is a hook's own: its message stays as it was written.
 */
import { isPercent, type Field, type I18nText, type ObjectDef } from '@specdesk/spec/browser';
import { label, LOCALES, t, type Lang, type MessageKey } from '../i18n.js';
import { parseFilters } from './filters.js';
import { formatValue } from './format.js';
import { roleLabel, type RoleNames } from './role-label.js';
import { NOT_KEPT, SourceError, type ApiIssue } from './source.js';

type Objects = readonly ObjectDef[];
/** What the words come from: the spec, or its objects alone, which know no names of roles. */
export type Spec = Objects | { objects: Objects; app?: RoleNames };
const parts = (s: Spec): { objects: Objects; app?: RoleNames } =>
  'objects' in s ? s : { objects: s };
type Problem = Pick<ApiIssue, 'target' | 'code' | 'message'>;
interface At {
  lang: Lang;
  objects: Objects;
  app?: RoleNames;
  target: string;
}
type Rule = [RegExp, (g: string[], at: At) => string];

const say =
  (key: MessageKey, ...names: string[]) =>
  (g: string[], at: At): string =>
    t(key, at.lang, Object.fromEntries(names.map((n, i) => [n, g[i] ?? ''])));

const objectOf = (at: At): ObjectDef | undefined => {
  const name = /^\w+/.exec(at.target)?.[0];
  return at.objects.find((o) => o.name === name);
};

/** The field a target names: `order.lines[0].item` is the `item` of the `lines`. */
function placeOf(at: At): { fields: Field[]; row?: number } {
  const m = /^\w+\.(\w+)(?:\[(\d+)\](?:\.(\w+))?|\.(\w+))?$/.exec(at.target);
  const f = objectOf(at)?.fields.find((x) => x.name === m?.[1]);
  if (!m || !f) return { fields: [] };
  const sub = f.fields?.find((x) => x.name === (m[3] ?? m[4]));
  return {
    fields: sub ? [f, sub] : [f],
    ...(m[2] === undefined ? {} : { row: Number(m[2]) + 1 }),
  };
}

/** The words for names of the spec; a name nobody can look up reads like a word at least. */
const objectName = (name: string, at: At): string => {
  const o = at.objects.find((x) => x.name === name);
  return o ? label(o.label, at.lang) : roleLabel(name);
};
const fieldName = (name: string, def: ObjectDef | undefined, at: At): string => {
  const f = def?.fields.find((x) => x.name === name);
  return f ? label(f.label, at.lang) : roleLabel(name);
};
/** `-500.00` as people of that language write it. */
const numberName = (v: string, lang: Lang): string =>
  Number.isFinite(Number(v))
    ? Number(v).toLocaleString(LOCALES[lang], {
        minimumFractionDigits: Math.min(v.split('.')[1]?.length ?? 0, 10),
        maximumFractionDigits: 10,
      })
    : v;
const optionName = (field: Field | undefined, value: string, at: At): string => {
  const o = field?.options?.find((x) => x.value === value);
  return o ? label(o.label, at.lang) : value;
};
/** `a, b` or `a or b` → `A or B`. */
const roleNames = (text: string, at: At): string => {
  const names = text.split(/, | or | and /).map((r) => roleLabel(r, at.app, at.lang));
  return new Intl.ListFormat(at.lang, { type: 'disjunction' }).format(names);
};
const stateOf = (value: string, at: At) => {
  const def = objectOf(at);
  const f = def?.fields.find((x) => x.name === def.workflow?.field);
  return f && { field: label(f.label, at.lang), state: optionName(f, value, at) };
};

const OPS: Partial<Record<string, string>> = { gt: '>', gte: '≥', lt: '<', lte: '≤', ne: '≠' };

/** `status=active&seats[gt]=0` → `Status Active, Seats > 0`; undefined when it holds more. */
function conditions(filter: string, def: ObjectDef | undefined, at: At): string | undefined {
  const list = parseFilters(filter);
  if (!def || !list.length || list.length !== filter.split('&').length) return undefined;
  const words = list.map((c) => {
    const f = def.fields.find((x) => x.name === c.field);
    const op = c.op === 'eq' || c.op === 'in' ? '' : OPS[c.op];
    // `{field}`: a value the person may not see.
    if (!f || op === undefined || /[{}]|^@/.test(c.value)) return undefined;
    if (c.value === 'true' && c.op === 'eq') return label(f.label, at.lang);
    const value = (c.op === 'in' ? c.value.split(',') : [c.value])
      .map((v) => (isPercent(f) ? formatValue(f, v, { lang: at.lang }) : optionName(f, v, at)))
      .join(' / ');
    return [label(f.label, at.lang), op, value].filter(Boolean).join(' ');
  });
  return words.every((w) => w !== undefined) ? words.join(', ') : undefined;
}

const lastField = (at: At): Field | undefined => placeOf(at).fields.at(-1);
const bound = (key: 'min' | 'above' | 'max' | 'below'): Rule[] => [
  [
    /(-?[\d.]+)$/,
    ([n = ''], at) =>
      t(`error.${key}`, at.lang, {
        n: isPercent(lastField(at)) ? formatValue(lastField(at)!, n, { lang: at.lang }) : n,
      }),
  ],
  [/^/, say('public.range')],
];
const always = (key: MessageKey): Rule[] => [[/^/, say(key)]];
const roles: Rule = [
  /needs role (.+)$/,
  ([r = ''], at) => t('say.onlyRoles', at.lang, { roles: roleNames(r, at) }),
];
/** Which options there are, the first of many. */
const noOption: Rule = [
  /^'([^]*)' is not an option\b/,
  ([v = ''], at) => {
    const all = (placeOf(at).fields.at(-1)?.options ?? []).map((o) => label(o.label, at.lang));
    const some = all.length > 12 ? [...all.slice(0, 11), '…'] : all;
    return t('say.choice', at.lang, { v, all: some.length ? `: ${some.join(', ')}` : '' });
  },
];
const words = {
  again: always('say.again'),
  refused: always('say.refused'),
  gone: always('say.gone'),
  linkGone: always('say.linkGone'),
  filter: always('say.filter'),
  format: always('public.format'),
  required: always('public.required'),
  server: always('say.server'),
  wait: always('say.wait'),
  off: always('say.off'),
  code: always('say.code'),
  already: always('say.already'),
  tooMany: always('say.tooMany'),
};
/** What does not fit in a text typed for a message, a stand-in or the organisation. */
const typed: Rule[] = [
  [/^(\d+) characters at most/, say('public.long', 'n')],
  [/^one line of (\d+) characters/, say('public.long', 'n')],
  [/^one line/, say('say.oneLine')],
  [/^(\d+) addresses at most/, say('say.addresses', 'n')],
  [/^'([^]*)' is not an email address/, say('say.address', 'v')],
  [/^give an email address|^not an email address/, say('say.anAddress')],
  [/^not a web address/, say('say.web')],
  [/needs a (name|subject)/, say('public.required')],
  [/YYYY-MM-DD/, say('say.date')],
  [/ is before |ends before/, say('say.before')],
  [/ is over$|not after today/, say('say.over')],
  [/^a year at most/, say('say.year')],
  [/is not a member|name a person/, say('say.nobody')],
  [/name somebody else/, say('say.yourself')],
  [/^'(\w+)' is an attachment/, say('say.upload')],
  [/^/, say('say.again')],
];

/** The words of a rule of the app, sent in its first language, in the reader's. */
export const ruleText = (rules: readonly I18nText[], message: string, lang: Lang): string => {
  const own = rules.find((x) => Object.values(x).includes(message));
  return own ? label(own, lang) : message;
};

/** First rule that fits says it. Every code of the platform is here (cli/src/words.test.ts). */
const RULES: Record<string, Rule[]> = {
  DV001: words.required,
  DV002: words.format,
  DV003: [[/(\d+)$/, say('public.long', 'n')], ...words.format],
  DV004: bound('min'),
  DV005: bound('max'),
  DV006: [noOption, ...words.format],
  DV007: words.format,
  DV008: [
    [
      /allows (\d+) decimal/,
      ([n = '0'], at) =>
        t('say.places', at.lang, {
          n: isPercent(lastField(at)) ? Math.max(0, Number(n) - 2) : n,
        }),
    ],
    [/allows (\d+) digits/, say('say.digits', 'n')],
    ...words.format,
  ],
  DV009: [
    [
      /can be set by (.+) only$/,
      ([r = ''], at) => t('say.only', at.lang, { roles: roleNames(r, at) }),
    ],
    [/attachment/, say('say.upload')],
    [/^/, say('say.setBySystem')],
  ],
  DV010: words.linkGone,
  DV011: always('error.rows'),
  DV012: words.format,
  DV013: [
    [
      /^(\w+) ([^]+) does not match ([^]+)$/,
      ([object = '', name = '', filter = ''], at) => {
        const def = at.objects.find((o) => o.name === object);
        const what = isId(name) ? objectName(object, at) : name;
        const needs = conditions(filter, def, at);
        return t(needs ? 'say.noFitNeeds' : 'say.noFit', at.lang, { what, needs: needs ?? '' });
      },
    ],
    ...words.linkGone,
  ],
  DV014: always('say.steps'),
  DV015: [
    [/a corrected record replaced/, say('say.replaced')],
    [
      /, not (.*)$/,
      ([value = ''], at) => {
        const s = stateOf(value, at);
        return s ? t('say.notInState', at.lang, s) : t('say.notNow', at.lang);
      },
    ],
    [/^/, say('say.notNow')],
  ],
  DV016: [
    [
      /^'\w+' needs ([^]+)$/,
      ([expr = ''], at) => {
        const used = new Set(expr.replace(/'[^']*'|"[^"]*"/g, '').match(/[a-z_]\w*/g));
        const fields = (objectOf(at)?.fields ?? []).filter((f) => used.has(f.name));
        return fields.length
          ? t('say.notYet', at.lang, {
              fields: fields.map((f) => label(f.label, at.lang)).join(', '),
            })
          : t('say.notReady', at.lang);
      },
    ],
    [/^/, say('say.notReady')],
  ],
  DV017: [
    [
      /^'(\w+)' is required/,
      ([f = ''], at) => t('say.required', at.lang, { field: fieldName(f, objectOf(at), at) }),
    ],
    ...words.required,
  ],
  DV018: always('say.upload'),
  DV019: [
    [
      /^no (\w+) '([^]*)'/,
      ([o = '', v = ''], at) => t('say.noSuch', at.lang, { object: objectName(o, at), v }),
    ],
    ...words.linkGone,
  ],
  DV020: [
    [
      /^'([^]*)' matches .*? (\w+) records/,
      ([v = '', o = ''], at) => t('say.several', at.lang, { object: objectName(o, at), v }),
    ],
    ...words.format,
  ],
  DV021: bound('above'),
  DV022: bound('below'),
  DV023: [
    [/is now used by another record$/, say('say.takenBySome')],
    [/^'([^]*)' is now used by ([^]+)$/, say('say.taken', 'v', 'name')],
    [/^/, say('say.takenBySome')],
  ],
  DV024: [
    [/^an? (\w+) was deleted/, say('say.deletedTooSome')],
    [
      /^(\w+) ([^]+) was deleted too/,
      ([o = '', name = ''], at) =>
        t('say.deletedToo', at.lang, { name: `${objectName(o, at)} ${name}` }),
    ],
    [/^/, say('say.deletedTooSome')],
  ],
  DV025: always('say.under'),
  DV026: [
    [/^([^]+) was replaced by ([^]+) since$/, say('say.replacedSince', 'name', 'by')],
    ...always('say.replaced'),
  ],
  DV027: [
    [
      /waits for role (.+)$/,
      ([r = ''], at) => t('approval.waits', at.lang, { roles: roleNames(r, at) }),
    ],
    [/^/, say('say.waits')],
  ],
  DV031: [
    [
      /somebody else with role (.+)$/,
      ([r = ''], at) => t('say.second', at.lang, { roles: roleNames(r, at) }),
    ],
    [/^/, say('say.waits')],
  ],
  DV030: [
    [
      /^([^]*)$/,
      ([message = ''], at) =>
        ruleText(
          placeOf(at).fields.map((f) => f.pattern_message ?? {}),
          message,
          at.lang,
        ),
    ],
  ],
  DV029: [
    [
      /^([^]*)$/,
      ([message = ''], at) =>
        ruleText(
          [...(objectOf(at)?.checks ?? []), ...(objectOf(at)?.guards ?? [])].map((c) => c.message),
          message,
          at.lang,
        ),
    ],
  ],
  DV028: [
    [
      /^(?:([^]+) does not allow it: )?'(\w+)' must be (at least|above|at most|below) (\S+?)(?:, not (\S+)(?: \(now (.+)\))?)?$/,
      ([name = '', f = '', rule = '', n = '', is, was], at) => {
        const to = placeOf(at).fields.at(-1)?.to;
        const def =
          (name ? at.objects.find((o) => o.name === to) : objectOf(at)) ??
          at.objects.find((o) => o.fields.some((x) => x.name === f && (x.rollup ?? x.computed)));
        const key = { 'at least': 'min', above: 'above', 'at most': 'max', below: 'below' }[rule];
        const field = fieldName(f, def, at);
        const limit = t(`error.${key as 'min'}`, at.lang, { n });
        // Without a name it is a value of the record itself.
        const said = name
          ? t('say.limit', at.lang, { name, field, rule: limit })
          : `${field}: ${limit}`;
        if (!is || !was) return said;
        const num = (v: string) => numberName(v, at.lang);
        return `${said} ${t('say.limitNow', at.lang, { was: num(was), is: num(is) })}`;
      },
    ],
    [
      /^([^]+?) does not allow it: ([^]+)$/,
      ([name = '', message = ''], at) =>
        t('say.ruleThere', at.lang, {
          name,
          rule: ruleText(
            at.objects.flatMap((o) => o.checks ?? []).map((c) => c.message),
            message,
            at.lang,
          ),
        }),
    ],
    [/^a value worked out/, say('say.notAllowed')],
    [/^/, say('say.limitSome')],
  ],
  DA001: words.again,
  DA002: [
    [/^no permission/, say('say.refused')],
    // Hidden from the person or not there at all: the same words.
    [/^unknown field '/, say('say.noField')],
    ...words.again,
  ],
  DA003: words.gone,
  DA004: always('say.changed'),
  DA005: words.again,
  DA006: words.gone,
  DA007: words.again,
  DA011: words.required,
  DA012: words.linkGone,
  DA013: [
    [/^file is (.+), the limit is (.+)$/, say('say.fileSize', 'size', 'max')],
    [/^'([^]*)' \([^)]*\) is not accepted/, say('say.fileKind', 'name')],
    [/^takes one file/, say('say.oneFile')],
    [/^/, say('say.notAllowed')],
  ],
  DA014: [
    [
      /^values of '(.+)' are already used together$/,
      ([names = ''], at) =>
        t('say.uniqueTogether', at.lang, {
          fields: names
            .split(', ')
            .map((n) => fieldName(n, objectOf(at), at))
            .join(', '),
        }),
    ],
    ...always('say.unique'),
  ],
  DA015: words.format,
  DA016: [
    [
      /^no rate for (\w+) on (\S+) \((.+)\); rates are in/,
      ([currency = '', day = '', record = ''], at) =>
        t('money.noRate', at.lang, { currency, day: dayName(day, at.lang), record }),
    ],
    ...words.again,
  ],
  DA017: [roles, [/^/, say('say.fixed')]],
  DA018: [
    [/^replaced by a corrected record/, say('say.replaced')],
    [/^replaced by ([^]+)$/, say('say.replacedBy', 'name')],
    [/^/, say('say.replaced')],
  ],
  DA019: [
    [
      /^locked in state '(.*)'$/,
      ([value = ''], at) => {
        const s = stateOf(value, at);
        return s ? t('say.locked', at.lang, s) : t('say.lockedNow', at.lang);
      },
    ],
    [
      /^locked with (\w+) ([^]+?)(?: in state '([^']*)')?$/,
      ([object = '', name = '', state], at) =>
        // Of one the reader does not see, the server says "a job".
        t('say.lockedWith', at.lang, {
          name: object === 'a' ? objectName(name, at) : `${objectName(object, at)} ${name}`,
          state:
            state === undefined
              ? ''
              : ` (${stateOf(state, { ...at, target: object })?.state ?? state})`,
        }),
    ],
    [
      /^its (\w+) ([^]+) is locked in state '([^']*)'$/,
      ([object = '', name = '', state = ''], at) =>
        t('say.partLocked', at.lang, {
          name: `${objectName(object, at)} ${name}`,
          state: stateOf(state, { ...at, target: object })?.state ?? state,
        }),
    ],
    [/^a part of it/, say('say.aPartLocked')],
    [/^/, say('say.lockedNow')],
  ],
  DA020: always('say.madeBefore'),
  DA025: [
    [
      /^needed by (\d+) (\w+): ([^]+)$/,
      ([n = '', object = '', names = ''], at) =>
        t('say.neededBy', at.lang, { n, object: objectName(object, at), names }),
    ],
    [/^/, say('say.needed')],
  ],
  DA021: [
    [/changed after the import/, say('say.changed')],
    [/^/, say('say.takenBack')],
  ],
  DA022: always('say.tooManyRows'),
  DA023: always('say.notAllowed'),
  DA024: always('say.codeTooFine'),
  IM001: [[/^no field '([^]*)' in /, say('say.column', 'v')], ...always('say.columnSkip')],
  IM002: always('say.columnSkip'),
  IM003: [
    noOption,
    [/^the text was cut/, say('say.cut')],
    [/^'([^]*)' may be (\S+) or (\S+)$/, say('say.either', 'v', 'a', 'b')],
    [/^'([^]*)' is not a whole/, say('say.whole', 'v')],
    [/^'([^]*)' is not a number/, say('say.number', 'v')],
    [/^'([^]*)' is not /, say('say.unread', 'v')],
    ...words.format,
  ],
  IM004: [
    [
      /^no (\w+) '([^]*)'$/,
      ([o = '', v = ''], at) => t('say.noSuch', at.lang, { object: objectName(o, at), v }),
    ],
    ...words.linkGone,
  ],
  IM005: [
    [
      /^\d+ (\w+) records are called '([^]*)'$/,
      ([o = '', v = ''], at) => t('say.several', at.lang, { object: objectName(o, at), v }),
    ],
    ...words.format,
  ],
  IM006: [
    [/file is empty/, say('say.emptyFile')],
    [/^column '([^]*?)' repeats/, say('say.columnTwice', 'v')],
    [/cell\(s\)/, say('say.cells')],
    [/^/, say('say.badFile')],
  ],
  IM007: always('say.badKey'),
  IM008: [
    [/password/, say('say.password')],
    [/macros/, say('say.macros')],
    [/linked to other files/, say('say.linked')],
    [/formula/, say('say.formula')],
    [/holds the error/, say('say.cellError')],
    [/^/, say('say.badFile')],
  ],
  PE001: [roles, ...words.refused],
  PE002: words.refused,
  PE003: words.refused,
  PE004: always('say.outside'),
  QL001: words.filter,
  QL002: words.filter,
  QL003: words.filter,
  QL004: words.filter,
  QL005: words.filter,
  QL006: words.filter,
  QL007: words.filter,
  AU001: always('say.signedOut'),
  AU002: always('say.signIn'),
  AU003: words.again,
  AU004: always('people.error.AU004'),
  AU005: words.refused,
  AU006: words.refused,
  AU007: words.wait,
  AU008: words.off,
  AU009: always('say.provider'),
  AU010: always('say.noAccount'),
  AU011: words.again,
  AU012: words.refused,
  AU013: words.again,
  AU014: words.refused,
  AU015: always('say.codeNeeded'),
  AU016: words.code,
  AU017: always('say.setUpStep'),
  AU018: words.refused,
  AP001: [
    [/^sign out and in again/, say('say.signAgain')],
    [/^'\w+' is an attachment/, say('say.upload')],
    ...words.again,
  ],
  AP002: words.again,
  AP003: words.again,
  AP004: words.wait,
  AP005: always('say.demo'),
  AP006: always('say.tooLarge'),
  AP007: always('say.form'),
  AP008: words.wait,
  AP500: words.server,
  AP501: words.server,
  AP009: words.wait,
  AP010: words.again,
  AP011: words.server,
  AP504: always('say.tookLong'),
  AP502: always('say.otherServer'),
  AP503: always('say.unreachable'),
  AP507: always('say.noRoom'),
  PL001: always('say.anAddress'),
  PL002: [[/'([^]*)' exists$/, say('say.nameTaken', 'v')], ...words.already],
  PL003: always('say.nobody'),
  PL004: always('say.nobody'),
  PL005: words.again,
  PL006: words.gone,
  PL007: words.refused,
  PL008: words.format,
  PL009: words.already,
  PL010: words.server,
  PL011: words.format,
  PL012: words.gone,
  PL013: [[/'([^]*)' exists$/, say('say.nameTaken', 'v')], ...words.already],
  PL014: words.format,
  PL015: words.gone,
  PL016: always('say.onlyAuthor'),
  PL017: [[/^@?(.+) cannot read/, say('say.cannotRead', 'who')], ...words.refused],
  PL018: words.off,
  PL019: [[/^(.+) cannot read/, say('say.cannotRead', 'who')], ...words.refused],
  PL020: words.gone,
  PL021: words.already,
  PL022: words.refused,
  PL023: words.again,
  PL024: words.gone,
  PL025: words.already,
  PL026: always('say.stale'),
  PL027: always('say.nobody'),
  PL028: words.format,
  PL029: words.refused,
  PL030: words.refused,
  PL031: words.off,
  PL032: words.gone,
  PL033: always('say.nobody'),
  PL034: words.format,
  PL035: words.tooMany,
  PL036: words.gone,
  PL037: typed,
  PL038: typed,
  PL039: words.tooMany,
  PL040: words.gone,
  PL041: typed,
  PL042: [[/sends no email/, say('say.noMail')], ...typed],
  PL043: always('say.sent'),
  PL044: words.off,
  PL045: words.again,
  PL046: words.again,
  PL047: words.already,
  PL048: words.gone,
  PL049: words.refused,
  PL050: words.again,
  PL051: words.format,
  PL052: words.gone,
  HTTP: words.again,
  UI001: words.again,
};

/** Longest message or title that is looked into. */
const LONGEST = 1000;

const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(s);
const dayName = (day: string, lang: Lang) =>
  new Date(day).toLocaleDateString(LOCALES[lang], { dateStyle: 'medium', timeZone: 'UTC' });

/** Codes the table knows; a test of the CLI holds them against the platform's own lists. */
export const saidCodes = (): string[] => Object.keys(RULES);

/** One problem in words, without saying where; a hook's own message stays as it is. */
export function sayIssue(i: Problem, lang: Lang, spec: Spec = []): string {
  const at: At = { lang, ...parts(spec), target: i.target };
  // A long value of somebody else must not keep the page busy.
  const message = i.message.slice(0, LONGEST);
  for (const [when, words] of RULES[i.code] ?? []) {
    const m = when.exec(message);
    if (m) return words(m.slice(1), at);
  }
  return i.message;
}

/** The field and row a problem is about, as `Items, row 1, Quantity`; '' for the whole record. */
export function sayPlace(target: string, lang: Lang, spec: Spec): string {
  const { fields, row } = placeOf({ lang, ...parts(spec), target });
  const [f, sub] = fields.map((x) => label(x.label, lang));
  return [f, row === undefined ? undefined : t('error.row', lang, { n: row }), sub]
    .filter(Boolean)
    .join(', ');
}

/** Problems that name their field themselves. */
const NAMED = new Set(['DV015', 'DV016', 'DV017', 'DV027', 'DV031', 'PE001']);

export function sayIssueAt(i: Problem, lang: Lang, spec: Spec = []): string {
  const where = NAMED.has(i.code) ? '' : sayPlace(i.target, lang, spec);
  const said = sayIssue(i, lang, spec);
  return where ? `${where}: ${said}` : said;
}

/** `DV004 'qty' is 0, min 1` at a field → `At least 1.` */
export function sayError(error: string, lang: Lang, spec: Spec = [], target = ''): string {
  const m = /^([A-Z]{2}\d{3}|HTTP) ([^]*)$/.exec(error);
  return m ? sayIssue({ target, code: m[1]!, message: m[2]! }, lang, spec) : error;
}

/** A line of a box: `order.lines[0].qty DV001 …` → `Items, row 1, Quantity: …`. */
export function sayErrorLine(line: string, spec: Spec, lang: Lang): string {
  const m = /^(\S+) ([A-Z]{2}\d{3}|HTTP) ([^]*)$/.exec(line);
  // `ErrorState` has words and a link of its own for a missing exchange rate.
  if (!m || m[2] === 'DA016') return line;
  return sayIssueAt({ target: m[1]!, code: m[2]!, message: m[3]! }, lang, spec);
}

/** Whatever went wrong, as the lines of an `ErrorState`. */
export function sayProblems(e: unknown, lang: Lang, spec: Spec = []): string[] {
  // Not from the server: a fault of the page itself, which only its console can explain.
  if (!(e instanceof SourceError)) return [t('say.again', lang)];
  if (e.issues.some((i) => i.code === NOT_KEPT)) return [NOT_KEPT];
  if (e.unreachable) return [t('say.unreachable', lang)];
  if (e.status === 507) return [t('say.noRoom', lang)];
  if (e.status >= 500 || !e.issues.length)
    return [t(e.status >= 500 ? 'say.server' : 'say.again', lang)];
  return [...new Set(e.lines().map((l) => sayErrorLine(l, spec, lang)))];
}

/** The same in one line, for a notice. */
export function sayProblem(e: unknown, lang: Lang, spec: Spec = []): string {
  if (e instanceof SourceError && e.issues.some((i) => i.code === NOT_KEPT))
    return t('offline.notKept', lang);
  if (e instanceof SourceError && e.issues[0]?.code === 'DA016')
    return sayIssue(e.issues[0], lang, spec);
  return sayProblems(e, lang, spec).join(' ');
}

/** The titles the platform itself gives notifications; what a hook wrote stays. */
const NOTICES: [RegExp, (g: string[], lang: Lang) => string][] = [
  [
    /^([^]+?) assigned ([^]+) to you(?: \(due (\S+)\))?$/,
    ([who = '', what = '', due], lang) =>
      t('notice.assigned', lang, { who: someone(who, lang), what }) + dueText(due, lang),
  ],
  [
    /^Overdue: ([^]+?)(?: \(due (\S+)\))?$/,
    ([what = '', due], lang) => t('notice.overdue', lang, { what }) + dueText(due, lang),
  ],
  [
    /^([^]+?) mentioned you on ([^]+)$/,
    ([who = '', what = ''], lang) => t('notice.mentioned', lang, { who: someone(who, lang), what }),
  ],
  [
    /^Repeated: ([^]+?)( \(the last one\))?$/,
    ([what = '', last], lang) =>
      t('notice.repeated', lang, { what }) + (last ? ` (${t('notice.last', lang)})` : ''),
  ],
];
/** How the server names what an agent proposes. */
const PROPOSED: Record<string, MessageKey> = {
  'a new': 'notice.p.insert',
  'a change to': 'notice.p.update',
  'a transition of': 'notice.p.transition',
  'a correction of': 'notice.p.amend',
  'a comment on': 'notice.p.comment',
  'an email with': 'notice.p.send',
};
const someone = (who: string, lang: Lang) => (who === 'Someone' ? t('notice.someone', lang) : who);
const dueText = (day: string | undefined, lang: Lang) =>
  day ? ` (${t('notice.due', lang, { day: dayName(day, lang) })})` : '';

export function sayNotice(title: string, lang: Lang, spec: Spec = []): string {
  if (title.length > LONGEST) return title;
  const not = /^Not repeated on (\S+): ([^]*)$/.exec(title);
  if (not)
    return t('notice.notRepeated', lang, {
      day: dayName(not[1]!, lang),
      why: sayStored(not[2]!, lang, spec),
    });
  const asks = /^([^]+?) proposes (an? (?:new|\w+ \w+)) ([^]+)$/.exec(title);
  const verb = asks && PROPOSED[asks[2]!];
  if (verb)
    return t('notice.proposes', lang, {
      who: asks[1] === 'An agent' ? t('notice.agent', lang) : asks[1]!,
      what: t(verb, lang, {
        what:
          verb === 'notice.p.insert'
            ? objectName(asks[3]!, { lang, ...parts(spec), target: '' })
            : asks[3]!,
      }),
    });
  for (const [when, words] of NOTICES) {
    const m = when.exec(title);
    if (m) return words(m.slice(1), lang);
  }
  return title;
}

/** Problems the server stored as text, one a line, with or without their place. */
export const sayStored = (text: string, lang: Lang, spec: Spec = []): string =>
  text
    .split(/\n|; (?=\S+ [A-Z]{2}\d{3} )/)
    .filter((l) => !/^\s+hint: /.test(l))
    .map((l) => sayError(sayErrorLine(l, spec, lang), lang, spec))
    .join(' ');

/** What is said when nothing better is known; it speaks of a page. */
export const sayAgain = (lang: Lang): string => t('say.again', lang);
