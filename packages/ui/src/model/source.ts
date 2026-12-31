// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SheetObject, SheetSpec } from './sheet-objects.js';
import type { Drafts } from './drafts.js';
import type { TitleWords } from './notice-title.js';
import type { PatchOp } from './object-editor.js';
import type {
  BrokenRule,
  StudioCheck,
  StudioFileText,
  StudioPlan,
  StudioWriteResult,
} from './studio.js';
import type {
  EmailRule,
  Field,
  I18nText,
  RepeatEvery,
  SpecModel,
  ThemeDef,
} from '@specdesk/spec/browser';
import type { Offline } from './keeping.js';

/** A record as the API returns it. */
export type DocLike = {
  id: string;
  record_name: string;
  version: number;
  [field: string]: unknown;
};

export interface ListPage {
  rows: DocLike[];
  total: number;
  limit: number;
  offset: number;
  /** Of a level of a tree: how many records stand under a row that has some. */
  children?: Record<string, number>;
  /** Rows of a tree that stand under themselves. */
  loops?: string[];
  /** The groups the rows stand in (`_group`): all records of each, and where this page begins. */
  groups?: {
    key: string | null;
    count: number;
    at: number;
    rows: number;
    totals?: Record<string, string | null>;
  }[];
  /** What `_totals` adds up to over all matching records, or why it does not. */
  totals?: Record<string, string | null>;
  totals_problem?: ApiIssue;
}

/** One error of the API error body (D-032). */
export interface ApiIssue {
  target: string;
  code: string;
  message: string;
  hint?: string;
  /** The same in words, in the language of the person (faz-39/02a). */
  text?: string;
}

export interface Member {
  id: string;
  email: string;
  full_name: string | null;
  /** false: deactivated (only with `members(true)`). */
  active?: boolean;
}

export interface Me {
  user: Member;
  tenant_id: string;
  tenant?: { id: string; name: string; logo?: string | null } | null;
  roles: string[];
  /** The server runs the studio and this user has its role (D-091). */
  studio?: boolean;
  /** The user has the admin role: the integrations screen (faz-11/03b). */
  admin?: boolean;
  /** The server sends email: reports can come by email (faz-21/03). */
  mail?: boolean;
  /** The second step of a password sign-in (faz-26/01); absent where there is none. */
  second_step?: { available: boolean; on: boolean; required?: boolean };
  /** The account page (faz-26/02): not in a demo or with an API key. */
  account?: boolean;
  /** The user's saved UI language (D-116); null or absent when none. */
  lang?: string | null;
}

/** An integration of the tenant with its live key, never the secret (faz-11/03b). */
export interface IntegrationItem {
  name: string;
  roles: string[];
  objects: { read?: string[]; write?: string[] } | null;
  /** Requests per minute; null = no limit. */
  rate_limit: number | null;
  /** Null when the integration has no live key (revoked). */
  key_id: string | null;
  expires_at: string | null;
  last_used_at: string | null;
  use_count: number;
}

type Codes = { data: { recovery_codes: string[] } };

/** An open session of the signed-in person. */
export interface OwnSession {
  id: string;
  /** Browser and system, e.g. `Firefox · Windows`. */
  device: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  /** Of another organisation. */
  tenant?: string;
  sso?: boolean;
  current?: boolean;
}

export interface AccountEvent {
  at: string;
  what:
    | 'signed_in'
    | 'refused_password'
    | 'refused_code'
    | 'password'
    | 'second_step_on'
    | 'second_step_off'
    | 'second_step_codes';
  device?: string;
  other?: boolean;
}

/** GET /_auth/account */
export interface AccountData {
  sessions: OwnSession[];
  events: AccountEvent[];
  password: boolean;
}

export interface SignInRules {
  new_device_mail: boolean;
  /** The server sends emails at all. */
  mail: boolean;
}

export interface AccountSource {
  get(): Promise<AccountData>;
  endSession(id: string): Promise<void>;
  endOthers(): Promise<void>;
  changePassword(password: string, next: string): Promise<void>;
  /** Of a person of the tenant; admins only. */
  signIns(personId: string): Promise<AccountEvent[]>;
  rules(): Promise<SignInRules>;
  setRules(newDeviceMail: boolean): Promise<void>;
}

export type PersonalPlace = 'record' | 'history' | 'comments' | 'messages' | 'proposals';

/** A record that names somebody (POST /_admin/personal/find). */
export interface PersonalHit {
  object: string;
  id: string;
  title: string;
  record_name: string;
  deleted: boolean;
  /** The id is of a proposal that made no record (yet). */
  proposal?: true;
  in: PersonalPlace[];
}

export interface PersonalFound {
  records: PersonalHit[];
  more: boolean;
  accounts: { id: string; email: string; full_name: string | null }[];
}

export interface PersonalRef {
  object: string;
  id: string;
  proposal?: true;
}

/** What was erased, or would be. */
export interface Erased {
  records: number;
  fields: number;
  history: number;
  comments: number;
  messages: number;
  notices: number;
  proposals: number;
  files: number;
  kept: { object: string; field: string }[];
}

/** A file with everything of the organisation (GET /_admin/take-out, faz-26/05b). */
export interface TakeOutFile {
  id: string;
  status: 'running' | 'ready' | 'failed';
  asked_at: string;
  expires_at: string | null;
  bytes: number | null;
  files: number | null;
  missing: number | null;
}
/** The password again before a change to who gets in (faz-26/05b). */
export interface ConfirmSource {
  asks(): Promise<{ password: boolean; code: boolean }>;
  give(given: { password: string; code?: string }): Promise<void>;
  /** Set by the app: asks the person; false when they closed it. */
  ask?: () => Promise<boolean>;
}
export interface TakeOutSource {
  state(): Promise<{ asks: { password: boolean; code: boolean }; file: TakeOutFile | null }>;
  ask(): Promise<void>;
  /** Where the browser fetches the file, once. */
  link(id: string, given: { password?: string; code?: string }): Promise<string>;
  remove(id: string): Promise<void>;
}

/** A keeping time of the spec and what would go now (GET /_admin/keeping, faz-26/04). */
export interface KeepingRule {
  object: string;
  keep: { after: string; for: string; then: 'erase' | 'delete'; where?: string };
  /** Sent back to turn it on. */
  rule: string;
  on: boolean;
  changed: boolean;
  due: number;
  linked: number;
  soon: number;
  rows: { id: string; title: string; date: string; deleted: boolean; linked: boolean }[];
}

/** An email of the spec that goes by itself (GET /_admin/emails, faz-28/01). */
export interface EmailRuleRow {
  object: string;
  rule: EmailRule;
  /** Sent back to turn it on. */
  key: string;
  on: boolean;
  changed: boolean;
  /** Fields it sends that some roles may not read. */
  hidden: string[];
  sent: number;
  failed: number;
  waiting: number;
}
export interface EmailRules {
  mail: boolean;
  rules: EmailRuleRow[];
}
export interface EmailRulesSource {
  list(): Promise<EmailRules>;
  set(object: string, name: string, on: boolean, key: string): Promise<EmailRules>;
}

/** What the nightly look at the history found (GET /_admin/history, D-352). */
export interface HistoryCheckState {
  checked_at: string;
  records: number;
  misfits: number;
  /** The oldest ones, at most 200. */
  found: {
    object: string;
    record_id: string;
    fault: 'changed' | 'gone' | 'added' | 'end';
    at: string | null;
  }[];
}

/** What is stored about somebody (faz-26/03); admins only. */
export interface PersonalSource {
  /** The marked fields per object. */
  fields(): Promise<{ object: string; fields: { field: string; row?: string }[] }[]>;
  find(q: string): Promise<PersonalFound>;
  takeOut(q: string, records: PersonalRef[]): Promise<unknown>;
  /** Without `again` (the words once more) it only tells what would go. */
  erase(q: string, records: PersonalRef[], again?: string): Promise<Erased>;
  keeping(): Promise<KeepingRule[]>;
  setKeeping(object: string, on: boolean, rule: string): Promise<KeepingRule[]>;
}

/** The person's own second step (GET /_auth/second-step). */
export interface SecondStepState {
  /** The server has a SECRET_KEY: people can turn it on. */
  available: boolean;
  on: boolean;
  since: string | null;
  recovery_codes: number;
  /** The organisation asks for it. */
  required?: boolean;
}

export interface SecondStepSource {
  state(): Promise<SecondStepState>;
  /** Starts the set-up; the secret is returned only here. */
  begin(password: string): Promise<{ secret: string; uri: string }>;
  /** Turns it on; returns the recovery codes, which are shown only here. */
  confirm(code: string): Promise<string[]>;
  renewCodes(password: string, code: string): Promise<string[]>;
  turnOff(password: string, code: string): Promise<void>;
  /** Roles that need it, `*` for everybody; admins only. */
  policy(): Promise<{ available: boolean; roles: string[] }>;
  setPolicy(roles: string[]): Promise<void>;
  /** Turns it off for somebody who lost their device; admins only. */
  reset(personId: string): Promise<void>;
}

/** A person of the tenant as its admins see them (GET /_admin/people, faz-20/02a). */
export interface PersonItem {
  id: string;
  email: string;
  full_name: string | null;
  roles: string[];
  status: 'invited' | 'active' | 'deactivated';
  last_seen_at: string | null;
  /** Has a second step at sign-in (faz-26/01). */
  second_step?: boolean;
  /** The live password link, without its secret. */
  link: { kind: 'invite' | 'reset'; expires_at: string } | null;
}

