import { supabase } from './supabase';

/** The language the app shows on this phone, for the words of its alerts (server/pushWords.ts). Only a phone gets alerts. */
export function setPushLanguage(token: string, language: string) {
  return supabase.rpc('set_push_language', { p_token: token, p_language: language });
}
