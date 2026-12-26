// SPDX-License-Identifier: AGPL-3.0-or-later
/** Apart from the other fields: only component views of apps use it, and Radix' popup list is big. */
import * as SelectPrimitive from '@radix-ui/react-select';
import { field } from './fields.js';
import { Icon } from './icon.js';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  options: SelectOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  'aria-label'?: string;
}

export function Select({
  options,
  value,
  onValueChange,
  placeholder,
  disabled,
  invalid = false,
  id,
  ...aria
}: SelectProps) {
  return (
    <SelectPrimitive.Root
      {...(value === undefined ? {} : { value })}
      {...(onValueChange ? { onValueChange } : {})}
      {...(disabled === undefined ? {} : { disabled })}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-invalid={invalid || undefined}
        className={field('inline-flex items-center justify-between', 'h-row')}
        {...aria}
      >
        <SelectPrimitive.Value {...(placeholder === undefined ? {} : { placeholder })} />
        <SelectPrimitive.Icon aria-hidden>
          <Icon name="chevron_down" className="text-muted" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          className="sd-pop-in z-50 min-w-[8rem] rounded-sd-sm border border-border bg-surface shadow-lg"
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                className="cursor-default rounded-sd-sm px-2 py-1.5 text-sm outline-none touch:py-3 data-[highlighted]:bg-accent-soft"
              >
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
