// SPDX-License-Identifier: AGPL-3.0-or-later
/** Spec language version produced by this package. */
export const SPEC_VERSION = 0;

export { CODES, type Code } from './codes.js';
export { formatDiagnostic, sortDiagnostics, type Diagnostic } from './diagnostics.js';
export { loadSpecDir } from './fs.js';
export { loadSpec, toCanonicalJson, type LoadResult, type SpecSource } from './load.js';
export type * from './model.js';
export {
  FIELD_TYPES,
  OPERATIONS,
  RESERVED_FIELD_NAMES,
  RESERVED_OBJECT_PREFIX,
  BUILTIN_OBJECTS,
  type FieldType,
  type Operation,
} from './schema.js';
export { access, can, type Access } from './permissions.js';
export { defaultValue } from './defaults.js';
export { QUERY_SYNTAX, schemaSummary } from './summary.js';
export { didYouMean } from './util.js';
