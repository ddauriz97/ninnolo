/** Quello che il telefono nella stanza fa per il bimbo: suoni, voce del genitore, movimento. */
import { CHUNK } from './transfer';
import { THRESHOLD_DB } from './noise';

export const SONGS = ['brahms', 'noise', 'voice'] as const;
export type Song = (typeof SONGS)[number];

/**
 * Il microfono sente anche quello che il telefono suona. Qui si toglie, altrimenti la ninna nanna
 * diventerebbe un rumore continuo. Un suono forte passa sempre: non si può coprire un pianto vicino.
 */
export class EchoGuard {
  /** Quanto del suono emesso torna nel microfono: le letture più basse, perché un pianto può solo aggiungersi. */
  private ratios: number[] = [];
  /** Sotto la soglia dei rumori forti, con un margine. */
  static readonly CAP = 10 ** ((THRESHOLD_DB.bassa - 2) / 20);

  /** Vero se il telefono suona così forte da coprire la stanza: va abbassato. */
  tooLoud = false;

  clean(level: number, played: number): number {
    if (played < 0.004) {
      this.tooLoud = false;
      return level;
    }
    this.ratios.push(level / played);
    if (this.ratios.length > 60) this.ratios.shift();
    const low = [...this.ratios].sort((a, b) => a - b)[Math.floor(this.ratios.length * 0.3)]!;
    // Finché non lo si conosce si suppone il caso peggiore, entro il limite.
    const echo = (this.ratios.length < 6 ? 1 : low) * played;
    this.tooLoud = this.ratios.length >= 6 && echo * 1.6 > EchoGuard.CAP;
    return level <= Math.min(echo * 1.6, EchoGuard.CAP) ? Math.min(level, 0.008) : level;
  }

  /** Il volume è cambiato: quello imparato prima non vale più. */
  reset() {
    this.ratios = [];
    this.tooLoud = false;
  }
}

/** Movimento: poche letture alte ravvicinate, poi una pausa. */
export class MotionDetector {
  private recent: boolean[] = [];
  private quietUntil = 0;
  /** Ultimo movimento visto. */
  lastAt = 0;
  constructor(
    private share = 0.012,
    private pauseMs = 60000,
  ) {}

  /** `share`: parte dell'immagine che è cambiata, da 0 a 1; negativa se non si sa. */
  push(share: number, now: number): boolean {
    this.recent.push(share >= this.share);
    if (this.recent.length > 8) this.recent.shift();
    if (this.recent.filter(Boolean).length < 3) return false;
    this.lastAt = now;
    if (now < this.quietUntil) return false;
    this.quietUntil = now + this.pauseMs;
    return true;
  }
}

/** Un minuto a 16.000 campioni al secondo. */
export const MAX_VOICE = 60 * 32000;
const WINDOW = 4;
const STALL_MS = 3000;

/** Manda alla stanza la registrazione del genitore, un pezzo alla volta. */
export class VoiceSender {
  private id = '';
  private size = 0;
  private next = 0;
  private asked = 0;
  private lastAt = 0;
  constructor(
    private d: {
      now(): number;
      send(text: string): boolean;
      read(offset: number, length: number): string | null;
    },
  ) {}

  get busy() {
    return !!this.id;
  }

  start(id: string, size: number) {
    if (this.id === id) return;
    Object.assign(this, { id, size, next: 0, asked: 0 });
    this.pump();
  }

  cancel() {
    this.id = '';
  }

  handle(m: any) {
    if (m?.t !== 'got' || m.id !== this.id || !Number.isInteger(m.o) || m.o < 0) return;
    this.next = m.o;
    this.asked = Math.max(this.asked, m.o);
    this.lastAt = this.d.now();
    if (m.o >= this.size) this.id = '';
    else this.pump();
  }

  tick() {
    if (!this.id || this.d.now() - this.lastAt < STALL_MS) return;
    // Collegamento caduto o pezzo perso: si riparte da quello che la stanza ha confermato.
    this.asked = this.next;
    this.lastAt = this.d.now();
    this.pump();
  }

  private pump() {
    while (this.id && this.asked < this.size && this.asked - this.next < WINDOW * CHUNK) {
      const d = this.d.read(this.asked, Math.min(CHUNK, this.size - this.asked));
      if (!d) return this.cancel();
      if (!this.d.send(JSON.stringify({ t: 'put', id: this.id, o: this.asked, n: this.size, d }))) return;
      this.asked += CHUNK;
    }
  }
}

/** Lato bimbo: scrive i pezzi in ordine e dice fin dove è arrivato. */
export class VoiceReceiver {
  private id = '';
  private at = 0;
  constructor(private d: { write(offset: number, data: string): void; done(id: string): void }) {}

  handle(m: any): string | null {
    if (m?.t !== 'put' || !/^[\w-]{1,40}$/.test(m.id) || typeof m.d !== 'string' || m.d.length > CHUNK * 2) return null;
    if (!Number.isInteger(m.n) || m.n <= 0 || m.n > MAX_VOICE || !Number.isInteger(m.o) || m.o < 0) return null;
    if (m.o === 0 && m.id !== this.id) {
      this.id = m.id;
      this.at = 0;
    }
    if (m.id !== this.id) return JSON.stringify({ t: 'got', id: m.id, o: 0 });
    if (m.o === this.at && this.at < m.n) {
      this.d.write(this.at, m.d);
      this.at = Math.min(m.n, this.at + CHUNK);
      if (this.at >= m.n) this.d.done(m.id);
    }
    return JSON.stringify({ t: 'got', id: m.id, o: this.at });
  }
}
