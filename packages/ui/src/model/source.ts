// SPDX-License-Identifier: AGPL-3.0-or-later
import type {
  Field,
  I18nText,
  RepeatEvery,
  RouteDef,
  SpecModel,
  ThemeDef,
} from '@specdesk/spec/browser';
import type { Drafts } from './drafts.js';
import type { Offline } from './keeping.js';
import type { TitleWords } from './notice-title.js';
import type { PatchOp } from './object-editor.js';
import type { SheetObject, SheetSpec } from './sheet-objects.js';
import type {
  AccountSource,
  ConfirmSource,
  EmailRulesSource,
  HistoryCheckState,
  LinkInfo,
  ObjectAccess,
  PeopleSource,
  PersonalSource,
  SecondStepSource,
  TakeOutSource,
} from './source-people.js';
import type {
  BrokenRule,
  StudioCheck,
  StudioFileText,
  StudioPlan,
  StudioWriteResult,
} from './studio.js';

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

export type Codes = { data: { recovery_codes: string[] } };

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
    version: number;
    for?: NamedUser[];
    /** Other transitions the user may run on it now. */
    others?: string[];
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
    // The app itself says 504 of what took too long, and 502 of a server it asked: it is there.
    if (['AP502', 'AP504'].includes(this.issues[0]?.code ?? '')) return false;
    return this.status === 0 || (this.status >= 502 && this.status <= 504);
  }

  /** `target CODE message` lines for error states. */
  lines(): string[] {
    if (this.issues.some((i) => i.code === NOT_KEPT)) return [NOT_KEPT];
    return this.issues.map((i) => `${i.target} ${i.code} ${i.message}`);
  }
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
  /** Asks a route of the app (D-421) for what it gives. */
  route?(
    route: Pick<RouteDef, 'name' | 'method'>,
    takes: Record<string, unknown>,
  ): Promise<unknown>;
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
  /** Sends one now; `problem` when it could not be made. */
  sendReportMail?(id: string): Promise<{ problem?: string }>;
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
  /** What to ask when the spec no longer has all that `query` names. */
  fits?: string;
  /** Conditions it no longer has: the list shows more without them. */
  gone?: string[];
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
    /** `underWay` takes it. */
    could?: boolean;
    left?: boolean;
    suggested?: string;
  }[];
  /** Skipped columns whose cells say something else than the records have; absent from older servers. */
  differs?: {
    field: string;
    rows: number;
    first: { line: number; file: string; record: string }[];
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
    opts: {
      dryRun: boolean;
      upsert?: string;
      file?: string;
      sheet?: string;
      /** New records in the state the file says (admins, faz-44/02). */
      underWay?: boolean;
    } & ImportChoices,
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
