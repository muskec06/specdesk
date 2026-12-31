// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the account, people, privacy and email screens read and write. */
import type { EmailRule } from '@specdesk/spec/browser';
import type { AuditEntry } from './source.js';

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
