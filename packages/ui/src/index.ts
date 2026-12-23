// SPDX-License-Identifier: AGPL-3.0-or-later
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
  Select,
  Textarea,
  type CheckboxProps,
  type InputProps,
  type SelectOption,
  type SelectProps,
  type TextareaProps,
} from './components/fields.js';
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
export { alignOf, formatValue, recordTitle, type FormatOptions } from './model/format.js';
export {
  SourceError,
  createHttpSource,
  type AggregateRow,
  type ReportData,
  type ApiIssue,
  type AppSource,
  type AuditEntry,
  type DataSource,
  type DocLike,
  type HttpSourceOptions,
  type IntegrationItem,
  type LinkInfo,
  type LinkResult,
  type PeopleData,
  type PersonItem,
  type ListPage,
  type Me,
  type Member,
  type SavedFilter,
  type SavedFilterInput,
  type Session,
} from './model/source.js';
export {
  MAX_DEFAULT_COLUMNS,
  defaultColumns,
  formView,
  linkTargets,
  listView,
  loadFormData,
  loadFormView,
  loadListView,
  loadTitles,
  findView,
  listQuery,
  listViews,
  navGroups,
  loadRelated,
  copyHref,
  copyValues,
  formStart,
  prefillOf,
  RELATED_LIMIT,
  type RelatedListModel,
  runBulk,
  savedKey,
  type BulkAction,
  type BulkResult,
  navigation,
  type Cell,
  type Column,
  type FormField,
  type FormSectionModel,
  type FormViewModel,
  type ListViewModel,
  type NavGroup,
  type NavItem,
  type ViewOptions,
  type ViewTab,
} from './model/views.js';
export {
  addPeriods,
  loadDashboard,
  periodLabel,
  periodStart,
  type BlockModel,
  type ChartModel,
  type ChartPoint,
  type DashboardModel,
  type KpiModel,
} from './model/dashboard.js';
export {
  CALENDAR_LIMIT,
  addDays,
  calendarQueries,
  calendarRange,
  calendarState,
  calendarView,
  loadCalendarView,
  reschedule,
  type CalendarDay,
  type CalendarEvent,
  type CalendarMode,
  type CalendarViewModel,
} from './model/calendar.js';
export { loadReportView, type ReportViewModel } from './model/report.js';
export { defaultPrint, loadPrintView, printViews, type PrintViewModel } from './model/print.js';
export {
  renderBoard,
  renderPrint,
  renderReport,
  renderCalendar,
  renderDashboard,
  renderInbox,
  renderIntegrations,
  renderPeople,
  renderProposals,
  renderWork,
  renderSearch,
  renderForm,
  renderList,
  renderNav,
  table,
} from './text/render.js';
export {
  BOARD_LIMIT,
  boardQuery,
  boardView,
  loadBoardView,
  moveCard,
  type BoardCard,
  type BoardColumn,
  type BoardViewModel,
} from './model/board.js';
export { App, type AppProps } from './app/app.js';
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
export {
  integrationsView,
  type IntegrationRow,
  type IntegrationsViewModel,
} from './model/integrations.js';
export { peopleView, type PeopleViewModel, type PersonRow } from './model/people.js';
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
} from './model/components.js';
export {
  clearComponentViews,
  registerComponentView,
  type ComponentViewProps,
} from './app/component-view.js';
export { COMPONENTS_BASE, loadComponentBundle, shareModules } from './app/component-bundle.js';
