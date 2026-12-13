// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { acceptsFile, formatSize, isFileRef, parseSize, validAccept } from './files.js';

describe('attachment rules', () => {
  it('parses and formats sizes', () => {
    expect(parseSize('5MB')).toBe(5 * 1024 * 1024);
    expect(parseSize('200 kb')).toBe(200 * 1024);
    expect(parseSize('1.5GB')).toBe(1.5 * 1024 ** 3);
    expect(parseSize(1024)).toBe(1024);
    expect(parseSize('5 megabytes')).toBeUndefined();
    expect(parseSize(0)).toBeUndefined();
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5 MB');
  });

  it('matches accept lists', () => {
    expect(['image/png', 'image/*', '.pdf'].map(validAccept)).toEqual([true, true, true]);
    expect(['pdf', 'image', '*/*x'].map(validAccept)).toEqual([false, false, false]);
    expect(acceptsFile([], 'a.exe', 'application/x-msdownload')).toBe(true);
    expect(acceptsFile(['image/*'], 'a.png', 'image/png')).toBe(true);
    expect(acceptsFile(['.pdf'], 'A.PDF', 'application/octet-stream')).toBe(true);
    expect(acceptsFile(['image/png'], 'a.png', 'image/jpeg')).toBe(false);
  });

  it('knows a stored file value', () => {
    expect(isFileRef({ id: 'x', name: 'a', size: 1, type: 't' })).toBe(true);
    expect(isFileRef({ id: 'x', name: 'a', size: 1, type: 't', key: 'other/tenant' })).toBe(false);
    expect(isFileRef([])).toBe(false);
  });
});
