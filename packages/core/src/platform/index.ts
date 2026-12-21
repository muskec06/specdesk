// SPDX-License-Identifier: AGPL-3.0-or-later
export { hashPassword, verifyPassword } from './password.js';
export {
  NewerDatabaseError,
  PLATFORM_DDL,
  PLATFORM_SCHEMA_VERSION,
  checkPlatformSchema,
  ensurePlatformSchema,
  platformSchemaVersion,
} from './schema.js';
export {
  PlatformError,
  LIVE_TICKET_SECONDS,
  SESSION_TTL_SECONDS,
  createPlatform,
  type IssueOptions,
  type IssuedToken,
  type KeyInfo,
  type ObjectLimits,
  PLATFORM_CODES,
  type PlatformCode,
  type Platform,
  type Tenant,
  type TokenKind,
  type User,
} from './service.js';
export {
  INTEGRATION_NAME,
  createIntegrations,
  type IntegrationInfo,
  type IntegrationOptions,
  type Integrations,
} from './integrations.js';
export { createRateStore, type RateStore } from './limits.js';