export interface PeopleData {
  people: PersonItem[];
  /** Roles that can be given. */
  roles: string[];
  /** false: only the identity provider signs people in, so there are no password links. */
  links: boolean;
}

/** A new password link: emailed, or its app path to hand over (told only here). */
export interface LinkResult {
  sent: boolean;
  path?: string;
  expires_at: string;
}

/** Whom a password link is for (POST /_auth/link). */
export interface LinkInfo {
  kind: 'invite' | 'reset';
  email: string;
  full_name: string | null;
}

/** Who may change (every right) and who may only read a new object's records. */
export interface ObjectAccess {
  change: string[];
  read: string[];
}

export interface PeopleSource {
  list(): Promise<PeopleData>;
  add(input: {
    email: string;
    full_name?: string;
    roles: string[];
    lang?: string;
  }): Promise<{ person: PersonItem; link?: LinkResult }>;
  update(id: string, next: { roles?: string[]; active?: boolean }): Promise<PersonItem>;
  link(id: string): Promise<LinkResult>;
  history(id: string): Promise<AuditEntry[]>;
}

/** A notification of the signed-in user (D-076). */
export interface NotificationItem {
  id: string;
  object: string;
  record_id: string | null;
  title: string;
  /** Of a title the app gives (D-370). */
  words?: TitleWords | null;
  /** App route of the record. */
  link: string | null;
  created_at: string;
  read_at: string | null;
}

export interface Session {
  token: string;
  user: Member;
  tenant: { id: string; name: string };
  roles: string[];
}

/** Demo mode of the server (D-123): roles with a one-click demo user, next data reset. */
/** A field asked; a link comes with the records to pick from (faz-28/03). */
export type AskedField = Field & {
  /** The fields of a linked record that are shown. */
  show?: Field[];
  choices?: { id: string; values: Record<string, unknown> }[];
};

/** A form for people without an account, as the server describes it (faz-21/04b). */
export interface PublicForm {
  name: string;
  label: I18nText;
  intro?: I18nText;
  thanks?: I18nText;
  fields: AskedField[];
  /** What its rules between fields say (D-283). */
  rules?: I18nText[];
  /** Name of the field people do not see: only programs fill it in. */
  trap: string;
  languages?: string[];
  /** Whose clock its dates and times are on; unset = UTC. */
  timezone?: string;
  /** Of the amounts a list shows. */
  currency?: string;
  /** For all files together, and for the number of files in one field. */
  limits?: { bytes: number; files: number };
}

/** App name and theme for the login page (GET /_brand, faz-12/01). */
export interface Brand {
  label: I18nText;
  theme?: ThemeDef;
  /** Sign-in with an OpenID Connect provider is on (faz-13/01). */
  sso?: { name: string };
  /** false: password sign-in is off. */
  password?: false;
  /** "Forgot password?" can email a link (faz-20/02a). */
  forgot?: true;
}

export interface DemoInfo {
  roles: string[];
  /** What the app calls them. */
  role_labels?: Record<string, I18nText>;
  resets_at: string | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  user_id: string | null;
  action:
    'insert' | 'update' | 'delete' | 'restore' | 'transition' | 'amend' | 'approval' | 'erase';
  /** Workflow transition name (action 'transition'). */
  transition?: string;
  names?: OldNames;
  changes: Changes;
}

/** Labels of a step and of options that the spec does not have any more (D-371). */
export interface OldNames {
  transition?: Record<string, string>;
  /** Field → value → label. */
  options?: Record<string, Record<string, Record<string, string>>>;
}

export interface NamedUser {
  id: string;
  email: string;
  name: string | null;
}

/** Somebody who runs transitions for another person on some days (faz-24/03c). */
/** A row of a report past its limit (GET /_watches, faz-31/07b). */
export interface WatchItem {
  id: string;
  object: string;
  view: string;
  /** Its place in the measures of the report. */
  measure: number;
  keys: (string | null)[];
  tone: 'warning' | 'danger';
  value: string;
  since: string;
  closed_at: string | null;
  muted_until: string | null;
  muted_by: NamedUser | null;
  /** The user is told of it, and so may silence it. */
  told: boolean;
}

export interface StandInItem {
  user: NamedUser;
  from: string;
  to: string;
}
export interface StandInItems {
  mine: StandInItem | null;
  for: StandInItem[];
}

/** Who approved a transition that needs several people (D-254). */
export interface ApprovalState {
  need: number;
  have: number;
  /** Roles still needed, when somebody of each one approves. */
  missing: string[];
  given: { user: NamedUser; at: string; for?: NamedUser }[];
  /** The user has approved. */
  mine: boolean;
}

/** A transition from the record's state (GET /<object>/<id>/_transitions). */
export interface TransitionItem {
  name: string;
  allowed: boolean;
  blockers: { code: string; message: string }[];
  /** People the user stands in for who could run it. */
  for?: NamedUser[];
  approvals?: ApprovalState;
}

/** A comment on a record (GET /<object>/<id>/_comments, faz-15/01a). */
export interface CommentItem {
  id: string;
  author: { id: string; email: string; name: string | null } | null;
  body: string;
  /** Emails of the mentioned members. */
  mentions: string[];
  created_at: string;
  edited_at: string | null;
  /** Written by the caller. */
  mine: boolean;
}

/** Someone asked to act on a record (GET /<object>/<id>/_assignments, faz-15/02a). */
export interface AssignmentItem {
  id: string;
  user: { id: string; email: string; name: string | null };
  /** User id of whoever assigned it. */
  assigned_by: string | null;
  /** YYYY-MM-DD or null. */
  due_date: string | null;
  created_at: string;
  done_at: string | null;
  /** Assigned to the caller. */
  mine: boolean;
}

/** One row of a table in the history: `was` alone when it went, `is` alone when it came. */
export interface LineChange {
  n: number;
  was?: Record<string, unknown>;
  is?: Record<string, unknown>;
}
/** Field → [old, new]; of a table the numbers of rows, and since faz-41/02b what changed in them. */
export type Changes = Record<
  string,
  [unknown, unknown] | [unknown, unknown, (LineChange | { more: number })[]]
>;

/** One thing that happened to a record (GET /<object>/<id>/_timeline, faz-15/03a). */
export interface TimelineEvent {
  id: string;
  at: string;
  kind:
    | 'create'
    | 'update'
    | 'delete'
    | 'restore'
    | 'transition'
    | 'amend'
    | 'approval'
    | 'erase'
    | 'comment'
    | 'assigned'
    | 'assignment_done'
    | 'unassigned'
    | 'sent'
    | 'proposed'
    | 'proposal_approved'
    | 'proposal_rejected';
  record_id: string;
  user: { id: string; email: string; name: string | null } | null;
  transition?: string;
  names?: OldNames;
  /** Who the user stood in for. */
  behalf_of?: NamedUser;
  /** The file of the import that did it, or that was taken back (faz-25/02b). */
  import?: string;
  /** Field → [old, new] (fields hidden in the spec are left out). */
  changes?: Changes;
  body?: string;
  assignee?: { id: string; email: string; name: string | null } | null;
  due_date?: string | null;
  /** To whom it went by email (kind 'sent', faz-25/05). */
  /** `rule`: an email of the spec that went by itself. */
  sending?: { to: string[]; file: string; status: 'queued' | 'sent' | 'failed'; rule?: string };
  /** The proposal (proposal kinds, faz-15/05b). */
  proposal?: {
    id: string;
    operation: ProposalItem['operation'];
    status: ProposalItem['status'];
    values: Record<string, unknown>;
    reason: string;
    note: string | null;
  };
}

/** A record on its way to somebody outside (POST /<object>/<id>/_send, faz-25/05). */
export interface MessageInput {
  view: string;
  to: string[];
  subject: string;
  text: string;
  lang: string;
  /** The version the person saw. */
  version: number;
}

/** What waits for the user (GET /_work, faz-17/03). */
export interface WorkItems {
  approvals?: {
    object: string;
    record_id: string;
    title: string;
    transition: string;
    for?: NamedUser[];
  }[];
  assignments: (AssignmentItem & { object: string; record_id: string; title: string })[];
  proposals: ProposalItem[];
  /** Numbers past their limit the user is told of. */
  watches?: WatchItem[];
  more: boolean;
}

/** Hits of one object in a search across the app (GET /_search, faz-16/02). */
export interface SearchGroupItem {
  object: string;
  total: number;
  hits: {
    id: string;
    title: string;
    record_name: string;
    match?: { field: string; text: string };
  }[];
}

/** A change an agent proposed (GET /_proposals, faz-15/05a). */
export interface ProposalItem {
  id: string;
  object: string;
  record_id: string | null;
  operation: 'insert' | 'update' | 'transition' | 'comment' | 'amend' | 'send';
  transition: string | null;
  base_version: number | null;
  values: Record<string, unknown>;
  reason: string;
  proposed_by: { id: string; email: string; name: string | null } | null;
  status: 'open' | 'approved' | 'rejected';
  decided_by: { id: string; email: string; name: string | null } | null;
  decided_at: string | null;
  note: string | null;
  result_id: string | null;
  created_at: string;
}

