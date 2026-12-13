// SPDX-License-Identifier: AGPL-3.0-or-later
/** Node-only entry (`@specdesk/ui/node`): never imported by the browser bundle. */
export { createRecordSource } from './record-source.js';
export { renderBoard, renderForm, renderList, renderNav, table } from '../text/render.js';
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
