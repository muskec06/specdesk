// SPDX-License-Identifier: AGPL-3.0-or-later
import { zoneProblem } from './zone.js';
import { ICON_NAMES } from './icons.js';
import { TONES } from './tone.js';
import {
  THEME_DENSITIES,
  THEME_FONTS,
  THEME_NEUTRALS,
  THEME_RADII,
  THEME_SIDEBARS,
} from './theme.js';
import { z } from 'zod';
import { emailSchema } from './emails.js';
import { keepSchema } from './keep.js';
import { SIGNAL_TYPES } from './signals.js';
import { NAME_MAX, NAME_RE } from './util.js';

export const FIELD_TYPES = [
  'text',
  'longtext',
  'int',
  'decimal',
  'money',
  'bool',
  'date',
  'datetime',
  'select',
  'multiselect',
  'link',
  'table',
  'attachment',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** How a text or a record is drawn for a camera or a scanner (D-312). */
export const CODES_DRAWN = ['qr', 'code128'] as const;
export type CodeKind = (typeof CODES_DRAWN)[number];
export const TEXT_FORMATS = ['email', 'phone', 'url'] as const;

export const OPERATIONS = ['read', 'create', 'update', 'delete'] as const;
export type Operation = (typeof OPERATIONS)[number];

/** Field names the platform adds to every record (or child row). */
export const RESERVED_FIELD_NAMES = [
  'id',
  'tenant_id',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
  'deleted_at',
  'version',
  'parent_id',
  'idx',
  'record_name',
] as const;
/** List query parameters: `?q=…` could not also filter a field with that name. */
export const LIST_PARAMS = ['q', 'sort', 'limit', 'offset'] as const;
/** Object names starting with this prefix belong to the platform. */
export const RESERVED_OBJECT_PREFIX = 'sd_';
/** Platform objects a link may point to (`to: user`); apps cannot define them. */
export const BUILTIN_OBJECTS = ['user', 'tenant'] as const;

const name = z.string().regex(NAME_RE).max(NAME_MAX);
const label = z.union([
  z.string().min(1),
  z.record(z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/), z.string().min(1)),
]);
/** A field, or one behind links (`course.name`, D-285). */
const farName = z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/);
const dateValue = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const datetimeValue = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/);

/** Roles a field is limited to (D-196). */
const fieldRoles = z.array(name).min(1).optional();

const base = {
  label: label.optional(),
  description: z.string().optional(),
  required: z.boolean().optional(),
  readonly: z.boolean().optional(),
  hidden: z.boolean().optional(),
  read: fieldRoles,
  write: fieldRoles,
  unique: z.boolean().optional(),
  index: z.boolean().optional(),
  computed: z.string().min(1).optional(),
  fetch: z
    .string()
    .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,2}$/)
    .optional(),
  /** The copy follows its source (D-284); without it, it stays as it was. */
  live: z.boolean().optional(),
  /** The copy is taken again when its link leads elsewhere, not when the source changes. */
  refetch: z.boolean().optional(),
  renamed_from: name.optional(),
  /** Tells something about a person: found, taken out and erased on request (faz-26/03). */
  personal: z.boolean().optional(),
  /** `false`: a copy starts without it, as a measured value or a note about one day (faz-42/04a). */
  copy: z.boolean().optional(),
  /** An app component that shows the value (components/<name>.ts, faz-12/04b). */
  widget: name.optional(),
};
/** min/max are inclusive, gt/lt exclusive (faz-10/04). */
const numRange = {
  min: z.number().optional(),
  max: z.number().optional(),
  gt: z.number().optional(),
  lt: z.number().optional(),
};
/** Counts or sums the records of another object that link here (D-279). */
const over = {
  sum: z
    .string()
    .regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/)
    .optional(),
  via: name.optional(),
  where: z.string().min(1).optional(),
};
/** Values sample data takes in turn (`serve --demo`, `render`); never a default. */
const sampleText = z.array(z.string().min(1)).min(1).optional();
const sampleNumber = z.array(z.number()).min(1).optional();

/** A default that is worked out (D-382): `= lent_on + 14`. */
const formula = z.string().regex(/^=/);

const option = z.union([
  z.string().min(1),
  z.strictObject({
    value: z.string().min(1),
    label: label.optional(),
    /** Meaning of its color (D-203); default from common words and the workflow. */
    tone: z.enum(TONES).optional(),
  }),
]);

