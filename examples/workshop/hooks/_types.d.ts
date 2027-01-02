import type { FileRef, HookRecord } from '@specdesk/core';

/**
 * What the records of this app hold. Written by `specdesk types`; do not edit.
 * Decimals and money are text ("12.50"), dates too; links are ids.
 */
export interface Objects {
  fault: Fault;
  machine: Machine;
}

/** What the routes of hooks/_routes.ts take and give. */
export interface Routes {
  next_repairs: { takes: NextRepairsTakes; gives: NextRepairsGives[] };
  inspect_hall: { takes: InspectHallTakes; gives: InspectHallGives };
}

export interface Fault extends HookRecord<"start" | "finish"> {
  title: string;
  machine: string;
  readonly hall: "north" | "south" | null;
  weight: "runs" | "slow" | "stops";
  fitter: string | null;
  note: string | null;
  status: "reported" | "repair" | "done" | null;
}

export interface Machine extends HookRecord {
  name: string;
  hall: "north" | "south";
  place_x: string | null;
  place_y: string | null;
  photo: FileRef | null;
  max_temperature: number;
  max_speed: number;
  readonly open_faults: number | null;
}

export interface NextRepairsTakes {
  hall: "north" | "south" | null;
  limit: number;
}

export interface NextRepairsGives {
  machine: string;
  name: string;
  open: number;
  worst: "runs" | "slow" | "stops";
  fault: string;
  days: number;
}

export interface InspectHallTakes {
  hall: "north" | "south";
  title: string;
  due: string;
}

export interface InspectHallGives {
  written: number;
  there: number;
}
