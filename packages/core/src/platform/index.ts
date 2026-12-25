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
  ADMIN_ROLE,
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
export { LINK_ROUTE } from './link-route.js';
export {
  LOGO_BYTES,
  ORGANISATION_TEXTS,
  createOrganisations,
  type Organisation,
  type OrganisationLogo,
  type OrganisationText,
  type Organisations,
} from './organisation.js';
export {
  LINK_SECONDS,
  PASSWORD_LENGTH,
  createPeople,
  type LinkKind,
  type LinkResult,
  type People,
  type PeopleOptions,
  type Person,
  type PersonStatus,
} from './people.js';
export {
  CALENDAR_FEEDS_MAX,
  createCalendarFeeds,
  type CalendarFeed,
  type CalendarFeeds,
  type OpenFeed,
} from './calendar-feeds.js';
export {
  EVERYBODY,
  RECOVERY_CODES,
  SECRET_KEY_LENGTH,
  createSecondStep,
  type CodeResult,
  type SecondStep,
  type SecondStepState,
} from './second-step.js';
export {
  SIGN_INS_KEPT,
  createSessions,
  deviceOf,
  newBrowserId,
  type AccountEvent,
  type OwnSession,
  type Sessions,
} from './sessions.js';
export { createRateStore, type RateStore } from './limits.js';