export const FIELD_SCHEMAS = {
  text: z.strictObject({
    type: z.literal('text'),
    ...base,
    default: z.string().optional(),
    max_length: z.number().int().min(1).optional(),
    /** What the whole text looks like (D-306), and the words that say so. */
    pattern: z.string().min(1).max(500).optional(),
    pattern_message: label.optional(),
    format: z.enum(TEXT_FORMATS).optional(),
    /** Drawn under the value on forms and prints (D-312). */
    code: z.enum(CODES_DRAWN).optional(),
    sample: sampleText,
  }),
  longtext: z.strictObject({
    type: z.literal('longtext'),
    ...base,
    default: z.string().optional(),
    sample: sampleText,
  }),
  int: z.strictObject({
    type: z.literal('int'),
    ...base,
    default: z.union([z.number().int(), formula]).optional(),
    min: z.number().int().optional(),
    max: z.number().int().optional(),
    gt: z.number().int().optional(),
    lt: z.number().int().optional(),
    count: name.optional(),
    ...over,
    sample: z.array(z.number().int()).min(1).optional(),
  }),
  decimal: z.strictObject({
    type: z.literal('decimal'),
    ...base,
    default: z.union([z.number(), formula]).optional(),
    ...numRange,
    precision: z.number().int().min(1).max(38).optional(),
    scale: z.number().int().min(0).max(38).optional(),
    /** Stored as the fraction (0.05), read and typed in percent (5%); D-414. */
    format: z.literal('percent').optional(),
    ...over,
    sample: sampleNumber,
  }),
  money: z.strictObject({
    type: z.literal('money'),
    ...base,
    default: z.union([z.number(), formula]).optional(),
    ...numRange,
    /** Of an object with `currency`: this amount is in the app's currency all the same. */
    currency: z.literal('app').optional(),
    ...over,
    sample: sampleNumber,
  }),
  bool: z.strictObject({ type: z.literal('bool'), ...base, default: z.boolean().optional() }),
  date: z.strictObject({
    type: z.literal('date'),
    ...base,
    default: z.union([z.literal('today'), dateValue, formula]).optional(),
  }),
  datetime: z.strictObject({
    type: z.literal('datetime'),
    ...base,
    default: z.union([z.literal('now'), datetimeValue, formula]).optional(),
  }),
  select: z.strictObject({
    type: z.literal('select'),
    ...base,
    default: z.string().optional(),
    options: z.array(option).min(1),
  }),
  /** Several of `options` (faz-20/04), kept in their order; no value and an empty list are one. */
  multiselect: z.strictObject({
    type: z.literal('multiselect'),
    label: base.label,
    description: base.description,
    required: base.required,
    readonly: base.readonly,
    hidden: base.hidden,
    personal: base.personal,
    copy: base.copy,
    read: base.read,
    write: base.write,
    fetch: base.fetch,
    live: base.live,
    refetch: base.refetch,
    renamed_from: base.renamed_from,
    widget: base.widget,
    default: z.array(z.string()).optional(),
    options: z.array(option).min(1),
  }),
  link: z.strictObject({
    type: z.literal('link'),
    ...base,
    to: name,
    /** Query-language filter on the target object; limits what the picker offers. */
    filter: z.string().optional(),
    /** The record is a part of that one: closed, deleted and restored with it (faz-45/01). */
    belongs: z.boolean().optional(),
  }),
  table: z.strictObject({
    type: z.literal('table'),
    label: base.label,
    description: base.description,
    required: base.required,
    readonly: base.readonly,
    hidden: base.hidden,
    personal: base.personal,
    copy: base.copy,
    read: base.read,
    write: base.write,
    renamed_from: base.renamed_from,
    fields: z.record(z.string(), z.unknown()),
  }),
  attachment: z.strictObject({
    type: z.literal('attachment'),
    ...base,
    accept: z.array(z.string().min(1)).optional(),
    max_size: z.union([z.string().min(1), z.number().int().positive()]).optional(),
    multiple: z.boolean().optional(),
  }),
} satisfies Record<FieldType, z.ZodObject>;

export type FieldInput = z.infer<(typeof FIELD_SCHEMAS)[FieldType]>;

