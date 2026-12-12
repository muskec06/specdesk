// SPDX-License-Identifier: AGPL-3.0-or-later
import { createPgliteDb } from './pglite.js';
import type { Db } from './types.js';

/** A fresh in-memory database for one test file; close it in afterAll. */
export function testDb(): Promise<Db> {
  return createPgliteDb();
}