/** A page of events, newest first; `next` is the cursor of older ones. */
export interface TimelinePage {
  data: TimelineEvent[];
  next: string | null;
  /** The first entry that does not fit: somebody changed the history in the database itself. */
  tampered?: { fault: 'changed' | 'gone' | 'added' | 'end'; id: string | null; at: string | null };
}

/** A change someone made (GET /_live, faz-15/04a): ids only; refetch what shows it. */
export interface LiveChange {
  object: string;
  id: string;
  kind: 'record' | 'comment' | 'assignment' | 'proposal';
  /** insert, update, delete, restore, a transition name; add, edit, done, remove. */
  action: string;
  by: string | null;
}

/** What a live subscription reports (faz-15/04b). */
export interface LiveHandlers {
  change(e: LiveChange): void;
  /** The stream (re)connected: changes during a gap are not replayed, so refetch all. */
  open?(again: boolean): void;
  /** The stream broke; it is being opened again. */
  down?(): void;
  /** Values of signals (D-322), with `watch` only. */
  signal?(e: SignalNews): void;
}

/** The newest value of a key; `age` in ms when it was sent. */
export interface SignalValue {
  signal: string;
  key: string;
  value: string | number | boolean;
  at: string;
  age: number;
  stale: boolean;
}
export interface SignalNews {
  /** The first one of a stream: these are all there are, and the next ones while it says `more`. */
  all?: true;
  more?: true;
  values: SignalValue[];
  /** The reader may not see these any more, or they are not kept any more. */
  gone?: { signal: string; key: string }[];
}

/** Issue code, and the only error line, of what an offline device has no copy of (faz-19/01). */
export const NOT_KEPT = 'NOT_KEPT';

/** An API failure with every issue the server reported. */
export class SourceError extends Error {
  constructor(
    readonly status: number,
    readonly issues: ApiIssue[],
  ) {
    super(issues.map((i) => `${i.target} ${i.code} ${i.message}`).join('\n') || `HTTP ${status}`);
    this.name = 'SourceError';
  }

  /** No answer from the app: no network, or a proxy without a server behind it. */
  get unreachable(): boolean {
    // The app itself says 504 of a query that took too long: asking again would not help.
    if (this.issues[0]?.code === 'AP504') return false;
    return this.status === 0 || (this.status >= 502 && this.status <= 504);
  }

  /** `target CODE message` lines for error states. */
  lines(): string[] {
    if (this.issues.some((i) => i.code === NOT_KEPT)) return [NOT_KEPT];
    return this.issues.map((i) => `${i.target} ${i.code} ${i.message}`);
  }
}

/**
 * Follows `/_live` with EventSource. The browser retries a dropped stream by itself; a
 * stream it gives up on (closed, e.g. a failed reconnect) is opened again after 1 s, doubling
 * to 30 s. Every open after the first is reported, so screens refetch what they show.
 * With a URL function (a ticketed URL, faz-16/04b) every reconnect asks it for a new URL, so
 * the browser's own retry, which would reuse an expired ticket, is not used.
 */
export function liveStream(
  url: string | (() => Promise<string>),
  h: LiveHandlers,
  make: (url: string) => EventSource = (u) => new EventSource(u, { withCredentials: true }),
): () => void {
  let es: EventSource | undefined;
  let opened = false;
  let stopped = false;
  let delay = 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fresh = typeof url === 'function';
  const later = (): void => {
    if (stopped) return;
    timer = setTimeout(() => void connect(), delay);
    delay = Math.min(delay * 2, 30_000);
  };
  const connect = async (): Promise<void> => {
    let u: string;
    try {
      u = typeof url === 'string' ? url : await url();
    } catch {
      return later();
    }
    if (stopped) return;
    const s = make(u);
    es = s;
    s.onopen = () => {
      delay = 1000;
      h.open?.(opened);
      opened = true;
    };
    s.addEventListener('change', (m) => {
      try {
        h.change(JSON.parse((m as MessageEvent<string>).data) as LiveChange);
      } catch {
        // not a change: ignore
      }
    });
    if (h.signal)
      s.addEventListener('signal', (m) =>
        h.signal!(JSON.parse((m as MessageEvent<string>).data) as SignalNews),
      );
    s.onerror = () => {
      if (stopped) return;
      h.down?.();
      if (fresh) s.close();
      else if (s.readyState !== 2) return; // 2 = CLOSED; otherwise the browser retries
      later();
    };
  };
  void connect();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    es?.close();
  };
}

/** `?limit=..&before=..` for timeline pages ('' when neither is set). */
function pageQs(o: { limit?: number; before?: string }): string {
  const p = new URLSearchParams();
  if (o.limit !== undefined) p.set('limit', String(o.limit));
  if (o.before !== undefined) p.set('before', o.before);
  const q = p.toString();
  return q ? `?${q}` : '';
}

/** Where screens get data (D-042): HTTP in the browser, the record service in tests and CLI. */
/** The organisation's own details (faz-25/04); `logo` changes with the picture. */
export interface Organisation {
  name: string;
  /** Whether an admin filled them in. */
  filled: boolean;
  address: string | null;
  tax_no: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logo: string | null;
}
export type OrganisationText = Exclude<keyof Organisation, 'filled' | 'logo'>;

export interface DataSource {
  /** Name, address and contact for prints (GET /_organisation). */
  organisation?(): Promise<Organisation>;
  /** `query` is the list query language (D-031), e.g. `status=draft&sort=-order_date`. */
  list(object: string, query?: string): Promise<ListPage>;
  get(object: string, id: string): Promise<DocLike | undefined>;
  /** `key` (a UUID): the same one again gives the record it made, not a second one (D-256). */
  insert(object: string, input: Record<string, unknown>, key?: string): Promise<DocLike>;
  update(
    object: string,
    id: string,
    patch: Record<string, unknown> & { version: number },
  ): Promise<DocLike>;
  remove(object: string, id: string, version?: number): Promise<void>;
  /** One level of a tree view (faz-22/04): the records whose link `field` is `under`, or the top. */
  tree?(object: string, field: string, query: string, under?: string): Promise<ListPage>;
  /** Deleted records (faz-21/02b), with `deleted_at` and `deleted_by`; absent: no undo. */
  deleted?(object: string, query?: string): Promise<ListPage>;
  /** Brings a deleted record back; clashes are DV023 and DV024 issues. */
  restore?(object: string, id: string): Promise<DocLike>;
  /** Transitions from the record's state with the approvals given (D-254). */
  transitions?(object: string, id: string): Promise<TransitionItem[]>;
  /**
   * Runs a workflow transition (D-073); returns the saved record. One that needs more people
   * (D-254) leaves the record as it is and notes the approval.
   */
  transition(
    object: string,
    id: string,
    name: string,
    version: number,
    behalf?: string,
  ): Promise<DocLike>;
  /** What of a report is past its limit, then what is well again; absent: no such list. */
  watches?(object: string, view: string): Promise<WatchItem[]>;
  /** Nobody is told of it for some hours; null: be told again. */
  silenceWatch?(id: string, hours: number | null): Promise<unknown>;
  /** The alerts of a record's live values (D-345); null: none the user could know of. */
  silence?(object: string, id: string): Promise<SilenceItem | null>;
  setSilence?(object: string, id: string, hours: number | null): Promise<SilenceItem>;
  /** The alerts of signals without a record, key by key (D-357). */
  keySilences?(): Promise<KeySilenceItem[]>;
  setKeySilence?(signal: string, keys: string[], hours: number | null): Promise<KeySilenceItem>;
  /** Who stands in for the user and for whom they do; absent: no such setting. */
  standIn?(): Promise<StandInItems>;
  setStandIn?(input: { user: string; from: string; to: string }): Promise<StandInItems>;
  endStandIn?(): Promise<StandInItems>;
  /** Replaces a closed record with a corrected one (D-250); returns the new record. */
  amend?(object: string, id: string, version: number): Promise<DocLike>;
  history(object: string, id: string): Promise<AuditEntry[]>;
  /** Admins only; null before the first look. */
  historyCheck?(): Promise<HistoryCheckState | null>;
  /** Comments of a record, oldest first (faz-15/01b); absent: no comments panel. */
  comments?(object: string, id: string): Promise<CommentItem[]>;
  addComment?(object: string, id: string, body: string): Promise<CommentItem>;
  editComment?(object: string, id: string, comment: string, body: string): Promise<CommentItem>;
  deleteComment?(object: string, id: string, comment: string): Promise<void>;
  /** Assignments of a record, open first (faz-15/02b); absent: no assignees bar. */
  assignments?(object: string, id: string): Promise<AssignmentItem[]>;
  /** `user`: email or user id. */
  assign?(
    object: string,
    id: string,
    input: { user: string; due_date?: string | null },
  ): Promise<AssignmentItem>;
  updateAssignment?(
    object: string,
    id: string,
    assignment: string,
    patch: { due_date?: string | null; done?: true },
  ): Promise<AssignmentItem>;
  removeAssignment?(object: string, id: string, assignment: string): Promise<void>;
  /** Activity of a record, newest first (faz-15/03b); absent: the form shows the history. */
  timeline?(
    object: string,
    id: string,
    opts?: { limit?: number; before?: string },
  ): Promise<TimelinePage>;
  /** Live changes (faz-15/04b); returns a function that stops listening. Absent: no live. */
  live?(handlers: LiveHandlers, watch?: string): () => void;
  /** The newest values of signals (D-322), of these keys or of all; absent: nobody tells them. */
  signals?(watch: readonly { signal: string; key?: string }[]): Promise<SignalValue[]>;
  /** Search every readable object (faz-16/02); absent: the palette shows commands only. */
  search?(q: string, limit?: number): Promise<SearchGroupItem[]>;
  /** Open assignments and proposals to decide (faz-17/03); absent: no such screen. */
  work?(): Promise<WorkItems>;
  /** Proposals the user may read (faz-15/05b); absent: no proposals screen. */
  proposals?(q?: {
    object?: string;
    id?: string;
    status?: 'open' | 'approved' | 'rejected' | 'all';
  }): Promise<ProposalItem[]>;
  approveProposal?(id: string): Promise<ProposalItem>;
  rejectProposal?(id: string, note?: string): Promise<ProposalItem>;
  /** Recent activity of the object's records the user may read (the `activity` block). */
  activity?(object: string, opts?: { limit?: number; before?: string }): Promise<TimelinePage>;
  /** Records by id, for link titles (missing or hidden ids are left out). */
  lookup(object: string, ids: string[]): Promise<DocLike[]>;
  /** Active members, for pickers; with `all` also deactivated ones, for names on old records. */
  members(all?: boolean): Promise<Member[]>;
  /** The user's notifications, unread first (GET /_notifications). */
  notifications(opts?: { unread?: boolean; limit?: number }): Promise<NotificationItem[]>;
  unreadCount(): Promise<number>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
  me(): Promise<Me>;
  /** Counts and sums (GET /<object>/_aggregate, D-059); `query` as the API takes it. */
  aggregate(object: string, query: string): Promise<AggregateRow[]>;
  /** A report view computed by the server (GET /_reports/<object>/<view>, D-108); `query`: filters. */
  report?(object: string, view: string, query: string): Promise<ReportData>;
  /** The caller's reports by email (faz-21/03); only with `me.mail`. */
  reportMails?(): Promise<ReportMailItem[]>;
  saveReportMail?(input: ReportMailInput): Promise<ReportMailItem>;
  removeReportMail?(id: string): Promise<void>;
  /** The user's calendar addresses for other programs (faz-24/05); absent: not offered. */
  calendars?(): Promise<CalendarAddress[]>;
  /** `path` holds the key and is given only this once. */
  addCalendar?(input: {
    object: string;
    view: string;
    query: string;
  }): Promise<CalendarAddress & { path: string }>;
  removeCalendar?(id: string): Promise<void>;
  /** The records of an object that come back (faz-23/03), soonest first. */
  repeats?(object: string): Promise<RepeatItem[]>;
  repeat?(object: string, id: string): Promise<RepeatItem | null>;
  setRepeat?(object: string, id: string, input: RepeatInput): Promise<RepeatItem>;
  endRepeat?(object: string, id: string): Promise<void>;
  /** The caller's saved filters of an object and the shared ones (D-053). */
  filters(object: string): Promise<SavedFilter[]>;
  saveFilter(input: SavedFilterInput): Promise<SavedFilter>;
  updateFilter(id: string, patch: Partial<Omit<SavedFilterInput, 'object'>>): Promise<SavedFilter>;
  deleteFilter(id: string): Promise<void>;
  /** Makes a filter the caller's default list view (faz-16/03a); absent: no defaults. */
  setDefaultFilter?(id: string): Promise<SavedFilter>;
  clearDefaultFilter?(object: string): Promise<void>;
}

