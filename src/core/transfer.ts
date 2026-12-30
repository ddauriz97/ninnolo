/**
 * Copia dei filmati dal telefono del bimbo a quello del genitore, sul canale cifrato
 * già aperto. Chiede il genitore, un pezzo alla volta: se cade la linea riprende da lì.
 */
import { Segment } from './log';

export const CHUNK = 12 * 1024;
/** Pochi pezzi in viaggio, per non ritardare audio e battito. */
const WINDOW = 8;
const STALL_MS = 3000;

export type ReadChunk = (id: string, offset: number, length: number) => string | null;

/** Lato bimbo. Si accettano solo id di filmati di questa sessione. */
export function answerGet(m: any, segments: Segment[], read: ReadChunk): string | null {
  const s = segments.find((x) => x.id === m.s);
  if (!s || !Number.isInteger(m.o) || m.o < 0) return null;
  const data = m.o < s.bytes ? read(s.id, m.o, CHUNK) : null;
  return JSON.stringify(data === null ? { t: 'gone', s: String(m.s).slice(0, 40) } : { t: 'chunk', s: s.id, o: m.o, d: data });
}

interface Job {
  segment: Segment;
  next: number;
  asked: number;
  lastAt: number;
  done: (ok: boolean) => void;
}

export class Downloader {
  private queue: Job[] = [];

  constructor(
    private d: {
      now(): number;
      /** Falso se il canale è chiuso. */
      send(text: string): boolean;
      write(segment: Segment, offset: number, data: string): void;
      onProgress?(segment: Segment, fraction: number): void;
    },
  ) {}

  /** `first` per quello che il genitore vuole vedere subito. */
  get(segment: Segment, first: boolean): Promise<boolean> {
    return new Promise((done) => {
      const old = this.queue.findIndex((j) => j.segment.id === segment.id);
      const job: Job =
        old >= 0 ? this.queue.splice(old, 1)[0]! : { segment, next: 0, asked: 0, lastAt: 0, done: () => {} };
      const before = job.done;
      job.done = (ok) => {
        before(ok);
        done(ok);
      };
      if (first) {
        // Quello in corso riprenderà dal punto in cui era.
        if (this.queue[0]) this.queue[0].asked = this.queue[0].next;
        this.queue.unshift(job);
      } else this.queue.push(job);
      this.pump();
    });
  }

  tick() {
    const j = this.queue[0];
    if (j && this.d.now() - j.lastAt > STALL_MS) {
      j.asked = j.next;
      this.pump();
    }
  }

  handle(m: any) {
    const j = this.queue[0];
    if (!j || m.s !== j.segment.id) return;
    if (m.t === 'gone') return this.finish(j, false);
    if (m.t !== 'chunk' || m.o !== j.next || typeof m.d !== 'string') return;
    try {
      this.d.write(j.segment, j.next, m.d);
    } catch {
      return this.finish(j, false);
    }
    j.next = Math.min(j.next + CHUNK, j.segment.bytes);
    j.lastAt = this.d.now();
    this.d.onProgress?.(j.segment, j.next / Math.max(1, j.segment.bytes));
    if (j.next >= j.segment.bytes) this.finish(j, true);
    else this.pump();
  }

  cancel() {
    this.queue.splice(0).forEach((j) => j.done(false));
  }

  private finish(j: Job, ok: boolean) {
    this.queue.shift();
    j.done(ok);
    this.pump();
  }

  private pump() {
    const j = this.queue[0];
    if (!j) return;
    while (j.asked < j.segment.bytes && j.asked - j.next < WINDOW * CHUNK) {
      if (!this.d.send(JSON.stringify({ t: 'get', s: j.segment.id, o: j.asked }))) return;
      j.asked += CHUNK;
      j.lastAt = this.d.now();
    }
  }
}