/** Row rules a permission may carry; `own` = rows the current user created. */
export const PERMISSION_ONLY = ['own'] as const;

/** `all` or a list of operations. */
export const permissionOps = z.preprocess(
  (v) => (v === 'all' ? [...OPERATIONS] : v),
  z.array(z.enum(OPERATIONS)),
);

/** Map form of a permission: `{ ops: [read, update], only: own, where: status=open }` (D-195). */
export const permissionRuleSchema = z.strictObject({
  ops: permissionOps,
  only: z.enum(PERMISSION_ONLY).optional(),
  where: z.string().optional(),
});

export const HOOK_EVENTS = [
  'before_save',
  'after_save',
  'before_delete',
  'after_delete',
  'after_restore',
] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];
const hookName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);

/** One state or a list of states. */
const states = z.union([name, z.array(name).min(1)]);

/** A workflow transition (D-072): moves `field` from one of `from` to `to`. */
const notifySchema = z.strictObject({
  to: z.string().min(1),
  /** Text with {field} placeholders, or one for each language. */
  title: label,
});

/** Tells people so many days before or after a date of a record (D-252). */
export const reminderSchema = z.strictObject({
  /** A date or datetime field; its days are those of the app's clock. */
  date: name,
  before: z.number().int().min(0).max(730).optional(),
  after: z.number().int().min(0).max(730).optional(),
  /** Which records, as in a row rule: `status=active`. */
  where: z.string().optional(),
  notify: z.array(notifySchema).min(1),
});
export type ReminderInput = z.infer<typeof reminderSchema>;

/** How many people, or one of each role of the transition. */
const approvalNeed = z.union([z.number().int().min(1).max(10), z.literal('each')]);

export const transitionSchema = z.strictObject({
  from: states,
  to: name,
  label: label.optional(),
  /** Roles that may run it; omitted = roles that may update the object. */
  roles: z.array(name).optional(),
  /** Expression that must be true to run it. */
  if: z.string().min(1).optional(),
  /** Fields that must have a value (tables: a row) to run it. */
  require: z.array(z.string()).optional(),
  /** field → expression, written when it runs ($user, now() allowed). */
  set: z.record(z.string(), z.string().min(1)).optional(),
  hook: hookName.optional(),
  /** Who hears about it (D-076): a role, a link-to-user field or $creator. */
  notify: z.array(notifySchema).optional(),
  /** A print view with `send`: its window opens once the transition ran (faz-25/05). */
  send: name.optional(),
  /** It runs once so many people agreed (D-254); with `if`, only for some records. */
  approvals: z
    .union([approvalNeed, z.strictObject({ need: approvalNeed, if: z.string().optional() })])
    .optional(),
  /** People who may not run it (D-318): created_by, a link-to-user field, or whoever ran a transition. */
  not_by: z.array(name).min(1).optional(),
});
export type TransitionInput = z.infer<typeof transitionSchema>;

/** State machine on a select field (D-072). */
export const workflowSchema = z.strictObject({
  field: name,
  /** State of new records; omitted = the field default, else the first option. */
  initial: name.optional(),
  /** States with no way out; omitted = states without outgoing transitions. */
  final: z.array(name).optional(),
  /** States whose records nobody changes or deletes (D-253); transitions and corrections go on. */
  locked: z.array(name).min(1).optional(),
  transitions: z.record(name, transitionSchema),
  /**
   * A record that went on may be replaced by a corrected one (D-250): from which states
   * (omitted = the final ones) and by whom (omitted = roles that may create and update).
   */
  amend: z
    .strictObject({
      from: z.union([name, z.array(name).min(1)]).optional(),
      roles: z.array(name).min(1).optional(),
    })
    .optional(),
});
export type WorkflowInput = z.infer<typeof workflowSchema>;

/** A rule between the fields of a record (D-283), or about other records (faz-40/01b). */
export const checkSchema = z.strictObject({
  /** Expression that must be true: `ends_at >= starts_at`. */
  must: z.string().min(1).optional(),
  /** Or: there must be no other record of this object that meets `where`. */
  none: name.optional(),
  /** Its filter; `{customer}` is a value of the record that is saved. */
  where: z.string().min(1).optional(),
  /** Asked by these transitions only; else for a new record and when a value in `where` changes. */
  on: z.array(name).min(1).optional(),
  /** What the person reads when it is not. */
  message: label,
  /** Where the message stands; the first field of the formula when left out. */
  field: z.string().optional(),
});