export interface CalendarAddress {
  id: string;
  object: string;
  view: string;
  query: string;
  created_at: string;
  /** To the hour; null: no program asked for it yet. */
  last_read_at: string | null;
}

export interface ReportMailInput {
  object: string;
  view: string;
  query: string;
  every: 'day' | 'week' | 'month';
  skip_empty: boolean;
  /** With the report as a file (faz-25/01b). */
  attach?: boolean;
  /** Which file; Excel when not given (faz-36/05). */
  format?: 'xlsx' | 'pdf';
}
export interface ReportMailItem extends ReportMailInput {
  id: string;
  next_run_at: string;
  last_sent_at: string | null;
  problem: string | null;
}

/** How a record comes back (faz-23/03); days are YYYY-MM-DD. */
export interface SilenceItem {
  muted_until: string | null;
  muted_by: NamedUser | null;
  /** The user is told of them, and so may silence them. */
  told: boolean;
}

export interface KeySilenceItem {
  signal: string;
  told: boolean;
  silenced: { key: string; muted_until: string; muted_by: NamedUser | null }[];
}

export interface RepeatInput {
  every: RepeatEvery;
  step: number;
  next_on: string;
  ends_on: string | null;
  /** Fields that start empty. */
  skip: string[];
}

export interface RepeatItem extends RepeatInput {
  id: string;
  object: string;
  record_id: string;
  title: string;
  /** The first day of the rhythm: Jan 31 still counts after Feb 28. */
  starts_on: string;
  by: { id: string; name: string };
  last_id: string | null;
  problem: string | null;
}

/** A computed report (core `ReportResult`): rows of group keys and measure values. */
export interface ReportData {
  object: string;
  view: string;
  /** The filter applied (view filter with runtime filters on top). */
  filter: string;
  rows: { keys: (string | null)[]; values: (number | string | null)[] }[];
  totals?: (number | string | null)[];
  /** With `running` or `before` (D-297): the days it covers; the ends are not included. */
  span?: { field: string; from: string; until: string; to: string };
  /** With `columns` (D-295): the measures per row (keys without the column's) and per column. */
  cross?: { column: number; rows: ReportData['rows']; columns: ReportData['rows'] };
  truncated: boolean;
}

/** One group of an aggregate: count as a number, sums and averages as decimal text. */
export interface AggregateRow {
  key: string | null;
  /** With `_points=`: the name of the record; `key` is its id. */
  title?: string;
  /** With `_across=`: the keys of both groups. */
  keys?: (string | null)[];
  /** With `_top=`: all groups after the first ones together. */
  others?: true;
  /** With `_stack=`: the part; the small ones are one row (`rest`). */
  stack?: string | null;
  rest?: true;
  values: (number | string | null)[];
}

/** One column of a saved view (faz-16/03a). */
export interface ViewColumn {
  field: string;
  /** Pixels; absent = automatic. */
  width?: number;
}

/** A saved list filter (GET /_views/filters). */
export interface SavedFilter {
  id: string;
  object: string;
  name: string;
  /** List query without paging. */
  query: string;
  shared: boolean;
  /** Saved by the caller: only those can be changed or deleted. */
  mine: boolean;
  /** A view (faz-16/03a): columns in order; absent = the spec view's columns. */
  columns?: ViewColumn[];
  density?: 'comfortable' | 'compact';
  /** The caller's default for the object's list. */
  default?: boolean;
  /** Columns the spec no longer has. */
  dropped?: string[];
}

export interface SavedFilterInput {
  object: string;
  name: string;
  query: string;
  shared?: boolean;
  /** null clears them. */
  columns?: ViewColumn[] | null;
  density?: 'comfortable' | 'compact' | null;
}

/** One problem of a CSV import (core `ImportIssue`). */
export interface ImportIssue {
  /** CSV line of the row (1 = header). */
  line: number;
  /** Field name, column header or `row`. */
  target: string;
  code: string;
  message: string;
}

/** What people chose for the columns and cells of a file (faz-25/02a). */
export interface ImportChoices {
  /** Column header → field; null leaves it out. */
  columns?: Record<string, string | null>;
  /** Field → text of a cell → option. */
  values?: Record<string, Record<string, string>>;
}

const base64 = (file: Blob): Promise<string> =>
  new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).replace(/^[^,]*,/, ''));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(file);
  });

export interface ImportEntry {
  id: string;
  file: string;
  inserted: number;
  updated: number;
  at: string;
  by: { id: string; name: string } | null;
  undone_at: string | null;
  undone_by: { id: string; name: string } | null;
}
export interface UndoImportResult {
  ok: boolean;
  deleted: number;
  /** Changed records that have their values from before. */
  reset: number;
  /** What stands in the way; nothing was written then. */
  problems: { id: string; title: string; code: string; message: string }[];
}

/** Result of POST /<object>/_import (core `ImportResult` plus its text, D-106). */
export interface ImportResult {
  ok: boolean;
  dryRun: boolean;
  rows: number;
  inserted: number;
  updated: number;
  /** Records that are already as the file says. */
  unchanged?: number;
  /**
   * Column header → field name (none: not in the object, with a close one as `suggested`;
   * skipped: not writable; left: left out by choice).
   */
  columns: {
    header: string;
    field?: string;
    skipped?: boolean;
    left?: boolean;
    suggested?: string;
  }[];
  /** Texts of select cells that are no option. */
  unmatched?: { field: string; value: string }[];
  issues: ImportIssue[];
  text: string;
}

