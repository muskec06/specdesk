// SPDX-License-Identifier: AGPL-3.0-or-later
/** Node-only entry (`@specdesk/ui/node`): never imported by the browser bundle. */
export { createRecordSource } from './record-source.js';
export { createHttpSource } from '../model/http-source.js';
export { loadRepeats } from '../model/repeats.js';
export { sayAgain, sayIssue, sayIssueAt } from '../model/say-error.js';
export { sayImport } from '../model/import-words.js';
export { noticeTitle } from '../model/inbox.js';
export { activityModels } from '../model/activity.js';
export { periodLabel } from '../model/format.js';
export { fillSilence, loadSilence } from '../model/silence.js';
export { watchModels, type WatchModel } from '../model/watch-texts.js';
export { alertNotice, type AlertFound } from '../model/alert-notice.js';
export { printZpl, ZPL_DPI, type ZplDpi } from './zpl.js';
export { watchNotice } from '../model/watch-notice.js';
export { historyCheckView, historyNotice } from '../model/history-check.js';
export { loadDeleted } from '../model/trash.js';
export { loadWork, type WorkViewModel } from '../model/work.js';
export { loadProposals, type ProposalsViewModel } from '../model/proposals.js';
export { loadSearch, type SearchViewModel } from '../model/search.js';
export { addPeriods, periodStart } from '../model/dashboard.js';
export { loadDashboard } from '../model/dashboard.js';
export type {
  BlockModel,
  ChartModel,
  ChartPoint,
  DashboardModel,
  KpiModel,
} from '../model/dashboard-models.js';
export { pageFilters } from '../model/page-filters.js';
export { OPEN, PICK, openOf, openedPage, pickOf } from '../model/picks.js';
export { MAIL_ROWS, reportMail } from '../text/report-mail.js';
export { reportSheet } from '../text/report-sheet.js';
export { loadGanttView, type GanttViewModel } from '../model/gantt.js';
export { loadTree, type TreeLevel, type TreeNode } from '../model/tree.js';
export { loadReportView, type ReportViewModel } from '../model/report.js';
export { defaultPrint, loadPrintView, printViews, type PrintViewModel } from '../model/print.js';
export {
  companyLogo,
  createPdfRenderer,
  pdfPageCount,
  printPdf,
  readLogo,
  type Paper,
  type PdfLogo,
  type PdfOptions,
} from './pdf.js';
export { reportPaper, reportPdf, type ReportPaper } from './report-pdf.js';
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
  renderGantt,
  renderPrint,
  renderReport,
  renderTree,
  renderDashboard,
  renderInbox,
  renderIntegrations,
  renderEmail,
  renderMessage,
  renderAccount,
  renderOrganisation,
  renderPeople,
  renderProposals,
  renderPublicForm,
  renderDeleted,
  renderRepeats,
  renderWork,
  renderSearch,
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
  loadFormView,
  loadRelated,
  formStart,
  prefillOf,
  RELATED_LIMIT,
  type RelatedListModel,
  type FormViewModel,
} from '../model/form-view.js';
export {
  listView,
  loadListView,
  runBulk,
  savedKey,
  type BulkAction,
  type BulkResult,
  type ListViewModel,
} from '../model/list-view.js';
export { findView, navGroups, navigation, type ViewOptions } from '../model/views.js';
export { sampleSignals } from '../model/signal-values.js';
export {
  SourceError,
  type SignalValue,
  type DataSource,
  type PublicForm,
} from '../model/source.js';
export {
  INBOX_SIZE,
  inboxView,
  loadInbox,
  type InboxItem,
  type InboxViewModel,
} from '../model/inbox.js';
export {
  integrationsView,
  type IntegrationRow,
  type IntegrationsViewModel,
} from '../model/integrations.js';
export { fillMessage, loadMessage } from '../model/send.js';
export { accountView } from '../model/account.js';
export { organisationView } from '../model/organisation.js';
export { peopleView, type PeopleViewModel, type PersonRow } from '../model/people.js';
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
  newFieldsOps,
  NO_FIELD,
  editOps,
  headOps,
  moveOps,
  objectFields,
  objectHead,
  removeFieldOps,
  renameOps,
  renderObjectFields,
  optionListOps,
  settingOps,
  settingsOf,
  type FieldEdit,
  type FieldRow,
  type PatchOp,
} from '../model/object-editor.js';
export {
  newViewOps,
  addSectionOps,
  formLayout,
  kanbanOps,
  kanbanSettings,
  listOps,
  moveFieldOps,
  moveSectionOps,
  newLayoutOps,
  openView,
  removeSectionOps,
  sectionOps,
  listSettings,
  objectViews,
  removeViewOps,
  renderViews,
  viewRoute,
  type FormSection,
  type KanbanSettings,
  type ListSettings,
  type OpenView,
  type SortKey,
  type ViewRow,
} from '../model/view-editor.js';
export {
  measureLabel,
  reportOps,
  reportSettings,
  type ReportSettings,
} from '../model/view-editor-paper.js';
export {
  OPS,
  addTransitionOps,
  finalOps,
  finalStates,
  initialOps,
  newWorkflowOps,
  permissionOps,
  permissionRows,
  removeTransitionOps,
  renderAccess,
  transitionOps,
  workflowDiagram,
  workflowOf,
  type PermissionRow,
  type Transition,
  type TransitionEdit,
  type Workflow,
} from '../model/access-editor.js';
export { renderRules, renderUnique, rulesOf, uniqueOf } from '../model/check-editor.js';
export {
  BLOCK_KINDS,
  BLOCK_SETTINGS,
  addBlockOps,
  linkOps,
  blockOps,
  moveBlockOps,
  newBlock,
  newPageOps,
  pageNames,
  pageOf,
  moveRowOps,
  pageOps,
  removeBlockOps,
  removeRowOps,
  renderPage,
  tabOps,
  type BlockKind,
  type BlockRow,
  type PageInfo,
  type TabRow,
} from '../model/page-editor.js';
export {
  addGroupOps,
  groupOps,
  menuChoices,
  menuOf,
  moveGroupOps,
  moveItemOps,
  hiddenOf,
  putOnMenuOps,
  removeGroupOps,
  renderMenu,
  type MenuGroupRow,
} from '../model/menu-editor.js';
export {
  clearComponents,
  componentModule,
  registerComponent,
  type ComponentContext,
  type ComponentData,
  type ComponentModule,
  type SignalNow,
  asObject,
} from '../model/components.js';
export { loadRecordSignals } from '../model/record-signals.js';