export const objectSchema = z.strictObject({
  object: name,
  label: label.optional(),
  description: z.string().optional(),
  /** Shown in the menu and on the object's screens (D-203). */
  icon: z.enum(ICON_NAMES).optional(),
  naming: z.string().min(1).optional(),
  title_field: z.string().optional(),
  renamed_from: name.optional(),
  /**
   * Its amounts are in the currency a select `field` holds (D-248); reports convert them at the
   * rate of the day in `date` (default: the day the record was made).
   */
  currency: z.strictObject({ field: name, date: name.optional() }).optional(),
  fields: z.record(z.string(), z.unknown()),
  /** role → `all` | [ops] | { ops, only }; checked per role in load (keeps positions). */
  permissions: z.record(z.string(), z.unknown()).optional(),
  /** event → hook name(s): exports of hooks/<object>.ts or hooks/_shared.ts (D-064). */
  hooks: z
    .strictObject(
      Object.fromEntries(
        HOOK_EVENTS.map((e) => [e, z.union([hookName, z.array(hookName).min(1)]).optional()]),
      ) as Record<
        HookEvent,
        z.ZodOptional<z.ZodUnion<[typeof hookName, z.ZodArray<typeof hookName>]>>
      >,
    )
    .optional(),
  workflow: workflowSchema.optional(),
  /** Comments on records (faz-15/01a); on unless false. */
  comments: z.boolean().optional(),
  /** Records may come back on a rhythm a person sets (D-249). */
  repeat: z.boolean().optional(),
  /** Rules between its fields (D-283), each with the words that refuse a record. */
  checks: z.record(name, checkSchema).optional(),
  /** Fields no two records have the same values in, all together (D-306). */
  unique: z.array(z.array(name).min(1).max(8)).min(1).max(20).optional(),
  /** Notices from its dates (D-252), sent once a day. */
  reminders: z.record(name, reminderSchema).optional(),
  /** Emails to people outside, sent by themselves (D-277); an admin turns each on. */
  emails: z.record(name, emailSchema).optional(),
  /** How long records are kept (D-270); an admin turns it on. */
  keep: keepSchema.optional(),
  /** Fields `q=` searches (faz-16/01); default: record name, title and text fields. */
  search: z.array(z.string()).min(1).optional(),
});
export type ObjectInput = z.infer<typeof objectSchema>;

/** `extend: <object>` (D-125): more fields for an object defined elsewhere, and its permissions. */
export const extendSchema = z.strictObject({
  extend: name,
  fields: z.record(z.string(), z.unknown()).optional(),
  permissions: z.record(z.string(), z.unknown()).optional(),
});
export type ExtendInput = z.infer<typeof extendSchema>;

/** Values from outside that change often, kept without a table (D-322); SG001–SG005. */
export const signalSchema = z.strictObject({
  type: z.enum(SIGNAL_TYPES),
  label: label.optional(),
  description: z.string().optional(),
  /** Shown after a number: °C, km/h. */
  unit: z.string().min(1).max(20).optional(),
  /** Places shown of a decimal, always as many; what comes is kept as it is. */
  decimals: z.number().int().min(0).max(6).optional(),
  options: z.array(option).min(1).optional(),
  /** Each key is a record of this object; without it a short free text. */
  of: name.optional(),
  /** Roles; with `of` by default everybody who may read the object. */
  read: z.array(name).optional(),
  write: z.array(name).optional(),
  /** Older ones are shown as stale; default 1m, or three times `every`. */
  stale_after: z.union([z.string(), z.number()]).optional(),
  /** At most one value per key in that time; default 1s. */
  every: z.union([z.string(), z.number()]).optional(),
  /** Who is told when a value is past a limit, or when none comes (D-340); SG006. */
  alerts: z
    .array(
      z.strictObject({
        /** `>80`, or `>max_temperature`: a number field of its record (D-344); of a choice
         * or a yes/no: the value (D-345). */
        when: z.union([z.string(), z.boolean()]).optional(),
        /** No value for that long. */
        silent: z.union([z.string(), z.number()]).optional(),
        /** How long it has to last, and to be over; default 1m. */
        for: z.union([z.string(), z.number()]).optional(),
        /** How far back on the good side a number has to be before it is over. */
        back: z.number().positive().optional(),
        /** Roles, and fields of the record that link to a user. */
        to: z.union([z.string(), z.array(z.string()).min(1)]),
      }),
    )
    .min(1)
    .optional(),
  sample: z
    .array(z.union([z.string(), z.number(), z.boolean()]))
    .min(1)
    .optional(),
});
export type SignalInput = z.infer<typeof signalSchema>;

