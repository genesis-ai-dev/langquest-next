export const LOCAL_NEARBY_PUBLIC: string;
export const LOCAL_BACKUP_PUBLIC: string;
export function localWorkerKeys(env?: Record<string, string | undefined>): { NEARBY_SIGNING_KEY: string | undefined; NEARBY_CERT_KEYS: string | undefined; BACKUP_SERVER_KEYS: string };
export function localAppKeys(env?: Record<string, string | undefined>): { EXPO_PUBLIC_NEARBY_CERT_KEYS: string; EXPO_PUBLIC_BACKUP_KEYS: string };
