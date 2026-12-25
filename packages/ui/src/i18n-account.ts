// SPDX-License-Identifier: AGPL-3.0-or-later
/** Texts of the account page and the second step (faz-26/01b): loaded with those screens only. */
import { MESSAGES as APP, fill, type Lang, type MessageKey as AppKey } from './i18n.js';

const en = {
  'account.title': 'My account',
  'account.step': 'Second step at sign-in',
  'account.stepText':
    'After your password you type six digits from an app on your phone. Somebody who only knows your password does not get in.',
  'account.on': 'On since {when}',
  'account.off': 'Off',
  'account.unavailable': 'This server does not offer it yet; whoever runs it sets SECRET_KEY.',
  'account.codesLeft': '{n} recovery codes left',
  'account.codesLow': 'Make new recovery codes before they run out.',
  'account.setUp': 'Set it up',
  'account.newCodes': 'New recovery codes',
  'account.turnOff': 'Turn off',
  'account.turnOffText': 'Your password alone will be enough to sign in again.',
  'account.turnOffRequired':
    'Your organisation asks for a second step: you would have to set it up again at once.',
  'account.newCodesText': 'The old recovery codes stop working.',
  'account.required':
    'Your organisation asks for a second step at sign-in. Set it up once; it takes a minute.',
  'account.password': 'Your password',
  'account.next': 'Next',
  'account.scan':
    'Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and others), add an account and scan this picture.',
  'account.picture': 'QR picture for the authenticator app',
  'account.byHand': 'On this phone, or no camera? Open it in the app or type this key:',
  'account.openApp': 'Open in the app',
  'account.code': 'Six digits the app shows',
  'account.confirm': 'Turn on',
  'account.codesTitle': 'Your recovery codes',
  'account.codesText':
    'Without your phone, each of these gets you in once. They are shown only now: print them or keep them in a password manager, not on the phone.',
  'account.copy': 'Copy',
  'account.copied': 'Copied',
  'account.save': 'Save as a file',
  'account.done': 'I have kept them',
  'account.anyCode': 'Six digits, or a recovery code',
  'account.wrongPassword': 'The password is wrong.',
  'account.wrongCode':
    'This code does not work. Wait for the next one, and check that the clock of the phone is right.',
  'account.late': 'Too many wrong tries. Try again in a while.',
  'account.policy': 'Second step',
  'account.policyTitle': 'Who needs a second step at sign-in?',
  'account.policyText':
    'It counts at once: who has none yet can only set it up. Whoever signs in with the identity provider is left to it.',
  'account.everybody': 'Everybody',
  'account.policyNone': 'optional',
  'account.policySelf': 'You have none yet: you will be asked to set it up next.',
};

export type AccountKey = keyof typeof en;

const tr: Record<AccountKey, string> = {
  'account.title': 'Hesabım',
  'account.step': 'Girişte ikinci adım',
  'account.stepText':
    'Paroladan sonra telefonunuzdaki bir uygulamanın gösterdiği altı rakamı yazarsınız. Yalnızca parolanızı bilen biri giremez.',
  'account.on': '{when} tarihinden beri açık',
  'account.off': 'Kapalı',
  'account.unavailable': 'Bu sunucu bunu henüz sunmuyor; sunucuyu işleten kişi SECRET_KEY ayarlar.',
  'account.codesLeft': '{n} kurtarma kodu kaldı',
  'account.codesLow': 'Bitmeden yeni kurtarma kodları alın.',
  'account.setUp': 'Kur',
  'account.newCodes': 'Yeni kurtarma kodları',
  'account.turnOff': 'Kapat',
  'account.turnOffText': 'Giriş için yeniden yalnızca parolanız yeterli olur.',
  'account.turnOffRequired': 'Kurumunuz ikinci adım istiyor: hemen yeniden kurmanız gerekir.',
  'account.newCodesText': 'Eski kurtarma kodları çalışmaz olur.',
  'account.required': 'Kurumunuz girişte ikinci adım istiyor. Bir kez kurun; bir dakika sürer.',
  'account.password': 'Parolanız',
  'account.next': 'İleri',
  'account.scan':
    'Bir doğrulama uygulaması açın (Google Authenticator, Microsoft Authenticator, 1Password ve benzeri), hesap ekleyin ve bu resmi taratın.',
  'account.picture': 'Doğrulama uygulaması için karekod',
  'account.byHand':
    'Bu telefonda mısınız ya da kamera yok mu? Uygulamada açın veya bu anahtarı yazın:',
  'account.openApp': 'Uygulamada aç',
  'account.code': 'Uygulamanın gösterdiği altı rakam',
  'account.confirm': 'Aç',
  'account.codesTitle': 'Kurtarma kodlarınız',
  'account.codesText':
    'Telefonunuz yanınızda değilken bunların her biri sizi bir kez içeri alır. Yalnızca şimdi gösterilir: yazdırın ya da bir parola yöneticisinde saklayın, telefonda değil.',
  'account.copy': 'Kopyala',
  'account.copied': 'Kopyalandı',
  'account.save': 'Dosyaya kaydet',
  'account.done': 'Sakladım',
  'account.anyCode': 'Altı rakam ya da bir kurtarma kodu',
  'account.wrongPassword': 'Parola yanlış.',
  'account.wrongCode':
    'Bu kod çalışmıyor. Sonraki kodu bekleyin ve telefonun saatinin doğru olduğuna bakın.',
  'account.late': 'Çok fazla yanlış deneme. Bir süre sonra yeniden deneyin.',
  'account.policy': 'İkinci adım',
  'account.policyTitle': 'Girişte ikinci adım kimlere gerekli?',
  'account.policyText':
    'Hemen geçerli olur: henüz kurmamış olan yalnızca kurulumu yapabilir. Kimlik sağlayıcıyla girenler sağlayıcıya bırakılır.',
  'account.everybody': 'Herkes',
  'account.policyNone': 'isteğe bağlı',
  'account.policySelf': 'Sizde henüz yok: hemen ardından kurmanız istenecek.',
};

export const ACCOUNT_MESSAGES: Record<Lang, Record<AccountKey, string>> = { en, tr };

/** Message in `lang` with `{name}` placeholders filled. */
export function t(
  key: AppKey | AccountKey,
  lang: Lang = 'en',
  vars: Record<string, string | number> = {},
): string {
  const own: Partial<Record<string, string>> = ACCOUNT_MESSAGES[lang];
  return fill(own[key] ?? APP[lang][key as AppKey], vars);
}
