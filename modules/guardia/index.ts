import { NativeModule, requireNativeModule } from 'expo';

export type Role = 'baby' | 'parent';

type Events = {
  onTick: () => void;
  onAlarm: (e: { active: boolean }) => void;
  /** Un filmato è completo. Tempi in millisecondi dell'orologio di questo telefono. */
  /** Microfono del genitore: audio a 16 kHz, 16 bit, in base64. */
  onCapture: (e: { pcm: string; level: number }) => void;
  onSegment: (e: {
    path: string;
    kind: 'clip' | 'full';
    start: number;
    end: number;
    bytes: number;
    video: boolean;
  }) => void;
};

declare class Guardia extends NativeModule<Events> {
  /** Tiene l'app attiva a schermo spento e avvia onTick due volte al secondo. */
  start(role: Role, title: string, text: string): void;
  stop(): void;
  /** Da qui in poi l'allarme suona se beat() non arriva per `ms` millisecondi. */
  arm(ms: number): void;
  /** L'ascolto è finito apposta: niente più allarme, nemmeno se l'app si chiude. */
  disarm(): void;
  beat(): void;
  /** Zittisce l'allarme; se il problema resta, risuona dopo `ms`. */
  snooze(ms: number): void;
  setSound(name: 'carillon' | 'dindon' | 'gocce'): void;
  /** Solo Android: in silenzioso l'allarme vibra soltanto. */
  setFollowRinger(on: boolean): void;
  testAlarm(): void;
  /** Quando e perché il telefono ha chiuso l'app le ultime volte (solo Android 11 o successivi). */
  lastExits(): string[];
  buzz(): void;
  getAddresses(): string[];
  /** Cambia ogni volta che Android passa a un'altra Wi-Fi, o alla stessa dopo che è caduta. Vuoto su iPhone. */
  networkId(): string;
  /** Quali di questi indirizzi rispondono sulla porta indicata. */
  findOpen(hosts: string[], port: number, timeoutMs: number): Promise<string[]>;
  getBattery(): { level: number; charging: boolean };
  getVolume(): number;
  /** Volume che usa l'allarme, da 0 a 1. Su Android è quello della sveglia. */
  getAlarmVolume(): number;
  /** Lo alza, dove il telefono lo permette, e restituisce quello nuovo. */
  raiseAlarmVolume(): number;

  /** Notifica di un rumore: sostituisce quella di prima. `channel` è il nome nelle impostazioni di Android. */
  notice(channel: string, title: string, text: string): void;
  clearNotice(): void;

  /** Suona in ciclo un file audio a 16 kHz (WAV o senza intestazione), con volume da 0 a 1. */
  play(path: string, volume: number): void;
  setPlayVolume(volume: number): void;
  /** Sfuma e ferma la musica. */
  hush(): void;
  /** Voce in diretta: audio a 16 kHz, 16 bit, in base64. */
  say(pcm: string): void;
  /** Il suono più forte uscito da questo telefono nell'ultimo secondo, da 0 a 1. */
  playLevel(): number;
  /** Accende il microfono del genitore, che arriva con onCapture. Falso se non si può. */
  capture(on: boolean): boolean;
  /** Quanto il rumore somiglia a un pianto, da 0 a 1; negativo se non si può sapere. */
  cry(): number;
  /** Parte dell'immagine che si è mossa dall'ultima chiamata; negativa se non si può sapere. */
  motion(): number;

  /** Falso dove il telefono non può registrare (per ora iPhone). */
  canRecord(): boolean;
  /** Registra in `folder`: niente, solo i rumori, oppure tutto più i rumori a parte. */
  record(folder: string, mode: 'no' | 'clip' | 'full', beforeMs: number, afterMs: number): void;
  /** Chiude i file; al termine sono già arrivati tutti gli onSegment. */
  recordEnd(): Promise<void>;
  /** C'è rumore adesso: da ripetere finché dura. */
  mark(): void;
  setZoom(factor: number): void;
  /** Picchi del microfono, uno ogni quarto di secondo, dall'ultima chiamata. */
  takeLevels(): number[];
  freeSpace(): number;
  /** Esclude una cartella dal backup di iCloud. Su Android il backup è già spento in app.json. */
  keepOutOfBackup(path: string): void;
  readChunk(path: string, offset: number, length: number): string | null;
  writeChunk(path: string, offset: number, data: string): void;
}

export default requireNativeModule<Guardia>('Guardia');
