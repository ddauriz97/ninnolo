import { SONGS, Song } from './room';

/** Il minimo di WebRTC che usiamo, uguale su telefono e nei test. */
export interface Rtc {
  createPeer(): any;
  description(type: 'offer' | 'answer', sdp: string): any;
  candidate(c: any): any;
}

export const on = (target: any, event: string, cb: (e: any) => void) =>
  target.addEventListener(event, cb);

/** Mette in coda i candidati ICE arrivati prima della descrizione remota. */
export class IceQueue {
  private queue: any[] = [];
  private ready = false;
  constructor(private pc: any, private rtc: Rtc) {}
  add(c: any) {
    if (this.ready) this.apply(c);
    else if (this.queue.length < 100) this.queue.push(c);
  }
  flush() {
    this.ready = true;
    this.queue.splice(0).forEach((c) => this.apply(c));
  }
  private apply(c: any) {
    // Un candidato non valido si ignora: ne arrivano altri.
    Promise.resolve()
      .then(() => this.pc.addIceCandidate(this.rtc.candidate(c)))
      .catch(() => {});
  }
}

/** La prima statistica di quel tipo, per audio o video. */
export async function readStats(pc: any): Promise<(type: string, kind: string) => any | null> {
  const report = await pc.getStats();
  const all: any[] = [];
  report.forEach((r: any) => all.push(r));
  return (type, kind) =>
    all.find((r) => r.type === type && (r.kind ?? r.mediaType ?? 'audio') === kind) ?? null;
}

/** Oltre questo punteggio il rumore sembra un pianto: su registrazioni vere ne riconosce 39 su 40. */
export const CRY = 0.3;

/** Dati che il telefono del bimbo manda due volte al secondo. */
export interface Heartbeat {
  level: number;
  mic: 'ok' | 'silent' | 'dead';
  battery: number;
  charging: boolean;
  /** 'paused': accesa, ma il telefono del bimbo ha lo schermo spento. */
  video: 'off' | 'on' | 'paused';
  /** Due letture ogni mezzo secondo, solo per disegnare l'onda. */
  fine: number[];
  zoom: number;
  record: RecordState;
  /** Falso su una versione vecchia: niente voce, ninna nanna e luce. */
  tools: boolean;
  /** Cosa suona adesso nella stanza. */
  lull: Song | null;
  /** La registrazione del genitore che la stanza ha già. */
  voice: string;
  /** Luce notturna; null se lo schermo non si può usare. */
  light: boolean | null;
  /** Quanto il rumore somiglia a un pianto, da 0 a 1; negativo se il telefono non lo sa dire. */
  cry: number;
  /** Parte dell'immagine che si muove, da 0 a 1; negativa se non si sa. */
  move: number;
}

export type RecordMode = 'no' | 'clip' | 'full';
/** 'space': memoria piena. 'unable': questo telefono non sa registrare. */
export type RecordState = RecordMode | 'space' | 'unable';

/** Comandi che il genitore può dare al telefono del bimbo. */
export type Command =
  | { t: 'watch'; on: boolean }
  | { t: 'zoom'; v: number }
  | { t: 'rec'; v: RecordMode }
  | { t: 'sens'; v: 'bassa' | 'media' | 'alta' }
  /** Chiude i filmati aperti: il genitore sta per smettere e li vuole copiare. */
  | { t: 'cut' }
  | { t: 'light'; on: boolean }
  /** Suona per `min` minuti. */
  | { t: 'lull'; v: Song; min: number }
  | { t: 'hush' }
  /** Suona da sola quando il bimbo piange; `v` nullo per spegnerla. */
  | { t: 'auto'; v: Song | null; min: number };

export const MAX_ZOOM = 4;

const isSong = (v: any): v is Song => SONGS.includes(v);
const share = (v: any) => (typeof v === 'number' && v >= 0 ? Math.min(1, v) : -1);

export function parseCommand(m: any): Command | null {
  if (m?.t === 'watch' && typeof m.on === 'boolean') return { t: 'watch', on: m.on };
  if (m?.t === 'zoom' && m.v >= 1 && m.v <= MAX_ZOOM) return { t: 'zoom', v: m.v };
  if (m?.t === 'rec' && ['no', 'clip', 'full'].includes(m.v)) return { t: 'rec', v: m.v };
  if (m?.t === 'cut') return { t: 'cut' };
  if (m?.t === 'hush') return { t: 'hush' };
  if (m?.t === 'light' && typeof m.on === 'boolean') return { t: 'light', on: m.on };
  if ((m?.t === 'lull' || m?.t === 'auto') && Number.isInteger(m.min) && m.min >= 1 && m.min <= 120) {
    if (isSong(m.v)) return { t: m.t, v: m.v, min: m.min };
    if (m.t === 'auto' && m.v === null) return { t: 'auto', v: null, min: m.min };
  }
  if (m?.t === 'sens' && ['bassa', 'media', 'alta'].includes(m.v)) return { t: 'sens', v: m.v };
  return null;
}

export function parseJson(data: unknown): any {
  if (typeof data !== 'string' || data.length > 256 * 1024) return null;
  try {
    const m = JSON.parse(data);
    return m && typeof m === 'object' ? m : null;
  } catch {
    return null;
  }
}

export function parseHeartbeat(data: unknown): Heartbeat | 'bye' | null {
  if (typeof data !== 'string' || data.length > 1000) return null;
  try {
    const m = JSON.parse(data);
    if (m.t === 'bye') return 'bye';
    if (m.t !== 'hb') return null;
    return {
      level: typeof m.level === 'number' ? Math.min(1, Math.max(0, m.level)) : 0,
      mic: m.mic === 'ok' || m.mic === 'silent' ? m.mic : 'dead',
      battery: typeof m.battery === 'number' ? m.battery : -1,
      charging: m.charging === true,
      video: m.video === 'on' || m.video === 'paused' ? m.video : 'off',
      fine: Array.isArray(m.fine) ? m.fine.slice(0, 4).map((v: any) => Math.min(1, Math.max(0, Number(v) || 0))) : [],
      zoom: m.zoom >= 1 && m.zoom <= MAX_ZOOM ? m.zoom : 1,
      record: ['clip', 'full', 'space', 'unable'].includes(m.record) ? m.record : 'no',
      tools: m.tools === true,
      lull: isSong(m.lull) ? m.lull : null,
      voice: typeof m.voice === 'string' ? m.voice.slice(0, 40) : '',
      light: typeof m.light === 'boolean' ? m.light : null,
      cry: share(m.cry),
      move: share(m.move),
    };
  } catch {
    return null;
  }
}
