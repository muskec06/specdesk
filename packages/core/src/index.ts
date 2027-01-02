// SPDX-License-Identifier: AGPL-3.0-or-later
import { SPEC_VERSION } from '@specdesk/spec';

/** Spec language version supported by this core build. */
export const SUPPORTED_SPEC_VERSION: number = SPEC_VERSION;

export * from './db/index.js';
export * from './schema/index.js';
export * from './migrate/index.js';
export * from './data/index.js';
export * from './platform/index.js';
export * from './hooks/index.js';
export * from './notify/index.js';
export * from './jobs/index.js';
export * from './routes/index.js';
export * from './files/index.js';
export * from './backup/index.js';
export * from './live/index.js';
