import type { HookRecord } from '@specdesk/core';

/**
 * What the records of this app hold. Written by `specdesk types`; do not edit.
 * Decimals and money are text ("12.50"), dates too; links are ids.
 */
export interface Objects {
  customer: Customer;
  loan: Loan;
  tool: Tool;
}

export interface Customer extends HookRecord {
  name: string;
}

export interface Loan extends HookRecord<"lend" | "take_back"> {
  customer: string;
  tool: string;
  lent_on: string;
  due: string | null;
  back_on: string | null;
  fee: string | null;
  status: "reserved" | "lent" | "returned" | null;
}

export interface Tool extends HookRecord {
  name: string;
  day_price: string;
  max_days: number;
}
