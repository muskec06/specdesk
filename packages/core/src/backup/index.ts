// SPDX-License-Identifier: AGPL-3.0-or-later
export {
  BACKUP_CODES,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  backupDb,
  readBackupHeader,
  restoreDb,
  type BackupHeader,
  type BackupSummary,
  type RestoreResult,
} from './backup.js';
