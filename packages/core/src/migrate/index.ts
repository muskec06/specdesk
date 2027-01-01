// SPDX-License-Identifier: AGPL-3.0-or-later
export {
  MIGRATION_CODES,
  diffSchemas,
  formatMigrationIssue,
  isWidening,
  planText,
  type DiffOptions,
  type MigrationCode,
  type MigrationIssue,
  type MigrationOp,
  type MigrationPlan,
} from './diff.js';
export { planSearchIndexes, searchIndexText, type SearchIndexChange } from './search-index.js';
export { countBrokenChecks, type BrokenCheck } from './broken-checks.js';
export { countEmpty, countLost, type EmptyValues, type LostValues } from './empty.js';
export { moveValues, type MovedValues, type ValueMove } from './move-values.js';
export { countUnasked, type Unasked } from './limits.js';
export { stoppedRules, strandedSaved, type StoppedRule, type StrandedSaved } from './names.js';
export { findStrays, giveNames, type Stray } from './strays.js';
export { applyChange, type FieldMoves } from './change.js';
export { countTaken, takenLine, type Taken } from './taken.js';
export { MigrationError, applyMigration, planMigration, readSnapshot } from './store.js';
