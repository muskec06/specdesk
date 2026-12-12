// SPDX-License-Identifier: AGPL-3.0-or-later
import type { FieldType, Operation } from './schema.js';

/** Canonical (normalized) spec model: what the rest of the platform consumes. */
export type I18nText = Record<string, string>;

export interface SelectOption {
  value: string;
  label: I18nText;
}

export interface Field {
  name: string;
  type: FieldType;
  label: I18nText;
  description?: string;
  required: boolean;
  readonly: boolean;
  hidden: boolean;
  unique: boolean;
  index: boolean;
  default?: string | number | boolean;
  computed?: string;
  max_length?: number;
  format?: 'email' | 'phone' | 'url';
  min?: number;
  max?: number;
  precision?: number;
  scale?: number;
  options?: SelectOption[];
  to?: string;
  fields?: Field[];
  accept?: string[];
  multiple?: boolean;
}

export interface ObjectDef {
  name: string;
  label: I18nText;
  description?: string;
  naming?: string;
  title_field?: string;
  fields: Field[];
  permissions: Record<string, Operation[]>;
}

export interface AppDef {
  name: string;
  label: I18nText;
  description?: string;
  roles: string[];
  currency?: string;
}

export interface SpecModel {
  specVersion: 0;
  app: AppDef;
  objects: ObjectDef[];
}
