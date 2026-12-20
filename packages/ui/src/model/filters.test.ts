// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  matches,
  withDefaults,
  addFilter,
  operatorsFor,
  pageQuery,
  parseFilters,
  removeFilter,
  searchOf,
  setSearch,
  sortOf,
  toggleSort,
} from './filters.js';

describe('list query helpers', () => {
  it('reads filters as written and skips paging and sort', () => {
    expect(
      parseFilters('status=draft&sort=-order_date&order_date[gte]=2027-01-01&limit=5&x[bad]=1'),
    ).toEqual([
      { field: 'status', op: 'eq', value: 'draft' },
      { field: 'order_date', op: 'gte', value: '2027-01-01' },
    ]);
  });

  it('adds and removes filters, back to the first page', () => {
    const q = addFilter('sort=a&offset=50', { field: 'status', op: 'in', value: 'draft,sent' });
    expect(q).toBe('sort=a&status[in]=draft,sent');
    const q2 = addFilter(q, { field: 'notes', op: 'like', value: 'rush job' });
    expect(q2).toBe('sort=a&status[in]=draft,sent&notes[like]=rush+job');
    expect(parseFilters(q2)[1]).toEqual({ field: 'notes', op: 'like', value: 'rush job' });
    expect(removeFilter(q2, 0)).toBe('sort=a&notes[like]=rush+job');
    expect(removeFilter(q2)).toBe('sort=a');
  });

  it('reads and writes the search, back to the first page (faz-16/01b)', () => {
    const q = 'status=draft&q=steel+bolt&offset=50';
    expect(parseFilters(q)).toEqual([{ field: 'status', op: 'eq', value: 'draft' }]);
    expect(searchOf(q)).toBe('steel bolt');
    expect(setSearch(q, ' nut ')).toBe('status=draft&q=nut');
    expect(setSearch(q, '  ')).toBe('status=draft');
    expect(removeFilter(q)).toBe('q=steel+bolt');
  });

  it('cycles the sort of one column', () => {
    expect(toggleSort('offset=50', 'a')).toBe('sort=a');
    expect(toggleSort('sort=a', 'a')).toBe('sort=-a');
    expect(toggleSort('sort=-a', 'a')).toBe('');
    expect(toggleSort('sort=-a,b', 'b')).toBe('sort=b');
    expect(sortOf('sort=-a,b', 'a')).toBe('desc');
    expect(sortOf('sort=-a,b', 'b')).toBe('asc');
    expect(sortOf('sort=-a,b', 'c')).toBeUndefined();
  });

  it('pages', () => {
    expect(pageQuery('status=draft', 50)).toBe('status=draft&offset=50');
    expect(pageQuery('status=draft&offset=50', 0)).toBe('status=draft');
  });

  it('offers the operators the API accepts per type', () => {
    expect(operatorsFor('text')).toContain('like');
    expect(operatorsFor('date')).not.toContain('like');
    expect(operatorsFor('bool')).toEqual(['eq']);
    expect(operatorsFor('table')).toEqual([]);
  });
});

describe('view helpers', () => {
  it('adds view defaults only where the query has none', () => {
    expect(withDefaults('', { sort: '-a', limit: 20 })).toBe('sort=-a&limit=20');
    expect(withDefaults('sort=b&x=1', { sort: '-a' })).toBe('sort=b&x=1');
  });

  it('evaluates filters on record values', () => {
    const v = { status: 'sent', n: 5, note: 'Hello', empty: null };
    expect(matches('status[in]=approved,sent', v)).toBe(true);
    expect(matches('status=draft', v)).toBe(false);
    expect(matches('n[gt]=4&n[lte]=5', v)).toBe(true);
    expect(matches('note[like]=ell', v)).toBe(true);
    expect(matches('empty[null]=true&status[ne]=x', v)).toBe(true);
    expect(matches('n[lt]=3', {})).toBe(false);
  });
});
