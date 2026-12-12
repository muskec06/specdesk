// SPDX-License-Identifier: AGPL-3.0-or-later
/** UI languages; spec labels carry their own translations. */
export const LANGS = ['en', 'tr'] as const;
export type Lang = (typeof LANGS)[number];

const en = {
  'action.cancel': 'Cancel',
  'action.close': 'Close',
  'action.create': 'New',
  'action.delete': 'Delete',
  'action.retry': 'Try again',
  'action.save': 'Save',
  'action.signIn': 'Sign in',
  'action.signOut': 'Sign out',
  'state.empty': 'Nothing here yet',
  'state.error': 'Something went wrong',
  'state.loading': 'Loading…',
  'select.placeholder': 'Choose…',
  'list.count': '{shown} of {total}',
} as const;

export type MessageKey = keyof typeof en;

const tr: Record<MessageKey, string> = {
  'action.cancel': 'Vazgeç',
  'action.close': 'Kapat',
  'action.create': 'Yeni',
  'action.delete': 'Sil',
  'action.retry': 'Tekrar dene',
  'action.save': 'Kaydet',
  'action.signIn': 'Giriş yap',
  'action.signOut': 'Çıkış yap',
  'state.empty': 'Henüz kayıt yok',
  'state.error': 'Bir sorun oluştu',
  'state.loading': 'Yükleniyor…',
  'select.placeholder': 'Seçin…',
  'list.count': '{shown} / {total}',
};

export const MESSAGES: Record<Lang, Record<MessageKey, string>> = { en, tr };

/** Message in `lang` with `{name}` placeholders filled. */
export function t(
  key: MessageKey,
  lang: Lang = 'en',
  vars: Record<string, string | number> = {},
): string {
  return MESSAGES[lang][key].replace(/\{(\w+)\}/g, (m, k: string) =>
    k in vars ? String(vars[k]) : m,
  );
}

/** A spec label in `lang`, falling back to English, then any language. */
export function label(text: Record<string, string>, lang: Lang = 'en'): string {
  return text[lang] ?? text['en'] ?? Object.values(text)[0] ?? '';
}
