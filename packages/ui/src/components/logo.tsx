// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ThemeDef } from '@specdesk/spec/browser';
import { cn } from '../cn.js';

/**
 * The app theme's logo (faz-12/01). In dark mode: `logo_dark`, else the same picture on a light
 * plate, so dark lettering stays readable (D-203).
 */
export function Logo({
  theme,
  url,
  className,
}: {
  theme: ThemeDef | undefined;
  /** URL of a file under the app's assets/; no logo without it. */
  url: ((path: string) => string) | undefined;
  className?: string;
}) {
  if (!theme?.logo || !url) return null;
  const base = cn('w-auto object-contain', className);
  if (!theme.logo_dark)
    return (
      <img
        src={url(theme.logo)}
        alt=""
        className={cn(
          base,
          'in-data-[theme=dark]:rounded-sd-sm in-data-[theme=dark]:bg-white in-data-[theme=dark]:p-1',
        )}
      />
    );
  return (
    <>
      <img src={url(theme.logo)} alt="" className={cn(base, 'in-data-[theme=dark]:hidden')} />
      <img
        src={url(theme.logo_dark)}
        alt=""
        className={cn(base, 'hidden in-data-[theme=dark]:block')}
      />
    </>
  );
}