/** What the app needs beyond data: sign in and out, and the app spec. */
export interface AppSource extends DataSource {
  /** New records written without a network (faz-24/04); absent: they are not kept. */
  drafts?: Drafts;
  /** Saves the user's UI language on the server (PATCH /_auth/me, D-116). */
  setLang?(lang: string): Promise<void>;
  /** Imports CSV text or an Excel file, all or nothing (POST /<object>/_import, D-106, D-261). */
  importFile?(
    object: string,
    file: string | Blob,
    opts: { dryRun: boolean; upsert?: string; file?: string; sheet?: string } & ImportChoices,
  ): Promise<ImportResult>;
  /** The latest imports into an object (GET /<object>/_imports, faz-25/02b); absent: not offered. */
  imports?(object: string): Promise<ImportEntry[]>;
  undoImport?(object: string, id: string): Promise<UndoImportResult>;
  /** Stores a file in an attachment field (POST /<object>/<id>/files/<field>, D-103). */
  uploadFile?(
    object: string,
    id: string,
    field: string,
    file: Blob,
    name: string,
  ): Promise<DocLike>;
  /** Takes a file out of an attachment field; `fileId` for `multiple` fields. */
  removeFile?(object: string, id: string, field: string, fileId?: string): Promise<DocLike>;
  /** Download address of every row a list query matches (GET /<object>?format=, D-105). */
  exportUrl?(
    object: string,
    query: string,
    opts: { format: 'csv' | 'json' | 'xlsx'; columns?: string[]; lang?: string; view?: string },
  ): string;
  /** Download address of a report as an Excel file (GET /_reports/<object>/<view>?format=xlsx). */
  reportUrl?(
    object: string,
    view: string,
    query: string,
    lang: string,
    format?: 'xlsx' | 'pdf',
  ): string;
  /**
   * Address of a stored file (download link, image source); with `small`, the id of the picture,
   * that of its small version (D-346).
   */
  fileUrl?(object: string, id: string, field: string, fileId?: string, small?: string): string;
  /** Gives a picture its small version (PUT …/files/<field>/<file>/small). */
  putSmall?(object: string, id: string, field: string, fileId: string, data: Blob): Promise<void>;
  /** URL of a record's PDF (GET /<object>/<id>/pdf[/<view>], D-114). */
  /** Emails the print of a record with its PDF; only where the server sends email. */
  sendRecord?(object: string, id: string, m: MessageInput): Promise<void>;
  pdfUrl?(
    object: string,
    id: string,
    o: { view?: string; lang: string; paper: string; first?: number; zpl?: number },
  ): string;
  /** One PDF of several records (POST /<object>/_pdf, D-319), or ZPL for a label printer (D-341). */
  printMany?(
    object: string,
    ids: string[],
    o: { view?: string; lang: string; paper: string; first?: number; zpl?: number },
  ): Promise<Blob>;
  /** URL of a file in the app's `assets/` folder, e.g. the company logo (GET /_app-assets/..). */
  assetUrl?(path: string): string;
  /** URL of the organisation's own logo; `tag` changes with it. */
  organisationLogoUrl?(tag: string): string;
  /** Changes the details; admins only (PATCH /_organisation). */
  saveOrganisation?(texts: Partial<Record<OrganisationText, string>>): Promise<Organisation>;
  /** Uploads the logo, or takes it out with null. */
  setOrganisationLogo?(file: Blob | null): Promise<Organisation>;
  login(email: string, password: string, tenant?: string, code?: string): Promise<Session>;
  secondStep?: SecondStepSource;
  account?: AccountSource;
  personal?: PersonalSource;
  emails?: EmailRulesSource;
  takeOut?: TakeOutSource;
  confirm?: ConfirmSource;
  /** Where the browser starts provider sign-in (GET /_auth/oidc/start); `next` is the path after it. */
  ssoUrl?(next: string): string;
  /** What a public form asks (GET /_forms/<name>, faz-21/04b); no sign-in needed. */
  form?(name: string, tenant?: string): Promise<PublicForm>;
  /** Sends a public form; the answer names no record. */
  sendForm?(
    name: string,
    values: Record<string, unknown>,
    files: Record<string, File[]>,
    tenant?: string,
  ): Promise<void>;
  /** App name and theme before sign-in (GET /_brand); null when the server has none. */
  brand?(): Promise<Brand | null>;
  /** Demo mode (GET /_demo, D-123); null when the server is not a demo. */
  demo?(): Promise<DemoInfo | null>;
  /** Signs in as the demo user of a role (POST /_demo/login). */
  demoLogin?(role: string): Promise<Session>;
  logout(): Promise<void>;
  /** The canonical model (GET /_spec). */
  spec(): Promise<SpecModel>;
  /** Kept answers while the server cannot be reached (faz-18/05); absent: none. */
  offline?: Offline;
  /** Gives up the reads under way: on a dead network they hold the browser's few connections. */
  dropReads?(): void;
  /** Integrations of the tenant (GET /_admin/integrations); only when `me.admin`. */
  integrations?(): Promise<IntegrationItem[]>;
  /** A new key for an integration; its secret is returned only here. */
  rotateIntegration?(name: string): Promise<{ token: string; expires_at: string | null }>;
  /** Revokes every key of an integration. */
  revokeIntegration?(name: string): Promise<void>;
  /** People of the tenant (/_admin/people); only when `me.admin`. */
  people?: PeopleSource;
  /** Whom a password link is for; fails when it does not work any more. */
  openLink?(token: string): Promise<LinkInfo>;
  /** Uses a password link. */
  setPassword?(token: string, password: string): Promise<{ email: string }>;
  /** Asks for a password link by email; succeeds whether or not the account exists. */
  forgotPassword?(email: string): Promise<void>;
  /** Studio check results (GET /_studio/check); only when `me.studio`. */
  studioCheck?(): Promise<StudioCheck>;
  /** The model of the saved spec files; null while they do not load (GET /_studio/model). */
  studioModel?(): Promise<SpecModel | null>;
  /** Migration plan of the spec files (GET /_studio/plan); 404 without a database. */
  studioPlan?(): Promise<StudioPlan>;
  /** Records that break a rule of the patched object file (POST /_studio/broken, faz-29/01b). */
  studioBroken?(path: string, ops: PatchOp[]): Promise<BrokenRule[]>;
  /** Migrate the database to the spec files (POST /_studio/apply). */
  studioApply?(allowDestructive: boolean): Promise<StudioPlan>;
  /** Spec files with their tags (GET /_studio/files). */
  studioFiles?(): Promise<{ path: string; tag: string }[]>;
  /** New object from the compact field form (POST /_studio/object). */
  studioCreateObject?(
    name: string,
    fields: string,
    access?: ObjectAccess,
  ): Promise<StudioWriteResult>;
  /** Objects proposed from sheets, nothing written (POST /_studio/propose, faz-25/03b). */
  studioPropose?(files: { name: string; data: string | Blob }[]): Promise<SheetObject[]>;
  /** Writes them, all or none (POST /_studio/objects). */
  studioCreateObjects?(objects: SheetSpec[], access: ObjectAccess): Promise<{ names: string[] }>;
  /** Deletes an object, its views and menu entries (DELETE /_studio/object/<name>). */
  studioDeleteObject?(name: string): Promise<{ deleted: string[] }>;
  /** `render --text` of a route with the patched file and sample data (POST /_studio/preview). */
  studioPreview?(
    path: string,
    ops: PatchOp[],
    route: string,
    /** A role whose eyes to see the screen with. */
    as?: string,
  ): Promise<{ code: number; text: string }>;
  /** Starts the read-only app of the patched spec (POST /_studio/sandbox); `lines` say why not. */
  studioSandbox?(
    path: string,
    ops: PatchOp[],
    as?: string,
  ): Promise<{ id: string } | { lines: string[] }>;
  /** A spec file's text and tag (GET /_studio/file). */
  studioFile?(path: string): Promise<StudioFileText>;
  /** Replace a spec file's text (PUT /_studio/file); 409 when `base` is stale. */
  studioWrite?(
    path: string,
    yaml: string,
    opts: { dryRun: boolean; base?: string },
  ): Promise<StudioWriteResult>;
  /** Patch a spec file (POST /_studio/patch); 409 when `base` is stale. */
  studioPatch?(
    path: string,
    ops: PatchOp[],
    opts: { dryRun: boolean; base?: string },
  ): Promise<StudioWriteResult>;
}

export interface HttpSourceOptions {
  /** Default `/api/v1`. */
  baseUrl?: string;
  /** API key or session token; without it the session cookie is used. */
  token?: string;
  fetch?: typeof fetch;
  /** The language of the screen: refusals come back in it. */
  lang?: () => string;
}

