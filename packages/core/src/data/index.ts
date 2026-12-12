// SPDX-License-Identifier: AGPL-3.0-or-later
export { DATA_CODES, DataError, type DataCode } from './errors.js';
export {
  LIST_LIMIT,
  createRecordService,
  type Ctx,
  type Doc,
  type Input,
  type ListQuery,
  type ListResult,
  type RecordService,
} from './records.js';
export { isUuid, uuidv7 } from './uuid.js';
export {
  VALIDATION_CODES,
  ValidationError,
  defaultValue,
  formatFieldIssue,
  validateRecord,
  type FieldIssue,
  type LinkRef,
  type ValidationCode,
  type Validated,
  type WriteOptions,
} from './validate.js';
export { recordName, renderName, seriesCounter, type NextValue } from './naming.js';
export { access, can, demand, type Access } from './permissions.js';
export {
  diffRecords,
  HISTORY_LIMIT,
  type AuditAction,
  type AuditEntry,
  type Changes,
} from './audit.js';
