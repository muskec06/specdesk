// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ThemeDef } from '@specdesk/spec/browser';
import { cn } from '../cn.js';

/** What an app shows itself with: its theme and where its files are. */
export interface BrandProps {
  theme: ThemeDef | undefined;
  /** URL of a file under the app's assets/; no picture without it. */
  url: ((path: string) => string) | undefined;
}

/**
 * The app's mark on the sidebar and the sign-in page (faz-12/01, faz-21/01b): the square
 * `theme.icon`, else the logo, else the first letter of the name on the accent. The sidebar is
 * dark in both modes unless the theme says `light`: there `logo_dark` shows, or the logo on a
 * light plate, so dark lettering stays readable (D-203).
 */
export function BrandMark({
  theme,
  url,
  name,
  large,
}: BrandProps & { name: string; large?: boolean }) {
  const box = large ? 'h-11 w-11 text-xl' : 'h-8 w-8 text-sm';
  if (url && theme?.icon)
    return <img src={url(theme.icon)} alt="" className={cn('shrink-0 rounded-sd-sm', box)} />;
  if (url && theme?.logo) {
    const size = cn('w-auto object-contain', large ? 'h-9 max-w-40' : 'h-7 max-w-28');
    const plate = 'rounded-sd-sm bg-white p-1';
    const light = <img src={url(theme.logo)} alt="" className={size} />;
    const dark = (
      <img
        src={url(theme.logo_dark ?? theme.logo)}
        alt=""
        className={cn(size, !theme.logo_dark && plate)}
      />
    );
    if (theme.sidebar !== 'light') return dark;
    return (
      <>
        <span className="in-data-[theme=dark]:hidden">{light}</span>
        <span className="hidden in-data-[theme=dark]:block">{dark}</span>
      </>
    );
  }
  return (
    <span
      aria-hidden="true"
      data-initials={name.trim().charAt(0).toUpperCase()}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-sd-sm bg-accent font-semibold text-accent-text before:content-[attr(data-initials)]',
        box,
      )}
    />
  );
}
