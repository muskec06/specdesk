// SPDX-License-Identifier: AGPL-3.0-or-later
/** Accounts the UI scenario server creates (one tenant, one role each). */
export const PASSWORD = 'purchasing-pw';
export const USERS = [
  ['rita@example.com', 'Rita Requester', 'requester'],
  ['bob@example.com', 'Bob Buyer', 'buyer'],
  ['ada@example.com', 'Ada Approver', 'approver'],
  ['olga@example.com', 'Olga Owner', 'admin'],
] as const;
