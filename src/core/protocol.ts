/**
 * Abbinamento e messaggi cifrati tra i due telefoni.
 *
 * Il QR contiene una chiave casuale nuova a ogni sessione. Tutto ciò che passa sul
 * socket è cifrato e autenticato con quella chiave (NaCl secretbox): chi è sulla stessa
 * Wi-Fi ma non ha visto il QR non può né ascoltare né collegarsi. L'audio WebRTC è
 * cifrato a parte (DTLS-SRTP) e le sue impronte viaggiano dentro questi messaggi.
 */
import nacl from 'tweetnacl';

export interface Pairing {
  key: Uint8Array;
  port: number;
  addresses: string[];
}

export interface SocketLike {
  write(data: string): unknown;
  destroy(): unknown;
  on(event: string, cb: (arg?: any) => void): unknown;
}

export type Message =
  | { t: 'hi'; n: string; id: string; name: string }
  | { t: 'ch'; n: string; s: string }
  | { t: 'join'; s: string }
  | { t: 'full'; s: string; n: string }
  | { t: 'offer'; s: string; n: string; sdp: string }
  | { t: 'answer'; s: string; sdp: string }
  | { t: 'ice'; s: string; from: 'b' | 'p'; c: unknown };

const PREFIX = 'NIN1';
const MAX_LINE = 128 * 1024;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function toB64(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += ABC[(n >> 18) & 63]! + ABC[(n >> 12) & 63]!;
    if (i + 1 < b.length) out += ABC[(n >> 6) & 63]!;
    if (i + 2 < b.length) out += ABC[n & 63]!;
  }
  return out;
}

export function fromB64(s: string): Uint8Array | null {
  if (s.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ABC.indexOf(s[i]!);
    if (v < 0) return null;
    acc = ((acc << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 255;
    }
  }
  return out;
}

export const randomId = (bytes = 12) => toB64(nacl.randomBytes(bytes));
export const newKey = () => nacl.randomBytes(nacl.secretbox.keyLength);

export function encodePairing(p: Pairing): string {
  return [PREFIX, toB64(p.key), p.port, p.addresses.join(',')].join('/');
}

export function decodePairing(text: string): Pairing | null {
  const parts = text.trim().split('/');
  if (parts.length !== 4 || parts[0] !== PREFIX) return null;
  const key = fromB64(parts[1]!);
  const port = Number(parts[2]);
  const addresses = parts[3]!.split(',').filter(isPrivateIPv4);
  if (!key || key.length !== nacl.secretbox.keyLength) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (addresses.length === 0 || addresses.length > 8) return null;
  return { key, port, addresses };
}

/** Un QR non deve mai poter far collegare il telefono a un indirizzo su internet. */
export function isPrivateIPv4(a: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (!m) return false;
  const [x, y, z, w] = m.slice(1).map(Number) as [number, number, number, number];
  if ([x, y, z, w].some((v) => v > 255)) return false;
  return (
    x === 10 ||
    x === 127 ||
    (x === 172 && y >= 16 && y <= 31) ||
    (x === 192 && y === 168) ||
    (x === 169 && y === 254) ||
    (x === 100 && y >= 64 && y <= 127)
  );
}

function seal(key: Uint8Array, msg: Message): string {
  // ASCII puro, così ogni carattere è un byte e non serve TextEncoder.
  const json = JSON.stringify(msg).replace(
    /[\u0080-\uffff]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
  const plain = new Uint8Array(json.length);
  for (let i = 0; i < json.length; i++) plain[i] = json.charCodeAt(i);
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(plain, nonce, key);
  const all = new Uint8Array(nonce.length + box.length);
  all.set(nonce);
  all.set(box, nonce.length);
  return toB64(all);
}

function open(key: Uint8Array, line: string): Message | null {
  const all = fromB64(line);
  if (!all || all.length <= nacl.secretbox.nonceLength) return null;
  const n = nacl.secretbox.nonceLength;
  const plain = nacl.secretbox.open(all.slice(n), all.slice(0, n), key);
  if (!plain) return null;
  let s = '';
  for (let i = 0; i < plain.length; i++) s += String.fromCharCode(plain[i]!);
  try {
    const m = JSON.parse(s);
    return m && typeof m.t === 'string' ? (m as Message) : null;
  } catch {
    return null;
  }
}

/** Socket TCP con un messaggio cifrato per riga. */
export class SecureLine {
  private buf = '';
  closed = false;

  constructor(
    private socket: SocketLike,
    private key: Uint8Array,
    private onMessage: (m: Message) => void,
    private onClose: () => void,
  ) {
    socket.on('data', (d) => this.feed(typeof d === 'string' ? d : String(d)));
    socket.on('error', () => this.close());
    socket.on('close', () => this.close());
  }

  send(m: Message) {
    if (this.closed) return;
    try {
      this.socket.write(seal(this.key, m) + '\n');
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
      const m = open(this.key, line);
      // Chiave sbagliata o dati alterati: si chiude senza rispondere.
      if (!m) return this.close();
      this.onMessage(m);
    }
    if (this.buf.length > MAX_LINE) this.close();
  }
}