export const routeSchema = z.strictObject({
  /** `get` only reads, and the database sees to it; `post` may write. */
  method: z.enum(['get', 'post']),
  /** Who may call it. */
  roles: z.array(name).min(1),
  description: z.string().optional(),
  /** Fields: of the address for `get`, of the body for `post`. */
  takes: z.record(z.string(), z.unknown()).optional(),
  /** Fields of the answer; what the function gives beside them is an error. */
  gives: z.record(z.string(), z.unknown()).optional(),
  /** The answer is a list of such rows. */
  many: z.boolean().optional(),
  /** The function, when it has another name than the route. */
  hook: hookName.optional(),
  /** A function that runs before it, outside its transaction, and may ask the `servers` (D-422). */
  ask: hookName.optional(),
  /** How long all of it may take: 30s unless said, at most 5m; RT004. */
  timeout: z.string().optional(),
});
/** Another server the routes of the app may ask (D-422); what it may say is RT004. */
export const serverSchema = z.strictObject({
  /** Its address, http(s); `${NAME}` parts come from the environment. */
  url: z.string().min(1),
  /** Sent with each question; a key is `${NAME}`. */
  headers: z.record(z.string().regex(/^[A-Za-z0-9-]+$/), z.string()).optional(),
  /** How long one answer may take: 10s unless said, at most 60s. */
  timeout: z.string().optional(),
});
export type ServerInput = z.infer<typeof serverSchema>;
export type RouteInput = z.infer<typeof routeSchema>;

