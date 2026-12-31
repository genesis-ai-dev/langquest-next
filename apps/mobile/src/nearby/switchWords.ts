import { t } from '../i18n';
import { SWITCH_WORDS, type SwitchLine } from './shareNearbyModel';

/**
 * What Share nearby's switches are doing, in words (`switchLineOf`), for Sync's Share nearby row:
 * a teammate by name where the phone can name them, else "A teammate".
 */
export function switchWords(line: SwitchLine, name: (profileId: string) => string): string {
  switch (line.t) {
    case 'off': return t(line.offline ? SWITCH_WORDS.off : SWITCH_WORDS.offOnline);
    case 'sharing': return t(SWITCH_WORDS.sharing, { name: line.with ? name(line.with) : t('nearby.aTeammate') });
    case 'level': return line.with ? t(SWITCH_WORDS.levelWith, { name: name(line.with) }) : t(SWITCH_WORDS.levelAll);
    case 'permission': return t(SWITCH_WORDS.permission);
    case 'settings': return t(SWITCH_WORDS.settings);
    case 'local-net': return t(SWITCH_WORDS.localNet);
    case 'online': return t(SWITCH_WORDS.online);
    case 'radios': return t(SWITCH_WORDS.radios);
    case 'looking': return t(SWITCH_WORDS.looking);
    case 'on': return t(SWITCH_WORDS.on);
  }
}
