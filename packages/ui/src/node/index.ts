// SPDX-License-Identifier: AGPL-3.0-or-later
/** Node-only entry (`@specdesk/ui/node`): never imported by the browser bundle. */
export { createRecordSource } from './record-source.js';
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
} from '../model/dashboard.js';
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
} from '../model/calendar.js';
export {
  renderBoard,
  renderCalendar,
  renderDashboard,
  renderInbox,
  renderForm,
  renderList,
  renderNav,
  table,
} from '../text/render.js';
export {
  BOARD_LIMIT,
  boardQuery,
  boardView,
  loadBoardView,
  moveCard,
  type BoardCard,
  type BoardColumn,
  type BoardViewModel,
} from '../model/board.js';
export {
  formView,
  listView,
  loadFormView,
  loadListView,
  findView,
  navGroups,
  loadRelated,
  prefillOf,
  RELATED_LIMIT,
  type RelatedListModel,
  runBulk,
  savedKey,
  type BulkAction,
  type BulkResult,
  navigation,
  type FormViewModel,
  type ListViewModel,
  type ViewOptions,
} from '../model/views.js';
export { SourceError, type DataSource } from '../model/source.js';
export {
  INBOX_SIZE,
  inboxView,
  loadInbox,
  type InboxItem,
  type InboxViewModel,
} from '../model/inbox.js';
export {
  renderStudio,
  studioFile,
  studioModel,
  type StudioCheck,
  type StudioDiagnostic,
  type StudioItem,
  type StudioKind,
  type StudioViewModel,
} from '../model/studio.js';
export {
  addFieldOps,
  editOps,
  headOps,
  moveOps,
  objectFields,
  objectHead,
  removeFieldOps,
  renameOps,
  renderObjectFields,
  settingOps,
  settingsOf,
  type FieldEdit,
  type FieldRow,
  type PatchOp,
} from '../model/object-editor.js';
export {
  addListViewOps,
  listOps,
  listSettings,
  objectViews,
  removeViewOps,
  renderViews,
  viewRoute,
  type ListSettings,
  type SortKey,
  type ViewRow,
} from '../model/view-editor.js';
