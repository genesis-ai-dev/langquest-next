/**
 * What an alert says on the lock screen, in the language the app shows on that phone
 * (docs/decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md, docs/localization.md). It says only that
 * something is new and where: never a language's name, a passage or a person. Each line calls the Inbox what that
 * language's catalog does (`screens.inbox_home`; scripts/pushWords.test.ts), and a new language of the app does not
 * compile until it has one.
 */
import type { UiLanguage } from '@langquest-next/core';

export const PUSH_WORDS: Record<UiLanguage, string> = {
  en: 'You have an update in your inbox.',
  es: 'Tienes una novedad en tu bandeja de entrada.',
  pt: 'Você tem uma novidade na sua caixa de entrada.',
  fr: 'Vous avez du nouveau dans votre boîte de réception.',
  ar: 'لديك تحديث في صندوق الوارد.',
  sw: 'Una taarifa mpya kwenye kikasha chako.',
  ha: 'Kuna da sabon labari a cikin Saƙonninku.',
  am: 'በገቢ ሳጥንዎ ውስጥ አዲስ ዝማኔ አለ።',
  hi: 'आपके इनबॉक्स में एक नया अपडेट है।',
  bn: 'আপনার ইনবক্সে একটি নতুন আপডেট আছে।',
  ne: 'तपाईंको इनबक्समा नयाँ सूचना छ।',
  id: 'Ada kabar baru di kotak masuk Anda.',
  'zh-Hans': '收件箱里有新动态。',
  th: 'คุณมีอัปเดตใหม่ในกล่องข้อความ',
  my: 'သင့်ဝင်စာတွင် အပ်ဒိတ်အသစ် ရှိသည်။',
  tl: 'May bagong update sa iyong inbox.'
};

/** The alert's words for the language a phone said; English when it said none, or one with no words here. */
export function pushWords(language: string | null | undefined): string {
  return language && Object.hasOwn(PUSH_WORDS, language) ? PUSH_WORDS[language as UiLanguage] : PUSH_WORDS.en;
}
