// SPDX-License-Identifier: AGPL-3.0-or-later
export { columnDdl, createIndexDdl, createTableDdl, foreignKeyDdl, toDdl } from './ddl.js';
export {
  literal,
  pgName,
  quoteIdent,
  tableRef,
  toPhysical,
  type Column,
  type Index,
  type PhysicalSchema,
  type Table,
} from './physical.js';