export const appSchema = z.strictObject({
  app: name,
  label: label.optional(),
  description: z.string().optional(),
  roles: z.array(name).optional(),
  /** What people read for a role, by its name (D-376). */
  role_labels: z.record(name, label).optional(),
  /** App packages (D-125): '<name>@<range>' or a relative path to a package folder. */
  use: z.array(z.string().min(1)).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  /** Other currencies records may use (D-248), and the object that holds their rates. */
  currencies: z
    .array(z.string().regex(/^[A-Z]{3}$/))
    .min(1)
    .optional(),
  rates: name.optional(),
  /** IANA name (D-240): `today`, days, months and hours are those of its clock. */
  timezone: z
    .string()
    .superRefine((v, ctx) => {
      const message = zoneProblem(v);
      if (message) ctx.addIssue({ code: 'custom', message });
    })
    .optional(),
  /** What its documents and reports are printed on; A4 without it (D-360). */
  paper: z.enum(['A4', 'Letter']).optional(),
  /** The app's languages, first = default (D-115); texts missing one get IN001 warnings. */
  languages: z
    .array(z.string().regex(/^[a-z]{2}$/))
    .min(1)
    .refine((a) => new Set(a).size === a.length, 'a language is listed twice')
    .optional(),
  /** Shown on print formats (D-111); logo: an image under the app's assets/. */
  company: z
    .strictObject({
      name: z.string().min(1),
      address: z.string().optional(),
      logo: z
        .string()
        .regex(/^assets\/(?!.*\.\.)[A-Za-z0-9_./-]+\.(png|jpe?g|svg|webp)$/)
        .optional(),
    })
    .optional(),
  /** App theme (faz-12/01): accent, neutral, radius, density, font and logo of the UI. */
  theme: z
    .strictObject({
      /** A preset (blue, indigo, violet, teal, green, orange, red, pink) or #rrggbb; TH001/TH002. */
      accent: z.string().min(1).optional(),
      neutral: z.enum(THEME_NEUTRALS).optional(),
      radius: z.enum(THEME_RADII).optional(),
      density: z.enum(THEME_DENSITIES).optional(),
      sidebar: z.enum(THEME_SIDEBARS).optional(),
      font: z.enum(THEME_FONTS).optional(),
      logo: z
        .string()
        .regex(/^assets\/(?!.*\.\.)[A-Za-z0-9_./-]+\.(png|jpe?g|svg|webp)$/)
        .optional(),
      /** The installed app's icon and the browser tab's: a square PNG (512 px) or SVG. */
      icon: z
        .string()
        .regex(/^assets\/(?!.*\.\.)[A-Za-z0-9_./-]+\.(png|svg)$/)
        .optional(),
      /** Logo for dark mode; without it the logo stands on a light plate there. */
      logo_dark: z
        .string()
        .regex(/^assets\/(?!.*\.\.)[A-Za-z0-9_./-]+\.(png|jpe?g|svg|webp)$/)
        .optional(),
    })
    .optional(),
  /**
   * Reading offline (faz-18/05): what a user opened stays in their browser for `days` (true = 7)
   * and can be read without a network. Off by default: the device then holds records.
   */
  offline: z
    .union([z.boolean(), z.strictObject({ days: z.number().int().min(1).max(30) })])
    .optional(),
  /**
   * Days a deleted record can be restored (faz-21/02a); then it and its files are removed.
   * Without it deleted records stay.
   */
  keep_deleted: z.number().int().min(1).max(3650).optional(),
  /** Scheduled hooks (D-078): exports of hooks/_jobs.ts or hooks/_shared.ts. */
  jobs: z
    .record(
      name,
      z.strictObject({
        cron: z.string().min(1),
        hook: hookName,
        label: label.optional(),
        /** Runs once per tenant (the only mode for now). */
        tenant: z.enum(['each']).optional(),
      }),
    )
    .optional(),
  /** Outgoing webhooks (faz-11/02): POST a signed JSON body when records change. */
  webhooks: z
    .record(
      name,
      z.strictObject({
        /** http(s) URL; `${NAME}` parts come from the environment. */
        url: z
          .string()
          .regex(/^(https?:\/\/[^\s/]+|\$\{[A-Z][A-Z0-9_]*\})\S*$/, 'use an http(s) URL'),
        /** `<object>.insert|update|delete|restore` or `<object>.<transition>`. */
        on: z.array(z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/)).min(1),
        /** Environment variable holding the signing secret. */
        secret_env: z
          .string()
          .regex(/^[A-Z][A-Z0-9_]*$/)
          .optional(),
      }),
    )
    .optional(),
  /** Forms for people without an account (faz-21/04a), at /f/<name>; FM001–FM004. */
  forms: z
    .record(
      name,
      z.strictObject({
        object: name,
        /** The role it writes as: may create this object and do nothing else. */
        role: name,
        label: label.optional(),
        /** Above the fields. */
        intro: label.optional(),
        /** After sending. */
        thanks: label.optional(),
        /** Fields asked, in order. */
        fields: z.array(name).min(1),
        /** Of those, the ones this form needs although the object does not. */
        required: z.array(name).min(1).optional(),
        /** What this form calls a field, for visitors: "Your name" for `from_name`. */
        labels: z.record(name, label).optional(),
        /** Link fields asked: which linked records a visitor may pick, and what of them they see. */
        offer: z
          .record(
            name,
            z.strictObject({ where: z.string().min(1).optional(), show: z.array(farName).min(1) }),
          )
          .optional(),
        /** Values every record sent here gets. */
        set: z
          .record(name, z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]))
          .optional(),
      }),
    )
    .optional(),
  signals: z.record(name, signalSchema).optional(),
  /** Addresses of its own (D-420), at /api/v1/_app/<name>: exports of hooks/_routes.ts; RT001–RT003. */
  routes: z.record(name, routeSchema).optional(),
  /** Other servers its routes may ask (D-422). */
  servers: z.record(name, serverSchema).optional(),
});
export type AppInput = z.infer<typeof appSchema>;

/** Hints for values whose schema is a union (zod reports those without detail). */
export const UNION_HINTS: Record<string, string> = {
  label: 'use text, or a language map like {en: Order, tr: Sipariş}',
  draft: 'a list of states, or a map: {states: [..], where: total[gt]=300}',
  options: "use text, or a map like {value: draft, label: Draft}; 'options' must be a list",
  default: 'use a value of the type (date: today, 2027-01-31; datetime: now), or "= lent_on + 14"',
};
