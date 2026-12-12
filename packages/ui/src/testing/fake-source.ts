// SPDX-License-Identifier: AGPL-3.0-or-later
/** An in-memory AppSource for UI tests: canned records, simple eq filters, sort and paging. */
import type { SpecModel } from '@specdesk/spec/browser';
import {
  SourceError,
  type AppSource,
  type AuditEntry,
  type DocLike,
  type Me,
  type Session,
} from '../model/source.js';

export interface FakeOptions {
  model: SpecModel;
  roles: string[];
  signedIn?: boolean;
  records?: Record<string, DocLike[]>;
  /** Makes `list` fail with this error. */
  listError?: SourceError;
}

export type FakeSource = AppSource & {
  /** Records by object; tests may change them behind the UI's back. */
  records: Record<string, DocLike[]>;
  /** Every write as `insert|update|remove object id? json`. */
  writes: string[];
  audit: AuditEntry[];
  /** Every `list` call as `object?query`. */
  calls: string[];
  signedIn: boolean;
  listError: SourceError | undefined;
};

export const fakeUser = { id: 'u1', email: 'rita@acme.test', full_name: 'Rita Requester' };

export const unauthorized = (): SourceError =>
  new SourceError(401, [{ target: 'token', code: 'AU001', message: 'no token' }]);

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  return String(a) < String(b) ? -1 : 1;
}

export function fakeSource(o: FakeOptions): FakeSource {
  const records = o.records ?? {};
  const me = (): Me => ({
    user: fakeUser,
    tenant_id: 't1',
    tenant: { id: 't1', name: 'Acme' },
    roles: o.roles,
  });
  let seq = 0;
  const conflict = () =>
    new SourceError(409, [
      { target: 'version', code: 'DA004', message: 'the record was changed by someone else' },
    ]);
  const src: FakeSource = {
    records,
    writes: [],
    audit: [],
    calls: [],
    signedIn: o.signedIn ?? false,
    listError: o.listError,
    me: () => (src.signedIn ? Promise.resolve(me()) : Promise.reject(unauthorized())),
    spec: () => Promise.resolve(o.model),
    login(email, password) {
      if (password !== 'secret') {
        return Promise.reject(
          new SourceError(401, [
            { target: 'password', code: 'AU002', message: 'wrong email or password' },
          ]),
        );
      }
      src.signedIn = true;
      const session: Session = {
        token: 'x',
        user: { ...fakeUser, email },
        tenant: { id: 't1', name: 'Acme' },
        roles: o.roles,
      };
      return Promise.resolve(session);
    },
    logout() {
      src.signedIn = false;
      return Promise.resolve();
    },
    list(object, query = '') {
      src.calls.push(`${object}?${query}`);
      if (src.listError) return Promise.reject(src.listError);
      const p = new URLSearchParams(query);
      let rows = [...(records[object] ?? [])];
      for (const [k, v] of p) {
        if (['sort', 'limit', 'offset'].includes(k)) continue;
        const like = /^(\w+)\[like\]$/.exec(k);
        rows = like
          ? rows.filter((r) =>
              String(r[like[1]!] ?? '')
                .toLowerCase()
                .includes(v.toLowerCase()),
            )
          : rows.filter((r) => String(r[k]) === v);
      }
      const sort = p.get('sort');
      if (sort) {
        const desc = sort.startsWith('-');
        const f = sort.replace(/^-/, '').split(',')[0]!;
        rows.sort((a, b) => (desc ? -1 : 1) * compare(a[f], b[f]));
      }
      const limit = Number(p.get('limit') ?? 50);
      const offset = Number(p.get('offset') ?? 0);
      return Promise.resolve({
        rows: rows.slice(offset, offset + limit),
        total: rows.length,
        limit,
        offset,
      });
    },
    get: (object, id) => Promise.resolve(records[object]?.find((r) => r.id === id)),
    insert(object, input) {
      src.writes.push(`insert ${object} ${JSON.stringify(input)}`);
      const doc: DocLike = { ...input, id: `new${++seq}`, record_name: `NEW-${seq}`, version: 1 };
      (records[object] ??= []).push(doc);
      return Promise.resolve(doc);
    },
    update(object, id, patch) {
      src.writes.push(`update ${object} ${id} ${JSON.stringify(patch)}`);
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (i < 0) return Promise.reject(new SourceError(404, []));
      if (list[i]!.version !== patch.version) return Promise.reject(conflict());
      const doc: DocLike = { ...list[i]!, ...patch, version: list[i]!.version + 1 };
      list[i] = doc;
      return Promise.resolve(doc);
    },
    remove(object, id, version) {
      src.writes.push(`remove ${object} ${id} ${version}`);
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (i >= 0 && version !== undefined && list[i]!.version !== version) {
        return Promise.reject(conflict());
      }
      if (i >= 0) list.splice(i, 1);
      return Promise.resolve();
    },
    history: () => Promise.resolve(src.audit),
    lookup: (object, ids) =>
      Promise.resolve((records[object] ?? []).filter((r) => ids.includes(r.id))),
    members: () => Promise.resolve([fakeUser]),
  };
  return src;
}

/** The model without configured views: tests of the D-043 defaults. */
export function withoutViews(model: SpecModel): SpecModel {
  return { specVersion: model.specVersion, app: model.app, objects: model.objects };
}
