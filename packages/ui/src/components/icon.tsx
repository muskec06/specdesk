// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { ICON_PATHS, type UiIconName } from './icon-paths.js';

export type { UiIconName };

/** A line icon in the text color; decorative, so the text or label beside it names the thing. */
export function Icon({ name, className }: { name: UiIconName; className?: string | undefined }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn('h-4 w-4 shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-icon={name}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
