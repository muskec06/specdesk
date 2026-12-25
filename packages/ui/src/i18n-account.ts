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
  'account.newPassword': 'New password',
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
  'account.changePassword': 'Change password',
  'account.passwordText': 'Your other sessions end when you change it.',
  'account.passwordChanged': 'The password was changed. Your other sessions have ended.',
  'account.sessions': 'Where you are signed in',
  'account.since': 'since {when}',
  'account.lastUsed': 'last used {when}',
  'account.sso': 'identity provider',
  'account.current': 'this browser',
  'account.unknownDevice': 'Unknown device',
  'account.end': 'End',
  'account.endOf': 'End {device}',
  'account.endOthers': 'End all others',
  'account.events': 'Recent sign-ins',
  'account.eventsText': 'Something here was not you? Change your password.',
  'account.byAdmin': 'by an admin',
  'account.event.signed_in': 'Signed in',
  'account.event.refused_password': 'Wrong password',
  'account.event.refused_code': 'Wrong code',
  'account.event.password': 'Password chosen',
  'account.event.second_step_on': 'Second step turned on',
  'account.event.second_step_off': 'Second step turned off',
  'account.event.second_step_codes': 'New recovery codes',
  'account.signInsOf': 'Sign-ins of {name}',
  'account.noSignIns': 'None yet.',
  'account.rules': 'Sign-in rules',
  'account.mailNew': 'Email people about a sign-in from a browser not seen before',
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
  'account.newPassword': 'Yeni parola',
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
  'account.changePassword': 'Parolayı değiştir',
  'account.passwordText': 'Değiştirince diğer oturumlarınız kapanır.',
  'account.passwordChanged': 'Parola değişti. Diğer oturumlarınız kapandı.',
  'account.sessions': 'Açık oturumlarınız',
  'account.since': '{when} tarihinden beri',
  'account.lastUsed': 'son kullanım {when}',
  'account.sso': 'kimlik sağlayıcı',
  'account.current': 'bu tarayıcı',
  'account.unknownDevice': 'Bilinmeyen cihaz',
  'account.end': 'Kapat',
  'account.endOf': '{device} oturumunu kapat',
  'account.endOthers': 'Diğerlerinin hepsini kapat',
  'account.events': 'Son girişler',
  'account.eventsText': 'Burada siz olmayan bir şey mi var? Parolanızı değiştirin.',
  'account.byAdmin': 'bir yönetici',
  'account.event.signed_in': 'Giriş yapıldı',
  'account.event.refused_password': 'Yanlış parola',
  'account.event.refused_code': 'Yanlış kod',
  'account.event.password': 'Parola belirlendi',
  'account.event.second_step_on': 'İkinci adım açıldı',
  'account.event.second_step_off': 'İkinci adım kapatıldı',
  'account.event.second_step_codes': 'Yeni kurtarma kodları',
  'account.signInsOf': '{name}: girişler',
  'account.noSignIns': 'Henüz yok.',
  'account.rules': 'Giriş kuralları',
  'account.mailNew': 'Daha önce görülmemiş bir tarayıcıdan girilince kişiye e-posta gönder',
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
