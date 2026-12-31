import AsyncStorage from '@react-native-async-storage/async-storage';
import { currentLanguage } from '../i18n';
import { setPushLanguage } from '../server/pushLanguage.native';

/** The language and token the server last took from this phone, so it is told once and not at every start. */
const TOLD_LANGUAGE = 'push-language';

/**
 * Tells the server the language the app shows here, so this phone's alerts come in it
 * (docs/decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md). Nothing is sent with notifications off.
 * `again` as notifications turn on: the server starts a phone's row with no language, whoever had it before.
 * True once the server has it.
 */
export async function tellPushLanguage(again = false): Promise<boolean> {
  const token = await AsyncStorage.getItem('push-token');
  if (!token) return true;
  const language = currentLanguage();
  const told = `${language} ${token}`;
  if (again) await AsyncStorage.removeItem(TOLD_LANGUAGE);
  else if (await AsyncStorage.getItem(TOLD_LANGUAGE) === told) return true;
  if ((await setPushLanguage(token, language)).error) return false;
  await AsyncStorage.setItem(TOLD_LANGUAGE, told);
  return true;
}
