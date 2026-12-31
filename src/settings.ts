import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { Sensitivity } from './core/noise';
import { RecordMode } from './core/rtc';

export interface Settings {
  sound: 'carillon' | 'dindon' | 'gocce';
  /** Secondi di silenzio prima dell'allarme. */
  alarmAfter: '10' | '20' | '30';
  /** Secondi per tornare all'altro telefono dopo aver fermato il monitor di proposito. */
  stopAfter: '0' | '60' | '120' | '300';
  /** Solo Android: cosa fa l'allarme con il telefono in silenzioso. */
  silent: 'ring' | 'buzz';
  theme: 'auto' | 'light' | 'dark';
  notify: 'both' | 'audio' | 'buzz';
  sensitivity: Sensitivity;
  video: boolean;
  record: RecordMode;
  /** Copia da sola i rumori registrati sul telefono del genitore. */
  copyClips: boolean;
  keepDays: '1' | '7' | '30';
}

const DEFAULTS: Settings = {
  sound: 'carillon',
  alarmAfter: '10',
  stopAfter: '120',
  silent: 'ring',
  theme: 'auto',
  notify: 'both',
  sensitivity: 'media',
  video: true,
  record: 'clip',
  copyClips: true,
  keepDays: '7',
};

let current = DEFAULTS;
const listeners = new Set<() => void>();

export const getSettings = () => current;

export const settingsReady: Promise<void> = SecureStore.getItemAsync('impostazioni')
  .then((text) => {
    current = { ...DEFAULTS, ...JSON.parse(text ?? '{}') };
    listeners.forEach((f) => f());
  })
  .catch(() => {});

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  current = { ...current, [key]: value };
  listeners.forEach((f) => f());
  SecureStore.setItemAsync('impostazioni', JSON.stringify(current)).catch(() => {});
}

export const useSettings = () =>
  useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, getSettings);
