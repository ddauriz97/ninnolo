/**
 * Diario della sessione: livelli sonori, rumori e filmati, con tempi in millisecondi
 * dall'inizio. I due telefoni hanno orologi diversi: così non serve confrontarli.
 */
import { NoiseDetector, Sensitivity, THRESHOLD_DB, toDb } from './noise';

export const SLOT_MS = 1000;
/** Un rumore finisce dopo questa pausa di silenzio. */
const QUIET_MS = 6000;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const MAX_REPLY = 12000;

export interface NoiseEvent {
  id: number;
  start: number;
  end: number;
  /** Picco in dB, da -60 a 0. */
  peak: number;
  /** Sembrava un pianto. Manca se il telefono non lo sa riconoscere. */
  cry?: boolean;
}

export interface Segment {
  id: string;
  kind: 'clip' | 'full';
  start: number;
  end: number;
  bytes: number;
  video: boolean;
}

export interface LogData {
  id: string;
  startedAt: number;
  /** Un carattere al secondo: da -60 dB ('A') a 0 dB. */
  levels: string;
  events: NoiseEvent[];
  segments: Segment[];
}

/** Livello di un carattere, da 0 (silenzio) a 1. */
export const slotLevel = (levels: string, i: number) =>
  Math.max(0, Math.min(60, DIGITS.indexOf(levels[i] ?? 'A'))) / 60;

export class SessionLog implements LogData {
  levels = '';
  events: NoiseEvent[] = [];
  segments: Segment[] = [];
  rev = 1;
  private detector: NoiseDetector;
  private open: NoiseEvent | null = null;
  private lastLoud = 0;
  private slotPeak = 0;

  constructor(
    public id: string,
    public startedAt: number,
    sensitivity: Sensitivity = 'media',
  ) {
    this.detector = new NoiseDetector(sensitivity, 0);
  }

  set sensitivity(s: Sensitivity) {
    this.detector.sensitivity = s;
  }

  /** Si ricomincia da adesso, come se quello che c'era prima non fosse successo. */
  restart(now: number) {
    this.startedAt = now;
    this.levels = '';
    this.events = [];
    this.segments = [];
    this.open = null;
    this.lastLoud = 0;
    this.slotPeak = 0;
    this.detector = new NoiseDetector(this.detector.sensitivity, 0);
    this.rev++;
  }

  /** Registra un livello. Vero finché c'è un rumore in corso. `cry`: somiglia a un pianto; null se non si sa. */
  push(level: number, now: number, cry: boolean | null = null): boolean {
    const t = Math.max(0, now - this.startedAt);
    // I buchi, per esempio se il telefono si è bloccato, restano silenzio.
    const slot = Math.floor(t / SLOT_MS);
    if (slot > this.levels.length) {
      const missing = Math.min(slot - this.levels.length, 24 * 3600);
      this.levels += digit(this.slotPeak) + 'A'.repeat(missing - 1);
      this.slotPeak = 0;
    }
    this.slotPeak = Math.max(this.slotPeak, level);

    const db = Math.max(-60, Math.round(toDb(level)));
    const loud = this.detector.isLoud(level);
    if (loud) this.lastLoud = t;
    if (this.open) {
      if (loud) {
        this.open.end = t;
        this.open.peak = Math.max(this.open.peak, db);
        this.rev++;
      } else if (t - this.lastLoud > QUIET_MS) {
        this.open = null;
      }
      this.detector.push(level, t);
    } else if (this.detector.push(level, t)) {
      // Il rumore è cominciato circa un secondo e mezzo prima di essere riconosciuto.
      this.open = { id: this.events.length + 1, start: Math.max(0, t - 1500), end: t, peak: db };
      this.events.push(this.open);
      this.rev++;
    }
    if (this.open && cry !== null && !this.open.cry && this.open.cry !== cry) {
      this.open.cry = cry;
      this.rev++;
    }
    return !!this.open;
  }

  addSegment(s: Segment) {
    this.segments.push(s);
    this.rev++;
  }

  removeSegments(ids: Set<string>) {
    this.segments = this.segments.filter((s) => !ids.has(s.id));
    this.rev++;
  }

  /** Risponde a chi ha già `from` secondi e la revisione `rev`. */
  reply(id: unknown, from: unknown, rev: unknown, now: number): string {
    const same = id === this.id;
    const start = same && Number.isInteger(from) ? Math.max(0, Math.min(from as number, this.levels.length)) : 0;
    return JSON.stringify({
      t: 'log',
      id: this.id,
      el: now - this.startedAt,
      from: start,
      lv: this.levels.slice(start, start + MAX_REPLY),
      rev: this.rev,
      ...(same && rev === this.rev ? {} : { ev: this.events.slice(-500), sg: this.segments.slice(-500) }),
    });
  }

  toData(): LogData {
    const { id, startedAt, levels, events, segments } = this;
    return { id, startedAt, levels, events, segments };
  }
}

