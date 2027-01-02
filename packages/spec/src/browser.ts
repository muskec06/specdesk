// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Browser-safe part of the spec package (`@specdesk/spec/browser`): model types and
 * permission checks, without the YAML/zod loader or file system access.
 */
export type * from './model.js';
export type { EmailRule, EmailText } from './emails.js';
export { SEARCH_TYPES, searchFields } from './search.js';
export {
  daySpans,
  expectedValue,
  fillFilter,
  FILTER_OPS,
  LIST_OPS,
  isListOp,
  listOpProblem,
  filterField,
  filterProblem,
  filterRef,
  filterRefs,
  filterTerms,
  ruleTerms,
  filterValue,
  meetsSpans,
  resolveFilter,
  AMEND_FIELDS,
  SYSTEM_FILTER_FIELDS,
  systemFilterFields,
  currentOnly,
  currentParts,
  timeParts,
  type FilterContext,
  type FilterField,
  type FilterOp,
  type ListOp,
  type Span,
  START_UNITS,
} from './filter.js';
export type { CodeKind, FieldType, HookEvent, Operation } from './schema.js';
export {
  formRefusal,
  namesClash,
  neededFields,
  offerFirst,
  offerRefusal,
  type FormRefusal,
} from './form-fields.js';
export { walkPath, type LinkedField } from './linked.js';
export {
  FAR_LINKS,
  farField,
  fillFar,
  linkFilterField,
  nearOrFar,
  parseGroupBy,
  tooFar,
  type FarField,
} from './far.js';
export {
  PAGE_PERIODS,
  FILTER_VALUES,
  allBlocks,
  filteredObject,
  parsePagePeriod,
  PAGE_FILTER_KINDS,
  unlikeFilter,
  type ChosenPeriod,
  type ChoiceField,
  type PagePeriod,
} from './page-filter.js';
export { copiesOver, liveCopies, type CopyGroup, type LiveCopy } from './copies.js';
export { rollupsOf, rollupsOver, rollupText, type Rollup } from './rollup.js';
export {
  deniedIn,
  hiddenColumns,
  hiddenFields,
  mayReadField,
  mayWriteField,
  modelFor,
  seesLess,
} from './field-access.js';
export {
  access,
  allows,
  can,
  readRuleFields,
  rolesOn,
  type Access,
  type RowRule,
} from './permissions.js';
export { COMPANY_TEXT, SEND_REF, SEND_TO_MAX } from './company-text.js';
export { defaultValue } from './defaults.js';
export * from './zone.js';
export * from './named-field.js';
export * from './over-time.js';
export * from './marks.js';
export * from './watch.js';
export { RATE_FIELDS, currencyOf, inAppCurrency } from './currency.js';
export { fromPercent, isPercent, percentPlaces, toPercent, withoutSign } from './percent.js';
export {
  checkExpr,
  decText,
  evaluate,
  exprRefs,
  exprTypeOf,
  ExprError,
  parseExpr,
  plainValue,
  roundDec,
  toDec,
  type Dec,
  type Expr,
  type ExprEnv,
  type ExprScope,
  type ExprType,
  type Value,
} from './expr.js';
export { brokenChecks, checkText, readsOf, type CheckRule, type GuardRule } from './checks.js';
export {
  computePlan,
  computeRows,
  computeTop,
  hasComputed,
  placesOf,
  rowWorkedOut,
  workedOut,
} from './compute.js';
export {
  amendBlocker,
  approvalsNeeded,
  isLocked,
  isReplaced,
  notByNamed,
  notByRan,
  transitionBlockers,
  transitionsFrom,
  transitionValues,
  type Actor,
  type Blocker,
} from './transitions.js';
export * from './files.js';
export {
  MEASURE_FNS,
  parseMeasure,
  parseSides,
  type MeasureFn,
  type MeasureParts,
  type Side,
} from './measure.js';
export * from './labels.js';
export * from './theme.js';
export { ICON_NAMES, type IconName } from './icons.js';
export { optionTones, TONES, type OptionTone } from './tone.js';
export { checkProps, PROP_TYPES } from './components.js';
export { humanize } from './util.js';
export {
  REPEAT_EVERY,
  alongWith,
  amendValues,
  partValues,
  copyValues,
  moveDate,
  nextRepeat,
  repeatDay,
  type CopyMove,
  type RepeatEvery,
} from './copy.js';
export { parseFlow, type FlowStep } from './flow.js';
export { redrawWorkflow, workflowLine, type Redrawn, type RedrawOp } from './redraw.js';