/** DataSource over the REST API. */
export function createHttpSource(opts: HttpSourceOptions = {}): AppSource {
  const base = (opts.baseUrl ?? '/api/v1').replace(/\/$/, '');
  /** What the server said, else its status alone. */
  const refused = (res: Response, json: unknown, target: string) => {
    const { errors } = json as { errors?: ApiIssue[] };
    return new SourceError(
      res.status,
      errors?.length ? errors : [{ target, code: 'HTTP', message: `status ${res.status}` }],
    );
  };
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  let reads = new AbortController();

  const confirm: ConfirmSource = {
    asks: async () =>
      (await send<{ data: { password: boolean; code: boolean } }>('GET', '/_auth/confirm')).data,
    give: (given) => send<undefined>('POST', '/_auth/confirm', given),
  };
  async function call<T>(...request: Parameters<typeof send>): Promise<T> {
    try {
      return await send<T>(...request);
    } catch (e) {
      const asked = e instanceof SourceError && e.issues[0]?.code === 'AU018';
      if (!asked || !(await confirm.ask?.())) throw e;
      return send<T>(...request);
    }
  }
  /** Who asks, and the language of the screen: what a hook refuses comes back in it. */
  const who = (): Record<string, string> => {
    const lang = opts.lang?.();
    return {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(lang ? { 'accept-language': lang } : {}),
    };
  };
  async function send<T>(
    method: string,
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
  ): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json', ...who(), ...extra };
    const lost = (e: unknown): never => {
      const message = `the server cannot be reached (${e instanceof Error ? e.message : String(e)})`;
      throw new SourceError(0, [{ target: path, code: 'HTTP', message }]);
    };
    // The browser writes the type of a form itself: it holds the boundary of the parts.
    const parts = body instanceof FormData;
    if (body !== undefined && !parts) headers['content-type'] = 'application/json';
    const res = await doFetch(`${base}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      ...(body === undefined ? {} : { body: parts ? body : JSON.stringify(body) }),
      ...(method === 'GET' ? { signal: reads.signal } : {}),
    }).catch(lost);
    if (res.status === 204) return undefined as T;
    if (res.ok && /^application\/(pdf|zpl)$/.test(res.headers.get('content-type') ?? ''))
      return (await res.blob()) as T;
    const text = await res.text().catch(lost);
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new SourceError(res.status, [
        { target: path, code: 'HTTP', message: `invalid response (${res.status})` },
      ]);
    }
    if (!res.ok) throw refused(res, json, path);
    return json as T;
  }
  const enc = encodeURIComponent;
  async function page(path: string, query = ''): Promise<ListPage> {
    const r = await call<Omit<ListPage, 'rows'> & { data: DocLike[] }>(
      'GET',
      `${path}${query ? `?${query.replace(/^\?/, '')}` : ''}`,
    );
    const { data: rows, ...rest } = r;
    return { rows, ...rest };
  }

  /** Sends the bytes of a file as the body. */
  const sendRaw = (
    method: 'POST' | 'PUT',
    url: string,
    file: Blob | string,
    type = (file as Blob).type,
  ): Promise<Response> => {
    const headers: Record<string, string> = {
      accept: 'application/json',
      'content-type': type || 'application/octet-stream',
      ...who(),
    };
    return doFetch(url, { method, headers, credentials: 'same-origin', body: file });
  };
  const sendFile = async <T>(
    method: 'POST' | 'PUT',
    url: string,
    file: Blob | string,
    target: string,
    type?: string,
  ): Promise<T> => {
    const res = await sendRaw(method, url, file, type);
    const json = (await res.json().catch(() => ({}))) as { data?: T; errors?: ApiIssue[] };
    if (!res.ok || !json.data) throw refused(res, json, target);
    return json.data;
  };
  return {
    dropReads() {
      reads.abort();
      reads = new AbortController();
    },
    list: (object, query) => page(`/${enc(object)}`, query),
    tree: (object, field, query, under) =>
      page(
        `/${enc(object)}/_tree/${enc(field)}`,
        [query.replace(/^\?/, ''), under ? `under=${enc(under)}` : ''].filter(Boolean).join('&'),
      ),
    deleted: (object, query) => page(`/${enc(object)}/_deleted`, query),
    async get(object, id) {
      try {
        return (await call<{ data: DocLike }>('GET', `/${enc(object)}/${enc(id)}`)).data;
      } catch (e) {
        if (e instanceof SourceError && e.status === 404) return undefined;
        throw e;
      }
    },
    async insert(object, input, key) {
      const extra = key === undefined ? {} : { 'idempotency-key': key };
      return (await call<{ data: DocLike }>('POST', `/${enc(object)}`, input, extra)).data;
    },
    async update(object, id, patch) {
      return (await call<{ data: DocLike }>('PATCH', `/${enc(object)}/${enc(id)}`, patch)).data;
    },
    uploadFile: (object, id, field, file, name) =>
      sendFile<DocLike>(
        'POST',
        `${base}/${enc(object)}/${enc(id)}/files/${enc(field)}?name=${enc(name)}`,
        file,
        field,
      ),
    imports: async (object) =>
      (await call<{ data: ImportEntry[] }>('GET', `/${enc(object)}/_imports`)).data,
    undoImport: async (object, id) =>
      (
        await call<{ data: UndoImportResult }>(
          'POST',
          `/${enc(object)}/_imports/${enc(id)}/_undo`,
          {},
        )
      ).data,
    async importFile(object, file, o) {
      const q = new URLSearchParams();
      if (o.dryRun) q.set('dry_run', 'true');
      if (o.upsert) q.set('upsert', o.upsert);
      if (o.file) q.set('file', o.file);
      if (o.sheet) q.set('sheet', o.sheet);
      const mapped = o.columns || o.values;
      return sendFile<ImportResult>(
        'POST',
        `${base}/${enc(object)}/_import?${q.toString()}`,
        mapped
          ? JSON.stringify({
              ...(typeof file === 'string' ? { csv: file } : { xlsx: await base64(file) }),
              columns: o.columns,
              values: o.values,
            })
          : file,
        object,
        mapped
          ? 'application/json'
          : typeof file === 'string'
            ? 'text/csv; charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
    },
    async removeFile(object, id, field, fileId) {
      const path = `/${enc(object)}/${enc(id)}/files/${enc(field)}${fileId ? `/${enc(fileId)}` : ''}`;
      return (await call<{ data: DocLike }>('DELETE', path)).data;
    },
    exportUrl(object, query, o) {
      const q = new URLSearchParams(query.replace(/^\?/, ''));
      for (const k of ['limit', 'offset']) q.delete(k);
      q.set('format', o.format);
      if (o.columns?.length) q.set('columns', o.columns.join(','));
      if (o.lang) q.set('lang', o.lang);
      if (o.view) q.set('_view', o.view);
      return `${base}/${enc(object)}?${q.toString()}`;
    },
    reportUrl(object, view, query, lang, format = 'xlsx') {
      const q = new URLSearchParams(query.replace(/^\?/, ''));
      q.set('format', format);
      q.set('lang', lang);
      return `${base}/_reports/${enc(object)}/${enc(view)}?${q.toString()}`;
    },
    pdfUrl(object, id, o) {
      const q = new URLSearchParams({ lang: o.lang, paper: o.paper });
      if (o.first) q.set('first', String(o.first));
      if (o.zpl) q.set('zpl', String(o.zpl));
      return `${base}/${enc(object)}/${enc(id)}/pdf${o.view ? `/${enc(o.view)}` : ''}?${q.toString()}`;
    },
    printMany: (object, ids, o) => call('POST', `/${enc(object)}/_pdf`, { ids, ...o }),
    organisation: async () => (await call<{ data: Organisation }>('GET', '/_organisation')).data,
    saveOrganisation: async (texts) =>
      (await call<{ data: Organisation }>('PATCH', '/_organisation', texts)).data,
    async setOrganisationLogo(file) {
      if (!file) return (await call<{ data: Organisation }>('DELETE', '/_organisation/logo')).data;
      return sendFile<Organisation>('PUT', `${base}/_organisation/logo`, file, 'logo');
    },
    organisationLogoUrl: (tag) => `${base}/_organisation/logo?v=${enc(tag)}`,
    assetUrl(path) {
      // Assets are served beside the API, from the server root (D-112).
      const root = base.replace(/\/api\/v\d+$/, '');
      return `${root}/_app-assets/${path
        .replace(/^assets\//, '')
        .split('/')
        .map(enc)
        .join('/')}`;
    },
    fileUrl(object, id, field, fileId, small) {
      return `${base}/${enc(object)}/${enc(id)}/files/${enc(field)}${fileId ? `/${enc(fileId)}` : ''}${small ? `?small=${enc(small)}` : ''}`;
    },
    async putSmall(object, id, field, fileId, data) {
      await sendRaw(
        'PUT',
        `${base}/${enc(object)}/${enc(id)}/files/${enc(field)}/${enc(fileId)}/small`,
        data,
      );
    },
    async remove(object, id, version) {
      const ifMatch = version === undefined ? {} : { 'if-match': `"${version}"` };
      await call('DELETE', `/${enc(object)}/${enc(id)}`, undefined, ifMatch);
    },
    async restore(object, id) {
      return (await call<{ data: DocLike }>('POST', `/${enc(object)}/${enc(id)}/_restore`)).data;
    },
    async transitions(object, id) {
      const url = `/${enc(object)}/${enc(id)}/_transitions`;
      return (await call<{ data: TransitionItem[] }>('GET', url)).data;
    },
    async standIn() {
      return (await call<{ data: StandInItems }>('GET', '/_stand_in')).data;
    },
    async setStandIn(input) {
      return (await call<{ data: StandInItems }>('PUT', '/_stand_in', input)).data;
    },
    async endStandIn() {
      return (await call<{ data: StandInItems }>('DELETE', '/_stand_in')).data;
    },
    async sendRecord(object, id, m) {
      await call('POST', `/${enc(object)}/${enc(id)}/_send`, m);
    },
    async transition(object, id, name, version, behalf) {
      const url = `/${enc(object)}/${enc(id)}/_transition/${enc(name)}`;
      const body = { version, ...(behalf ? { for: behalf } : {}) };
      return (await call<{ data: DocLike }>('POST', url, body)).data;
    },
    async amend(object, id, version) {
      const url = `/${enc(object)}/${enc(id)}/_amend`;
      return (await call<{ data: DocLike }>('POST', url, { version })).data;
    },
    async historyCheck() {
      return (await call<{ data: HistoryCheckState | null }>('GET', '/_admin/history')).data;
    },
    async history(object, id) {
      return (await call<{ data: AuditEntry[] }>('GET', `/${enc(object)}/${enc(id)}/history`)).data;
    },
    async comments(object, id) {
      const url = `/${enc(object)}/${enc(id)}/_comments`;
      return (await call<{ data: CommentItem[] }>('GET', url)).data;
    },
    async addComment(object, id, body) {
      const url = `/${enc(object)}/${enc(id)}/_comments`;
      return (await call<{ data: CommentItem }>('POST', url, { body })).data;
    },
    async editComment(object, id, comment, body) {
      const url = `/${enc(object)}/${enc(id)}/_comments/${enc(comment)}`;
      return (await call<{ data: CommentItem }>('PATCH', url, { body })).data;
    },
    async deleteComment(object, id, comment) {
      await call('DELETE', `/${enc(object)}/${enc(id)}/_comments/${enc(comment)}`);
    },
    async assignments(object, id) {
      const url = `/${enc(object)}/${enc(id)}/_assignments`;
      return (await call<{ data: AssignmentItem[] }>('GET', url)).data;
    },
    async assign(object, id, input) {
      const url = `/${enc(object)}/${enc(id)}/_assignments`;
      return (await call<{ data: AssignmentItem }>('POST', url, input)).data;
    },
    async updateAssignment(object, id, assignment, patch) {
      const url = `/${enc(object)}/${enc(id)}/_assignments/${enc(assignment)}`;
      return (await call<{ data: AssignmentItem }>('PATCH', url, patch)).data;
    },
    async removeAssignment(object, id, assignment) {
      await call('DELETE', `/${enc(object)}/${enc(id)}/_assignments/${enc(assignment)}`);
    },
    async timeline(object, id, opts = {}) {
      return call<TimelinePage>('GET', `/${enc(object)}/${enc(id)}/_timeline${pageQs(opts)}`);
    },
    async signals(watch) {
      const p = new URLSearchParams({ signal: [...new Set(watch.map((w) => w.signal))].join() });
      // Too many keys for an address: then all of these signals.
      if (watch.length <= 100 && watch.every((w) => w.key !== undefined))
        for (const key of new Set(watch.map((w) => w.key!))) p.append('key', key);
      return (await call<{ data: SignalValue[] }>('GET', `/_signals?${p.toString()}`)).data;
    },
    // EventSource sends the session cookie only; with a token it uses a ticket (faz-16/04b).
    ...(typeof EventSource !== 'undefined'
      ? {
          live: (h: LiveHandlers, watch?: string) =>
            liveStream(
              opts.token === undefined
                ? `${base}/_live${watch ? `?watch=${watch}` : ''}`
                : async () => {
                    const t = await call<{ data: { ticket: string } }>('POST', '/_live/ticket');
                    return `${base}/_live?ticket=${enc(t.data.ticket)}${watch ? `&watch=${watch}` : ''}`;
                  },
              h,
            ),
        }
      : {}),
    async activity(object, opts = {}) {
      return call<TimelinePage>('GET', `/${enc(object)}/_timeline${pageQs(opts)}`);
    },
    async search(q, limit) {
      const p = new URLSearchParams({ q });
      if (limit !== undefined) p.set('limit', String(limit));
      return (await call<{ data: SearchGroupItem[] }>('GET', `/_search?${p.toString()}`)).data;
    },
    async watches(object, view) {
      const p = new URLSearchParams({ object, view });
      return (await call<{ data: WatchItem[] }>('GET', `/_watches?${p.toString()}`)).data;
    },
    async silenceWatch(id, hours) {
      const path = `/_watches/${enc(id)}/silence`;
      return hours === null ? call('DELETE', path) : call('PUT', path, { hours });
    },
    silence: async (object, id) =>
      (await call<{ data: SilenceItem | null }>('GET', `/${enc(object)}/${enc(id)}/_silence`)).data,
    async setSilence(object, id, hours) {
      const path = `/${enc(object)}/${enc(id)}/_silence`;
      return (
        await (hours === null
          ? call<{ data: SilenceItem }>('DELETE', path)
          : call<{ data: SilenceItem }>('PUT', path, { hours }))
      ).data;
    },
    keySilences: async () => (await call<{ data: KeySilenceItem[] }>('GET', '/_silences')).data,
    setKeySilence: async (signal, keys, hours) =>
      (await call<{ data: KeySilenceItem }>('PUT', `/_silences/${enc(signal)}`, { keys, hours }))
        .data,
    async work() {
      return (await call<{ data: WorkItems }>('GET', '/_work')).data;
    },
    async proposals(q = {}) {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(q)) if (v !== undefined) p.set(k, v);
      const qs = p.size ? `?${p.toString()}` : '';
      return (await call<{ data: ProposalItem[] }>('GET', `/_proposals${qs}`)).data;
    },
    async approveProposal(id) {
      return (await call<{ data: ProposalItem }>('POST', `/_proposals/${enc(id)}/approve`, {}))
        .data;
    },
    async rejectProposal(id, note) {
      const body = note === undefined ? {} : { note };
      return (await call<{ data: ProposalItem }>('POST', `/_proposals/${enc(id)}/reject`, body))
        .data;
    },
    async lookup(object, ids) {
      if (!ids.length) return [];
      const q = `id[in]=${ids.map(enc).join(',')}&limit=500`;
      return (await this.list(object, q)).rows;
    },
    async notifications(opts = {}) {
      const q = new URLSearchParams();
      if (opts.unread) q.set('unread', 'true');
      if (opts.limit !== undefined) q.set('limit', String(opts.limit));
      const qs = q.toString();
      return (
        await call<{ data: NotificationItem[] }>('GET', `/_notifications${qs ? `?${qs}` : ''}`)
      ).data;
    },
    async unreadCount() {
      return (await call<{ data: { unread: number } }>('GET', '/_notifications/count')).data.unread;
    },
    async markRead(id) {
      await call('POST', `/_notifications/${enc(id)}/read`);
    },
    async markAllRead() {
      await call('POST', '/_notifications/read-all');
    },
    async members(all = false) {
      const path = `/_auth/members${all ? '?all=true' : ''}`;
      return (await call<{ data: Member[] }>('GET', path)).data;
    },
    async me() {
      return (await call<{ data: Me }>('GET', '/_auth/me')).data;
    },
    async setLang(lang) {
      await call('PATCH', '/_auth/me', { lang });
    },
    calendars: async () => (await call<{ data: CalendarAddress[] }>('GET', '/_calendars')).data,
    addCalendar: async (input) =>
      (await call<{ data: CalendarAddress & { path: string } }>('POST', '/_calendars', input)).data,
    async removeCalendar(id) {
      await call('DELETE', `/_calendars/${enc(id)}`);
    },
    reportMails: async () => (await call<{ data: ReportMailItem[] }>('GET', '/_report_mails')).data,
    saveReportMail: async (input) =>
      (await call<{ data: ReportMailItem }>('POST', '/_report_mails', input)).data,
    async removeReportMail(id) {
      await call('DELETE', `/_report_mails/${enc(id)}`);
    },
    repeats: async (object) =>
      (await call<{ data: RepeatItem[] }>('GET', `/${enc(object)}/_repeats`)).data,
    repeat: async (object, id) =>
      (await call<{ data: RepeatItem | null }>('GET', `/${enc(object)}/${enc(id)}/_repeat`)).data,
    setRepeat: async (object, id, input) =>
      (await call<{ data: RepeatItem }>('PUT', `/${enc(object)}/${enc(id)}/_repeat`, input)).data,
    async endRepeat(object, id) {
      await call('DELETE', `/${enc(object)}/${enc(id)}/_repeat`);
    },
    async report(object, view, query) {
      const q = query.replace(/^\?/, '');
      return (
        await call<{ data: ReportData }>(
          'GET',
          `/_reports/${enc(object)}/${enc(view)}${q ? `?${q}` : ''}`,
        )
      ).data;
    },
    async aggregate(object, query) {
      return (
        await call<{ data: AggregateRow[] }>(
          'GET',
          `/${enc(object)}/_aggregate${query ? `?${query.replace(/^\?/, '')}` : ''}`,
        )
      ).data;
    },
    async filters(object) {
      return (await call<{ data: SavedFilter[] }>('GET', `/_views/filters?object=${enc(object)}`))
        .data;
    },
    async saveFilter(input) {
      return (await call<{ data: SavedFilter }>('POST', '/_views/filters', input)).data;
    },
    async updateFilter(id, patch) {
      return (await call<{ data: SavedFilter }>('PATCH', `/_views/filters/${enc(id)}`, patch)).data;
    },
    async deleteFilter(id) {
      await call('DELETE', `/_views/filters/${enc(id)}`);
    },
    async setDefaultFilter(id) {
      return (await call<{ data: SavedFilter }>('POST', `/_views/filters/${enc(id)}/default`, {}))
        .data;
    },
    async clearDefaultFilter(object) {
      await call('DELETE', `/_views/default?object=${enc(object)}`);
    },
    confirm,
    takeOut: {
      state: async () =>
        (
          await call<{ data: Awaited<ReturnType<TakeOutSource['state']>> }>(
            'GET',
            '/_admin/take-out',
          )
        ).data,
      ask: async () => {
        await call('POST', '/_admin/take-out');
      },
      link: async (id, given) => {
        const { data } = await call<{ data: { ticket: string } }>(
          'POST',
          `/_admin/take-out/${enc(id)}/ticket`,
          given,
        );
        return `${base}/_admin/take-out/${enc(id)}/file?ticket=${enc(data.ticket)}`;
      },
      remove: async (id) => {
        await call('DELETE', `/_admin/take-out/${enc(id)}`);
      },
    },
    personal: {
      fields: async () =>
        (
          await call<{ data: { fields: Awaited<ReturnType<PersonalSource['fields']>> } }>(
            'GET',
            '/_admin/personal',
          )
        ).data.fields,
      find: async (q) =>
        (await call<{ data: PersonalFound }>('POST', '/_admin/personal/find', { q })).data,
      takeOut: async (q, records) =>
        (await call<{ data: unknown }>('POST', '/_admin/personal/take-out', { q, records })).data,
      keeping: async () => (await call<{ data: KeepingRule[] }>('GET', '/_admin/keeping')).data,
      setKeeping: async (object, on, rule) =>
        (
          await call<{ data: KeepingRule[] }>('PUT', `/_admin/keeping/${object}`, {
            on,
            ...(on ? { rule } : {}),
          })
        ).data,
      erase: async (q, records, again) =>
        (
          await call<{ data: Erased }>('POST', '/_admin/personal/erase', {
            q,
            records,
            ...(again === undefined ? {} : { again }),
          })
        ).data,
    },
    emails: {
      list: async () => (await call<{ data: EmailRules }>('GET', '/_admin/emails')).data,
      set: async (object, name, on, key) =>
        (
          await call<{ data: EmailRules }>('PUT', `/_admin/emails/${object}/${name}`, {
            on,
            ...(on ? { key } : {}),
          })
        ).data,
    },
    account: {
      get: async () => (await call<{ data: AccountData }>('GET', '/_auth/account')).data,
      async endSession(id) {
        await call('DELETE', `/_auth/sessions/${enc(id)}`);
      },
      async endOthers() {
        await call('DELETE', '/_auth/sessions');
      },
      async changePassword(password, next) {
        await call('PUT', '/_auth/me/password', { password, new_password: next });
      },
      signIns: async (id) =>
        (await call<{ data: AccountEvent[] }>('GET', `/_admin/people/${enc(id)}/sign-ins`)).data,
      rules: async () => (await call<{ data: SignInRules }>('GET', '/_admin/sign-in')).data,
      async setRules(on) {
        await call('PUT', '/_admin/sign-in', { new_device_mail: on });
      },
    },
    secondStep: {
      state: async () => (await call<{ data: SecondStepState }>('GET', '/_auth/second-step')).data,
      begin: async (password) =>
        (
          await call<{ data: { secret: string; uri: string } }>('POST', '/_auth/second-step', {
            password,
          })
        ).data,
      confirm: async (code) =>
        (await call<Codes>('POST', '/_auth/second-step/confirm', { code })).data.recovery_codes,
      renewCodes: async (password, code) =>
        (await call<Codes>('POST', '/_auth/second-step/recovery-codes', { password, code })).data
          .recovery_codes,
      async turnOff(password, code) {
        await call('POST', '/_auth/second-step/off', { password, code });
      },
      policy: async () =>
        (
          await call<{ data: { available: boolean; roles: string[] } }>(
            'GET',
            '/_admin/second-step',
          )
        ).data,
      async setPolicy(roles) {
        await call('PUT', '/_admin/second-step', { roles });
      },
      async reset(id) {
        await call('DELETE', `/_admin/people/${enc(id)}/second-step`);
      },
    },
    async login(email, password, tenant, code) {
      const body = { email, password, ...(tenant ? { tenant } : {}), ...(code ? { code } : {}) };
      return (await call<{ data: Session }>('POST', '/_auth/login', body)).data;
    },
    ssoUrl(next) {
      return `${base}/_auth/oidc/start?next=${encodeURIComponent(next)}`;
    },
    async form(name, tenant) {
      const q = tenant ? `?tenant=${enc(tenant)}` : '';
      return (await call<{ data: PublicForm }>('GET', `/_forms/${enc(name)}${q}`)).data;
    },
    async sendForm(name, values, files, tenant) {
      const q = tenant ? `?tenant=${enc(tenant)}` : '';
      const all = Object.entries(files).flatMap(([k, list]) => list.map((f) => [k, f] as const));
      const form = new FormData();
      form.append('_values', JSON.stringify(values));
      for (const [k, f] of all) form.append(k, f, f.name);
      await call('POST', `/_forms/${enc(name)}${q}`, all.length ? form : values);
    },
    async brand() {
      try {
        return (await call<{ data: Brand }>('GET', '/_brand')).data;
      } catch {
        return null;
      }
    },
    async demo() {
      try {
        return (await call<{ data: DemoInfo }>('GET', '/_demo')).data;
      } catch {
        return null;
      }
    },
    async demoLogin(role) {
      return (await call<{ data: Session }>('POST', '/_demo/login', { role })).data;
    },
    async logout() {
      await call('POST', '/_auth/logout');
    },
    async spec() {
      return call<SpecModel>('GET', '/_spec');
    },
    async integrations() {
      return (await call<{ data: IntegrationItem[] }>('GET', '/_admin/integrations')).data;
    },
    async rotateIntegration(name) {
      const path = `/_admin/integrations/${encodeURIComponent(name)}/rotate`;
      return (await call<{ data: { token: string; expires_at: string | null } }>('POST', path))
        .data;
    },
    async revokeIntegration(name) {
      await call('DELETE', `/_admin/integrations/${encodeURIComponent(name)}`);
    },
    people: {
      async list() {
        const r = await call<{ data: PersonItem[]; roles: string[]; links: boolean }>(
          'GET',
          '/_admin/people',
        );
        return { people: r.data, roles: r.roles, links: r.links };
      },
      async add(input) {
        type Added = { data: { person: PersonItem; link?: LinkResult } };
        return (await call<Added>('POST', '/_admin/people', input)).data;
      },
      async update(id, next) {
        return (await call<{ data: PersonItem }>('PATCH', `/_admin/people/${id}`, next)).data;
      },
      async link(id) {
        return (await call<{ data: LinkResult }>('POST', `/_admin/people/${id}/link`)).data;
      },
      async history(id) {
        return (await call<{ data: AuditEntry[] }>('GET', `/_admin/people/${id}/history`)).data;
      },
    },
    async openLink(token) {
      return (await call<{ data: LinkInfo }>('POST', '/_auth/link', { token })).data;
    },
    async setPassword(token, password) {
      const body = { token, password };
      return (await call<{ data: { email: string } }>('POST', '/_auth/password', body)).data;
    },
    async forgotPassword(email) {
      await call('POST', '/_auth/forgot', { email });
    },
    async studioCheck() {
      return (await call<{ data: StudioCheck }>('GET', '/_studio/check')).data;
    },
    async studioModel() {
      return (await call<{ data: SpecModel | null }>('GET', '/_studio/model')).data;
    },
    async studioPlan() {
      return (await call<{ data: StudioPlan }>('GET', '/_studio/plan')).data;
    },
    async studioBroken(path, ops) {
      return (await call<{ data: BrokenRule[] }>('POST', '/_studio/broken', { path, ops })).data;
    },
    async studioApply(allowDestructive) {
      return (
        await call<{ data: StudioPlan }>('POST', '/_studio/apply', {
          allow_destructive: allowDestructive,
        })
      ).data;
    },
    async studioFiles() {
      return (await call<{ data: { path: string; tag: string }[] }>('GET', '/_studio/files')).data;
    },
    async studioCreateObject(name, fields, access) {
      return (
        await call<{ data: StudioWriteResult }>('POST', '/_studio/object', { name, fields, access })
      ).data;
    },
    async studioPropose(files) {
      const sent = await Promise.all(
        files.map(async ({ name, data }) => ({
          name,
          ...(typeof data === 'string' ? { csv: data } : { xlsx: await base64(data) }),
        })),
      );
      return (await call<{ data: SheetObject[] }>('POST', '/_studio/propose', { files: sent }))
        .data;
    },
    async studioCreateObjects(objects, access) {
      return (
        await call<{ data: { names: string[] } }>('POST', '/_studio/objects', { objects, access })
      ).data;
    },
    async studioDeleteObject(name) {
      return (await call<{ data: { deleted: string[] } }>('DELETE', `/_studio/object/${enc(name)}`))
        .data;
    },
    async studioPreview(path, ops, route, as) {
      return (
        await call<{ data: { code: number; text: string } }>('POST', '/_studio/preview', {
          path,
          ops,
          route,
          as,
        })
      ).data;
    },
    async studioSandbox(path, ops, as) {
      const body = { path, ops, as };
      return (
        await call<{ data: { id: string } | { lines: string[] } }>('POST', '/_studio/sandbox', body)
      ).data;
    },
    async studioFile(path) {
      return (await call<{ data: StudioFileText }>('GET', `/_studio/file?path=${enc(path)}`)).data;
    },
    async studioWrite(path, yaml, o) {
      const body = {
        path,
        yaml,
        dry_run: o.dryRun,
        ...(o.base === undefined ? {} : { base: o.base }),
      };
      return (await call<{ data: StudioWriteResult }>('PUT', '/_studio/file', body)).data;
    },
    async studioPatch(path, ops, o) {
      const body = { path, ops, dry_run: o.dryRun, ...(o.base ? { base: o.base } : {}) };
      return (await call<{ data: StudioWriteResult }>('POST', '/_studio/patch', body)).data;
    },
  };
}
