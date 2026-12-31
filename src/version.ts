/** Versione, build e provenienza: la build e il resto li scrive GitHub quando compila. */
import { Platform } from 'react-native';
import Constants from 'expo-constants';

const config = Constants.expoConfig;
const build = Platform.OS === 'ios' ? config?.ios?.buildNumber : config?.android?.versionCode;
const extra = (config?.extra ?? {}) as { date?: string; commit?: string };

export const version = {
  name: config?.version ?? '',
  build: build ? String(build) : null,
  /** Per esempio «1.1.0 (43)». */
  full: `${config?.version ?? ''}${build ? ` (${build})` : ''}`,
  date: extra.date ? new Date(extra.date) : null,
  commit: extra.commit ?? null,
};
