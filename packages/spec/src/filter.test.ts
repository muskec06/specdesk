// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { formatDiagnostic } from './diagnostics.js';
import { fillFilter, filterRefs, filterValue, resolveValue } from './filter.js';
import { loadSpec } from './load.js';

const now = new Date('2027-01-15T09:30:00Z');
const ME = '0190a5d6-4e3f-7c2b-9a1d-1234567890ab';

describe('dynamic filter values', () => {
  it('resolves the user and the time, and refuses what does not fit the field', () => {
    const user = { type: 'link', to: 'user' } as const;
    expect(resolveValue(user, '$user', { userId: ME })).toBe(ME);
    expect(resolveValue(user, '$user')).toMatch(/^0{8}-/);
    expect(resolveValue({ type: 'link', to: 'firm' }, '$user', { userId: ME })).toBeUndefined();
    const at = (v: string) => filterValue({ type: 'datetime' }, v, { now });
    expect(at('$now')).toBe('2027-01-15T09:30:00.000Z');
    expect(at('$now-4h')).toBe('2027-01-15T05:30:00.000Z');
    expect(at('$now 1d')).toBe('2027-01-16T09:30:00.000Z'); // `+` decoded from a URL
    expect(at('$today+1w')).toBe('2027-01-22T00:00:00.000Z');
    expect(at('$now-4m')).toBeUndefined();
    const on = (v: string) => filterValue({ type: 'date' }, v, { now });
    expect([on('$today'), on('$today-15d'), on('$now'), on('$today-4h')]).toEqual([
      '2027-01-15',
      '2026-12-31',
      undefined,
      undefined,
    ]);
    // Text stays text.
    expect(resolveValue({ type: 'text' }, '$user')).toBe('$user');
  });

  it('fills {field} from the record and leaves out terms of empty fields', () => {
    const f = 'active=true&customer={customer}&name[ne]={label}';
    expect(filterRefs(f)).toEqual(['customer', 'label']);
    expect(filterRefs('active=true')).toEqual([]);
    expect(fillFilter(f, (n) => ({ customer: 'c1', label: 'A & B' })[n])).toBe(
      'active=true&customer=c1&name[ne]=A%20%26%20B',
    );
    expect(fillFilter(f, () => null)).toBe('active=true');
  });
});

const app = (filter: string, view: string) => [
  { path: 'app.yaml', text: 'app: x\n' },
  {
    path: 'objects/contact.yaml',
    text: 'object: contact\nfields:\n  name: text\n  firm: { type: link, to: firm }\n',
  },
  { path: 'objects/firm.yaml', text: 'object: firm\nfields:\n  name: text\n' },
  {
    path: 'objects/deal.yaml',
    text: `object: deal\nfields:\n  contact: { type: link, to: contact, filter: '${filter}' }\n  firm: { type: link, to: firm }\n  owner: { type: link, to: user }\n  due: date\n  done: bool\n`,
  },
  {
    path: 'views/deal.yaml',
    text: `object: deal\nviews:\n  list:\n    type: list\n    filter: '${view}'\n`,
  },
];
const problems = (filter: string, view = 'done=true') =>
  loadSpec(app(filter, view))
    .diagnostics.map(formatDiagnostic)
    .map((d) => d.replace(/^\S+ /, '').replace('\n  hint:', ' |'));

describe('filter values in the spec', () => {
  it('accepts dynamic values where they fit', () => {
    expect(
      problems('firm={firm}', 'owner=$user&due[lt]=$today+7d&created_at[gte]=$now-4h'),
    ).toEqual([]);
  });

  it('reports values that would never work', () => {
    expect(problems('firm={firm}', 'owner=me&due[lt]=$now&done=yes&firm={firm}&due=')).toEqual([
      "VW004 'me' is not valid for owner | expected an id (UUID) or $user",
      "VW004 '$now' is not valid for due | expected a date YYYY-MM-DD, or $today, $today-7d, $today+2w",
      "VW004 'yes' is not valid for done | expected true or false",
      "VW004 '{firm}' is not valid for firm | {field} works in a link field's own filter only",
      "VW004 '' is not valid for due | due[null]=true finds empty values",
    ]);
  });

  it('checks the references of link filters', () => {
    expect(problems('firm={frm}&firm={owner}&firm[in]={firm}&name={contact}')).toEqual([
      "SD044 'frm' is not a field of deal | did you mean 'firm'?",
      "SD044 'owner' (link to user) cannot match contact.firm (link to firm) | both sides need the same type",
      'SD044 {firm} does not work with [in] | use eq, ne, gt, gte, lt or lte',
      "SD044 'contact' is the link itself | refer to another field",
    ]);
  });
});
