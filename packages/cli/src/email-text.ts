// SPDX-License-Identifier: AGPL-3.0-or-later
/** One email of the outbox as it reads (faz-39/04). */
import { mailText, type OutboxRow } from '@specdesk/core';

type Email = Omit<OutboxRow, 'file' | 'reply_to'>;

/** Shown in a terminal: it does not get to steer it. */
export const oneLine = (s: string): string => s.replace(/\p{Cc}/gu, ' ');
/** Lines that hold what somebody typed: nothing in them moves or colours the terminal. */
export const plainLines = (s: string): string => s.split('\n').map(oneLine).join('\n');

export function emailText(row: Email, publicUrl?: string): string {
  const text = mailText(row, publicUrl?.replace(/\/+$/, '')).replace(/[^\P{Cc}\n]/gu, '');
  return [
    `To: ${oneLine(row.recipient)}`,
    `Subject: ${oneLine(row.subject)}`,
    ...(row.file_name ? [`File: ${oneLine(row.file_name)}`] : []),
    `Status: ${row.status}${row.sent_at ? ` ${row.sent_at}` : ''}${row.last_error ? `, ${oneLine(row.last_error)}` : ''}`,
    '',
    text.trimEnd() || '(the text is not kept after it is sent)',
  ].join('\n');
}