const digit = (level: number) => DIGITS[Math.round(Math.max(-60, toDb(level))) + 60]!;

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isEvent = (e: any): e is NoiseEvent =>
  e && num(e.id) && num(e.start) && num(e.end) && typeof e.peak === 'number' &&
  (e.cry === undefined || typeof e.cry === 'boolean');
/** L'id diventa un nome di file: solo lettere, cifre e trattini. */
const isSegment = (s: any): s is Segment =>
  s && /^[\w-]{1,40}$/.test(s.id) && (s.kind === 'clip' || s.kind === 'full') && num(s.start) && num(s.end) && num(s.bytes);

/** Copia del diario sul telefono del genitore, aggiornata poco alla volta. */
export class LogMirror {
  data: LogData | null = null;
  private rev = -1;

  request(): string {
    return JSON.stringify({
      t: 'pull',
      id: this.data?.id ?? null,
      from: this.data?.levels.length ?? 0,
      rev: this.rev,
    });
  }

  apply(m: any, now: number): boolean {
    if (!m || !/^[\w-]{1,40}$/.test(m.id) || typeof m.lv !== 'string' || !num(m.el) || !num(m.from)) return false;
    if (m.id !== this.data?.id) {
      if (m.from !== 0) return false;
      this.data = { id: m.id, startedAt: now - m.el, levels: '', events: [], segments: [] };
      this.rev = -1;
    }
    const d = this.data!;
    // Oggetto nuovo a ogni cambio, così la schermata si accorge di cosa è cambiato.
    this.data = {
      ...d,
      levels: m.from === d.levels.length ? d.levels + m.lv : d.levels,
      events: Array.isArray(m.ev) ? m.ev.filter(isEvent) : d.events,
      segments: Array.isArray(m.sg) ? m.sg.filter(isSegment) : d.segments,
    };
    if (Array.isArray(m.ev)) this.rev = m.rev;
    return true;
  }
}

/** Un rumore ancora senza il suo filmato, che arriva circa 20 secondi dopo la fine. */
export function awaitsClip(log: LogData, e: NoiseEvent, waitMs = 25000): boolean {
  if (log.segments.some((s) => s.kind === 'clip' && e.start >= s.start - 500 && e.start < s.end)) return false;
  return log.levels.length * SLOT_MS - e.end < waitMs;
}

/**
 * Il diario fermo al momento in cui si è smesso di ascoltare. Nella stanza il telefono va avanti:
 * un filmato nato dopo finisce ben oltre, e aspettarlo vorrebbe dire non finire mai se c'è ancora rumore.
 */
export function endAt(log: LogData, now: number): LogData {
  const end = Math.max(0, now - log.startedAt);
  return {
    ...log,
    levels: log.levels.slice(0, Math.ceil(end / SLOT_MS)),
    events: log.events.filter((e) => e.start < end).map((e) => (e.end > end ? { ...e, end } : e)),
    segments: log.segments.filter((s) => s.start < end && s.end <= end + 5000),
  };
}

export type Loudness = 'soft' | 'medium' | 'loud';
export const loudness = (peak: number): Loudness =>
  peak >= THRESHOLD_DB.bassa ? 'loud' : peak >= THRESHOLD_DB.media ? 'medium' : 'soft';

/** I numeri di una notte, in secondi. Dicono quanto è stata silenziosa, non quanto il bimbo ha dormito. */
export function summary(log: LogData): { total: number; quiet: number; pause: number } {
  const total = log.levels.length;
  let noisy = 0;
  let pause = 0;
  let last = 0;
  for (const e of log.events) {
    const start = Math.min(total, e.start / 1000);
    const end = Math.min(total, e.end / 1000);
    noisy += Math.max(0, end - Math.max(start, last));
    pause = Math.max(pause, start - last);
    last = Math.max(last, end);
  }
  return { total, quiet: Math.max(0, total - noisy), pause: Math.max(pause, total - last) };
}

/** Tutta la notte in `n` barre: il livello più alto di ciascuna, e se contiene un rumore. */
export function overview(log: LogData, n: number): { level: number; noisy: boolean }[] {
  // Appena cominciato, ogni secondo ha la sua barra: il resto si riempie col tempo.
  const step = Math.max(1, log.levels.length / n);
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let level = 0;
    for (let j = from; j < Math.min(to, log.levels.length); j++) level = Math.max(level, slotLevel(log.levels, j));
    return { level, noisy: log.events.some((e) => e.end / 1000 >= from && e.start / 1000 < to) };
  });
}

/** Il filmato migliore per un istante: prima quello già sul telefono. */
export function segmentAt(segments: Segment[], t: number, isLocal: (s: Segment) => boolean): Segment | null {
  const hits = segments.filter((s) => t >= s.start - 500 && t < s.end);
  return hits.find(isLocal) ?? hits.find((s) => s.kind === 'clip') ?? hits[0] ?? null;
}
