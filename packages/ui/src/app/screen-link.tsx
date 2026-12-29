// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router';

export interface LinkProps {
  /** What `ctx.href` gave: an address of the app. Without one the text stands alone. */
  to: string | undefined;
  className?: string;
  children: ReactNode;
}

/** A link of an app's component (D-339): opens a screen without loading the page anew. */
export function Link({ to, className, children }: LinkProps) {
  // Only screens of this app: an address that came with a record cannot lead elsewhere.
  if (!to || !/^\/(?![/\\])/.test(to)) return <span className={className}>{children}</span>;
  return (
    <RouterLink to={to} className={className}>
      {children}
    </RouterLink>
  );
}
