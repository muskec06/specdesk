// SPDX-License-Identifier: AGPL-3.0-or-later
// Component views run on this module: an app that has some loads all of it with them (main.tsx),
// so the models of screens that load later give only their types (D-247).
export { cn } from './cn.js';
export { LANGS, LOCALES, MESSAGES, label, t, type Lang, type MessageKey } from './i18n.js';
export {
  Button,
  IconButton,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
  type IconButtonProps,
} from './components/button.js';
export {
  Checkbox,
  Input,
  NativeSelect,
  Textarea,
  type CheckboxProps,
  type InputProps,
  type TextareaProps,
} from './components/fields.js';
export { Select, type SelectOption, type SelectProps } from './components/select.js';
export {
  Badge,
  EmptyState,
  ErrorState,
  Spinner,
  type EmptyStateProps,
  type ErrorStateProps,
  type Tone,
} from './components/feedback.js';
export { Icon, type UiIconName } from './components/icon.js';
export {
  Dialog,
  DropdownMenu,
  Tooltip,
  type DialogProps,
  type MenuItem,
} from './components/overlays.js';
export {
  alignOf,
  formatValue,
  periodLabel,
  recordTitle,
  type FormatOptions,
} from './model/format.js';
export {
  SourceError,
  type AggregateRow,
  type ReportData,
  type ApiIssue,
  type AppSource,
  type AuditEntry,
  type DataSource,
  type DocLike,
  type IntegrationItem,
  type ListPage,
  type Me,
  type Member,
  type SavedFilter,
  type SavedFilterInput,
  type Session,
} from './model/source.js';
export { createHttpSource, type HttpSourceOptions } from './model/http-source.js';
export type { LinkInfo, LinkResult, PeopleData, PersonItem } from './model/source-people.js';
export {
  MAX_DEFAULT_COLUMNS,
  defaultColumns,
  linkTargets,
  loadTitles,
  findView,
  listQuery,
  listViews,
  navGroups,
  navigation,
  type Cell,
  type Column,
  type NavGroup,
  type NavItem,
  type ViewOptions,
  type ViewTab,
} from './model/views.js';
export {
  formView,
  loadFormData,
  partsOf,
  loadFormView,
  loadRelated,
  copyHref,
  formStart,
  prefillOf,
  RELATED_LIMIT,
  type RelatedListModel,
  type FormField,
  type FormSectionModel,
  type FormViewModel,
} from './model/form-view.js';
export {
  listView,
  loadListView,
  runBulk,
  savedKey,
  type BulkAction,
  type BulkResult,
  type ListViewModel,
} from './model/list-view.js';
export { addPeriods, periodStart } from './model/dashboard.js';
export { loadDashboard } from './model/dashboard.js';
export type {
  BlockModel,
  ChartModel,
  ChartPoint,
  DashboardModel,
  KpiModel,
} from './model/dashboard-models.js';
export type {
  CalendarDay,
  CalendarEvent,
  CalendarMode,
  CalendarViewModel,
} from './model/calendar.js';
export type { ReportViewModel } from './model/report.js';
export type { PrintViewModel } from './model/print.js';
export type { BoardCard, BoardColumn, BoardViewModel } from './model/board.js';
export { App, type AppProps } from './app/app.js';
/** Of the UI itself: what it holds changes without notice. Views use `view-records.js` (D-417). */
export { useApp, type AppState, type Theme } from './app/context.js';
export {
  FILTER_OPS,
  addFilter,
  filterKey,
  filterableFields,
  operatorsFor,
  pageQuery,
  parseFilters,
  removeFilter,
  sortOf,
  toggleSort,
  matches,
  withDefaults,
  type Filter,
  type FilterOp,
  type SortDir,
} from './model/filters.js';
export {
  INBOX_SIZE,
  inboxView,
  loadInbox,
  type InboxItem,
  type InboxViewModel,
} from './model/inbox.js';
export type { IntegrationRow, IntegrationsViewModel } from './model/integrations.js';
export type { PeopleViewModel, PersonRow } from './model/people.js';
export {
  loadSearch,
  searchGroups,
  type SearchGroupModel,
  type SearchHitModel,
  type SearchViewModel,
} from './model/search.js';
export { loadWork, type WorkItem, type WorkViewModel } from './model/work.js';
export {
  loadProposals,
  proposalLines,
  proposalModels,
  type ProposalModel,
  type ProposalsViewModel,
} from './model/proposals.js';
export {
  clearComponents,
  componentModule,
  registerComponent,
  type ComponentContext,
  type ComponentData,
  type ComponentModule,
  type SignalNow,
  type WidgetProps,
} from './model/components.js';
export {
  clearComponentViews,
  registerComponentView,
  type ComponentViewProps,
} from './app/component-view.js';
export { Link, type LinkProps } from './app/screen-link.js';
export { useSignal } from './app/follow-signals.js';
export { useLook, type Look } from './app/look.js';
export {
  Problems,
  Steps,
  useActions,
  useRecord,
  useRecords,
  type ViewActions,
  type ViewProblem,
  type ViewRecord,
  type ViewRecords,
  type ViewStep,
} from './app/view-records.js';
export {
  useCall,
  useRoute,
  type RouteTypes,
  type ViewCall,
  type ViewRoute,
} from './app/view-routes.js';
export { COMPONENTS_BASE, loadComponentBundle, shareModules } from './app/component-bundle.js';
