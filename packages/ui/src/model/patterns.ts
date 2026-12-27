// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The matcher of patterns (D-306), which only a form with one needs: it comes with that form and
 * not with the app. Until it is there the server alone says what does not fit.
 */
import type { ObjectDef } from '@specdesk/spec/browser';

export type Fits = (pattern: string, text: string) => 'yes' | 'more' | 'no';
let known: Fits | undefined;
export const fitsNow = (): Fits | undefined => known;

export const hasPattern = (def: ObjectDef | undefined): boolean =>
  def?.fields.some((f) => f.pattern !== undefined || f.fields?.some((c) => c.pattern)) === true;

export async function loadPatterns(): Promise<void> {
  known ??= (await import('@specdesk/spec/pattern')).fits;
}
