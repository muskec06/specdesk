// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState, type FormEventHandler, type ReactNode } from 'react';
import { Logo } from '../components/logo.js';
import { label, type Lang } from '../i18n.js';
import type { AppSource, Brand } from '../model/source.js';
import { useAppTheme } from './theme.js';

/** App name, logo and theme before sign-in; null until known. */
export function useBrand(source: AppSource): Brand | null {
  const [brand, setBrand] = useState<Brand | null>(null);
  useEffect(() => {
    let live = true;
    source
      .brand?.()
      .then((b) => live && setBrand(b))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source]);
  useAppTheme(brand?.theme);
  return brand;
}

export interface AuthPageProps {
  source: AppSource;
  lang: Lang;
  title: string;
  /** The caller's brand, when it has asked for it already. */
  brand?: Brand | null;
  onSubmit: FormEventHandler;
  children: ReactNode;
}

/** The card of the pages before sign-in: sign-in, choose a password. */
export function AuthPage({ brand, ...props }: AuthPageProps) {
  return brand === undefined ? <OwnBrand {...props} /> : <Card {...props} brand={brand} />;
}

function OwnBrand(props: Omit<AuthPageProps, 'brand'>) {
  return <Card {...props} brand={useBrand(props.source)} />;
}

function Card({
  source,
  lang,
  title,
  brand,
  onSubmit,
  children,
}: AuthPageProps & { brand: Brand | null }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-4">
      <form
        onSubmit={onSubmit}
        className="flex w-full max-w-sm flex-col gap-4 rounded-sd border border-border bg-surface p-7 shadow-lg shadow-black/5"
        aria-labelledby="login-title"
      >
        {brand ? (
          <div className="flex items-center gap-2">
            <Logo theme={brand.theme} url={source.assetUrl} className="h-8 max-w-32" />
            <p className="font-semibold">{label(brand.label, lang)}</p>
          </div>
        ) : null}
        <h1 id="login-title" className="text-lg font-semibold">
          {title}
        </h1>
        {children}
      </form>
    </main>
  );
}
