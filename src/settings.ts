import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { Sensitivity } from './core/noise';
import { Platform } from 'react-native';
import { Song } from './core/room';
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
  /** Notifica per ogni rumore, anche sull'orologio. */
  notice: boolean;
  /** Un rumore che non sembra pianto: avvisa sempre, o solo se è forte. */
  notCry: 'always' | 'loud';
  /** Avvisa se il bimbo si muove in silenzio. */
  onMove: boolean;
  /** La ninna nanna scelta dal genitore. */
  song: Song;
  songMin: '10' | '20' | '40';
  autoSong: boolean;
  /** La registrazione della voce su questo telefono; vuota se non c'è. */
  voiceId: string;
  /** La registrazione arrivata dal genitore. */
  roomVoice: string;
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
  // Su iPhone suonerebbe sopra l'ascolto: la accende chi la vuole sull'orologio.
  notice: Platform.OS === 'android',
  notCry: 'always',
  onMove: false,
  song: 'brahms',
  songMin: '20',
  autoSong: false,
  voiceId: '',
  roomVoice: '',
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
