/**
 * Abbinamento con 8 cifre, per i dispositivi che non possono inquadrare il QR.
 *
 * Otto cifre sono poche: se facessero da chiave, chi ascolta la Wi-Fi le troverebbe in un
 * attimo provandole tutte. Si usa quindi CPace su ristretto255: i due telefoni ricavano una
 * chiave comune solo se le cifre coincidono, e chi ascolta o prova a indovinare ha un solo
 * tentativo per collegamento. Il telefono del bimbo conta gli errori e cambia codice.
 *
 *   genitore -> bimbo   NINC1 nonceG
 *   bimbo -> genitore   nonceB Yb
 *   genitore -> bimbo   Yg prova
 *   bimbo -> genitore   abbinamento del QR, cifrato con la chiave comune
 *
 * Il genitore dà la prova per primo: chi sbaglia non riceve nulla su cui fare altri tentativi.
 */
import { ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js';
import nacl from 'tweetnacl';
import { SocketLike, decodePairing, fromB64, toB64 } from './protocol';

export const CODE_PORT = 47651;
export const CODE_LENGTH = 8;

const HELLO = 'NINC1';
const NONCE = 16;
const MAX_LINE = 2048;
const EXCHANGE_MS = 8000;
const MAX_OPEN = 8;
const MAX_FAILURES = 5;
const PAUSE_MS = 30000;
/** I calcoli occupano JavaScript: troppi scambi di fila fermerebbero il battito. */
const MAX_PER_WINDOW = 10;
const WINDOW_MS = 10000;

const Point = ristretto255.Point;
type Pt = ReturnType<typeof Point.fromBytes>;

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function newCode(): string {
  let out = '';
  while (out.length < CODE_LENGTH) {
    // Oltre 249 si scarta, altrimenti le cifre basse uscirebbero più spesso.
    for (const b of nacl.randomBytes(16)) if (b < 250 && out.length < CODE_LENGTH) out += b % 10;
  }
  return out;
}

/** Le cifre scritte a mano, senza spazi; null se non sono 8. */
export function parseCode(text: string): string | null {
  const digits = text.replace(/[\s-]/g, '');
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(digits) ? digits : null;
}

function secretScalar(): bigint {
  let n = 0n;
  for (const b of nacl.randomBytes(64)) n = (n << 8n) | BigInt(b);
  return (n % (Point.Fn.ORDER - 1n)) + 1n;
}

const base = (digits: string, nonceG: Uint8Array, nonceB: Uint8Array): Pt =>
  ristretto255_hasher.hashToCurve(join(ascii(digits), nonceG, nonceB), { DST: 'Ninnolo-codice-v1' });

function parsePoint(bytes: Uint8Array | null): Pt | null {
  if (bytes?.length !== 32) return null;
  try {
    const p = Point.fromBytes(bytes);
    return p.is0() ? null : p;
  } catch {
    return null;
  }
}

function keys(shared: Pt, nonceG: Uint8Array, nonceB: Uint8Array, yg: Uint8Array, yb: Uint8Array) {
  const k = nacl.hash(join(ascii('Ninnolo-chiave-v1'), nonceG, nonceB, yg, yb, shared.toBytes()));
  return {
    proof: nacl.hash(join(ascii('P'), k)).slice(0, 32),
    box: nacl.hash(join(ascii('C'), k)).slice(0, nacl.secretbox.keyLength),
  };
}

/** Divide in righe ciò che arriva; oltre il limite chiude. */
class Lines {
  private buf = '';
  closed = false;

  constructor(
    private socket: SocketLike,
    private onLine: (line: string) => void,
    private onClose: () => void,
  ) {
    socket.on('data', (d) => this.feed(typeof d === 'string' ? d : String(d)));
    socket.on('error', () => this.close());
    socket.on('close', () => this.close());
  }

  send(line: string) {
    if (this.closed) return;
    try {
      this.socket.write(line + '\n');
    } catch {
      this.close();
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.destroy();
    } catch {}
    this.onClose();
  }

  private feed(chunk: string) {
    this.buf += chunk;
    let i: number;
    while (!this.closed && (i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      try {
        this.onLine(line);
      } catch {
        this.close();
      }
    }
    if (this.buf.length > MAX_LINE) this.close();
  }
}

export interface CodeHostDeps {
  now(): number;
  /** Il contenuto del QR, o null se il telefono non è ancora in rete. */
  pairing(): string | null;
}

/** Telefono del bimbo: consegna il contenuto del QR a chi conosce le cifre. */
export class CodeHost {
  digits = newCode();
  private open = new Map<Lines, number>();
  private starts: number[] = [];
  private failures = 0;
  private pausedUntil = 0;

  constructor(private d: CodeHostDeps) {}

  accept(socket: SocketLike) {
    if (this.open.size >= MAX_OPEN || this.d.now() < this.pausedUntil) {
      socket.destroy();
      return;
    }
    const digits = this.digits;
    let finish: ((yg: Uint8Array | null, proof: Uint8Array | null) => void) | null = null;
    const line: Lines = new Lines(
      socket,
      (text) => {
        const [a = '', b = ''] = text.split(' ');
        if (finish) {
          const f = finish;
          finish = () => line.close();
          return f(fromB64(a), fromB64(b));
        }
        const nonceG = a === HELLO ? fromB64(b) : null;
        if (nonceG?.length !== NONCE || !this.mayStart()) return line.close();
        const nonceB = nacl.randomBytes(NONCE);
        const secret = secretScalar();
        const yb = base(digits, nonceG, nonceB).multiply(secret).toBytes();
        finish = (yg, proof) => {
          const point = parsePoint(yg);
          const k = point && keys(point.multiply(secret), nonceG, nonceB, yg!, yb);
          const pairing = this.d.pairing();
          if (!k || proof?.length !== 32 || !nacl.verify(k.proof, proof)) {
            this.fail();
          } else if (pairing) {
            const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
            line.send(toB64(join(nonce, nacl.secretbox(ascii(pairing), nonce, k.box))));
            return;
          }
          line.close();
        };
        line.send(`${toB64(nonceB)} ${toB64(yb)}`);
      },
      () => this.open.delete(line),
    );
    this.open.set(line, this.d.now());
  }

  /** Niente timer: a schermo spento Android li ferma. */
  tick() {
    const now = this.d.now();
    for (const [line, at] of [...this.open]) if (now - at > EXCHANGE_MS) line.close();
  }

  stop() {
    this.pausedUntil = Infinity;
    [...this.open.keys()].forEach((l) => l.close());
  }

  private mayStart(): boolean {
    const now = this.d.now();
    this.starts = this.starts.filter((t) => now - t < WINDOW_MS);
    if (now < this.pausedUntil || this.starts.length >= MAX_PER_WINDOW) return false;
    this.starts.push(now);
    return true;
  }

  private fail() {
    if (++this.failures < MAX_FAILURES) return;
    this.failures = 0;
    this.digits = newCode();
    this.pausedUntil = this.d.now() + PAUSE_MS;
    // Gli scambi già aperti usano il codice vecchio.
    [...this.open.keys()].forEach((l) => l.close());
  }
}

/** Telefono del genitore: il contenuto del QR, oppure null se le cifre non coincidono. */
export function askPairing(digits: string, socket: SocketLike): Promise<string | null> {
  return new Promise((resolve) => {
    const nonceG = nacl.randomBytes(NONCE);
    let box: Uint8Array | null = null;
    const end = (pairing: string | null) => {
      clearTimeout(timer);
      resolve(pairing);
      line.close();
    };
    const line: Lines = new Lines(
      socket,
      (text) => {
        if (box) {
          const all = fromB64(text);
          const n = nacl.secretbox.nonceLength;
          const plain = all && all.length > n ? nacl.secretbox.open(all.slice(n), all.slice(0, n), box) : null;
          const pairing = plain && String.fromCharCode(...plain);
          return end(pairing && decodePairing(pairing) ? pairing : null);
        }
        const [a = '', b = ''] = text.split(' ');
        const nonceB = fromB64(a);
        const yb = fromB64(b);
        const point = parsePoint(yb);
        if (nonceB?.length !== NONCE || !point) return end(null);
        const secret = secretScalar();
        const yg = base(digits, nonceG, nonceB).multiply(secret).toBytes();
        const k = keys(point.multiply(secret), nonceG, nonceB, yg, yb!);
        box = k.box;
        line.send(`${toB64(yg)} ${toB64(k.proof)}`);
      },
      () => end(null),
    );
    const timer = setTimeout(() => end(null), EXCHANGE_MS);
    socket.on('connect', () => line.send(`${HELLO} ${toB64(nonceG)}`));
  });
}

/**
 * Gli altri indirizzi delle reti /24 a cui è collegato questo telefono, dal più vicino:
 * il router di casa assegna numeri vicini, e così la ricerca finisce quasi sempre subito.
 */
export function neighbours(own: string[]): string[] {
  const out = new Map<string, number>();
  for (const a of own) {
    const dot = a.lastIndexOf('.') + 1;
    for (let i = 1; i < 255; i++) out.set(a.slice(0, dot) + i, Math.abs(i - Number(a.slice(dot))));
  }
  own.forEach((a) => out.delete(a));
  return [...out].sort((x, y) => x[1] - y[1]).map(([address]) => address);
}
