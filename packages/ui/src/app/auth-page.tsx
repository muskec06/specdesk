// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState, type FormEventHandler, type ReactNode } from 'react';
import { cn } from '../cn.js';
import { BrandMark } from '../components/logo.js';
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
  /** Room for a form that asks more than an email. */
  wide?: boolean;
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
  wide,
  onSubmit,
  children,
}: AuthPageProps & { brand: Brand | null }) {
  const name = brand ? label(brand.label, lang) : '';
  const mark = (large: boolean) =>
    brand ? (
      <BrandMark theme={brand.theme} url={source.assetUrl} name={name} large={large} />
    ) : null;
  return (
    <main className="flex min-h-screen bg-surface text-text">
      {/* The brand's half; a phone shows the mark and name above the form instead. */}
      <div className="sd-brand relative hidden w-[46%] flex-col overflow-hidden bg-nav p-12 text-nav-on lg:flex">
        <div className="relative">{mark(true)}</div>
        <Sketch />
        <p className="relative mt-auto text-4xl font-semibold tracking-tight">{name}</p>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <form
          onSubmit={onSubmit}
          noValidate={wide}
          className={cn('flex w-full flex-col gap-4', wide ? 'max-w-lg py-6' : 'max-w-sm')}
          aria-labelledby="login-title"
        >
          <div className="flex items-center gap-3 lg:hidden">
            {brand && brand.theme?.logo && !brand.theme.icon ? (
              <span className="rounded-sd-sm bg-nav p-1.5">{mark(false)}</span>
            ) : (
              mark(false)
            )}
            <p className="font-semibold">{name}</p>
          </div>
          {title ? (
            <h1 id="login-title" className="mb-1 text-2xl font-semibold">
              {title}
            </h1>
          ) : null}
          {children}
        </form>
      </div>
    </main>
  );
}

/** An outline of the app behind the name: a window with a menu, numbers and rows. */
function Sketch() {
  const bar = 'rounded-full bg-nav-on/20';
  return (
    <div
      aria-hidden="true"
      className="absolute top-1/4 left-[24%] flex h-80 w-[36rem] gap-5 rounded-sd border border-nav-on/15 bg-nav-on/5 p-5"
    >
      <div className="flex w-24 flex-col gap-3 pt-1">
        {[70, 90, 55, 80, 60].map((w, i) => (
          <span
            key={w}
            className={cn('h-2', bar, i === 1 && 'bg-nav-mark')}
            style={{ width: `${w}%` }}
          />
        ))}
      </div>
      <div className="flex flex-1 flex-col gap-4">
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="flex h-16 flex-col justify-between rounded-sd-sm bg-nav-on/10 p-3"
            >
              <span className={cn('h-1.5 w-10', bar)} />
              <span className="h-3 w-14 rounded-full bg-nav-on/50" />
            </span>
          ))}
        </div>
        {[92, 78, 86, 70, 82].map((w) => (
          <span key={w} className="flex items-center gap-3 border-b border-nav-on/10 pb-3">
            <span className="h-2 w-2 rounded-full bg-nav-mark" />
            <span className={cn('h-2', bar)} style={{ width: `${w - 30}%` }} />
            <span className={cn('ml-auto h-2 w-12', bar)} />
          </span>
        ))}
      </div>
    </div>
  );
}
