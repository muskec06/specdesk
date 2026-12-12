// SPDX-License-Identifier: AGPL-3.0-or-later
/** UI languages; spec labels carry their own translations. */
export const LOCALES = { en: 'en-US', tr: 'tr-TR' } as const;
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
  'form.new': 'New {object}',
  'value.yes': 'Yes',
  'value.no': 'No',
  'value.files': '{n} file(s)',
  'value.rows': '{n} row(s)',
  'login.title': 'Sign in',
  'login.email': 'Email',
  'login.password': 'Password',
  'login.tenant': 'Workspace',
  'nav.menu': 'Menu',
  'nav.home': 'Home',
  'nav.main': 'Main navigation',
  'home.title': 'Welcome, {name}',
  'home.hint': 'Pick a list on the left, or press {keys} to jump anywhere.',
  'palette.title': 'Command palette',
  'palette.placeholder': 'Type a command…',
  'palette.goto': 'Go to {object}',
  'palette.new': 'New {object}',
  'palette.none': 'No matching command',
  'theme.toggle': 'Switch light/dark theme',
  'lang.switch': 'Türkçe',
  'session.expired': 'Your session ended; sign in again.',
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
  'form.new': 'Yeni {object}',
  'value.yes': 'Evet',
  'value.no': 'Hayır',
  'value.files': '{n} dosya',
  'value.rows': '{n} satır',
  'login.title': 'Giriş yap',
  'login.email': 'E-posta',
  'login.password': 'Parola',
  'login.tenant': 'Çalışma alanı',
  'nav.menu': 'Menü',
  'nav.home': 'Ana sayfa',
  'nav.main': 'Ana gezinme',
  'home.title': 'Hoş geldin, {name}',
  'home.hint': 'Soldan bir liste seçin ya da her yere gitmek için {keys} tuşlarına basın.',
  'palette.title': 'Komut paleti',
  'palette.placeholder': 'Bir komut yazın…',
  'palette.goto': '{object} listesine git',
  'palette.new': 'Yeni {object}',
  'palette.none': 'Eşleşen komut yok',
  'theme.toggle': 'Açık/koyu temayı değiştir',
  'lang.switch': 'English',
  'session.expired': 'Oturumunuz sona erdi; yeniden giriş yapın.',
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
