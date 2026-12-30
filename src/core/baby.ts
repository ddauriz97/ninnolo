/**
 * Telefono nella stanza del bimbo: accetta gli ascoltatori e manda audio e battito.
 *
 * Niente setTimeout: a schermo spento Android ferma i timer JavaScript. Il tempo arriva
 * da tick(), chiamato due volte al secondo dal codice nativo.
 */
import { Heartbeat, IceQueue, Rtc, findStat, on } from './rtc';
import { Message, SecureLine, SocketLike, randomId } from './protocol';

const MAX_LISTENERS = 4;
const HANDSHAKE_MS = 8000;
const GONE_MS = 30000;
const MIC_STALL_MS = 3000;
const MIC_ZERO_MS = 15000;

interface Conn {
  line: SecureLine;
  session: string;
  nonce: string;
  id: string;
  name: string;
  joined: boolean;
  openedAt: number;
  pc: any;
  dc: any;
  ice: IceQueue | null;
  lastOk: number;
}

export interface BabyDeps {
  rtc: Rtc;
  key: Uint8Array;
  stream: any;
  now(): number;
  battery(): { level: number; charging: boolean };
  /** Su Android lo zero assoluto vuol dire che un'altra app ha preso il microfono. */
  zeroMeansDead: boolean;
  onChange(): void;
}

export class BabySession {
  level = 0;
  mic: Heartbeat['mic'] = 'ok';
  private conns = new Set<Conn>();
  private anchor: any[] = [];
  private stopped = false;
  private polling = false;
  private lastDuration = -1;
  private lastGrowth: number;
  private lastNonZero: number;

  constructor(private d: BabyDeps) {
    this.lastGrowth = this.lastNonZero = d.now();
  }

  /**
   * Collega il microfono a un ricevitore muto dentro lo stesso telefono. Tiene il
   * microfono acceso anche senza ascoltatori: iOS non lo lascia riaccendere a schermo
   * bloccato, quindi un genitore che si ricollega troverebbe silenzio.
   */
  async start() {
    const { rtc } = this.d;
    const a = rtc.createPeer();
    const b = rtc.createPeer();
    this.anchor = [a, b];
    const toB = new IceQueue(b, rtc);
    const toA = new IceQueue(a, rtc);
    on(a, 'icecandidate', (e) => e.candidate && toB.add(plain(e.candidate)));
    on(b, 'icecandidate', (e) => e.candidate && toA.add(plain(e.candidate)));
    on(b, 'track', (e) => (e.track.enabled = false));
    this.addMic(a);
    const offer = await a.createOffer();
    await a.setLocalDescription(offer);
    await b.setRemoteDescription(rtc.description('offer', offer.sdp));
    toB.flush();
    const answer = await b.createAnswer();
    await b.setLocalDescription(answer);
    await a.setRemoteDescription(rtc.description('answer', answer.sdp));
    toA.flush();
  }

  get listeners(): { id: string; name: string; connected: boolean }[] {
    return [...this.conns]
      .filter((c) => c.joined)
      .map((c) => ({ id: c.id, name: c.name, connected: c.dc?.readyState === 'open' }));
  }

  accept(socket: SocketLike) {
    if (this.stopped || this.conns.size >= MAX_LISTENERS * 2) {
      socket.destroy();
      return;
    }
    const conn: Conn = {
      line: null as unknown as SecureLine,
      session: randomId(),
      nonce: '',
      id: '',
      name: '',
      joined: false,
      openedAt: this.d.now(),
      pc: null,
      dc: null,
      ice: null,
      lastOk: this.d.now(),
    };
    conn.line = new SecureLine(
      socket,
      this.d.key,
      (m) => this.handle(conn, m),
      // Dopo il collegamento l'audio non dipende più dal socket.
      () => !conn.joined && this.drop(conn),
    );
    this.conns.add(conn);
  }

  tick() {
    if (this.stopped) return;
    const now = this.d.now();
    for (const c of [...this.conns]) {
      if (c.dc?.readyState === 'open' && c.pc.connectionState === 'connected') c.lastOk = now;
      const limit = c.joined && c.dc ? GONE_MS : HANDSHAKE_MS;
      if (now - Math.max(c.lastOk, c.openedAt) > limit) this.drop(c);
    }
    if (this.polling) return;
    this.polling = true;
    this.measure(now)
      .then(() => this.broadcast())
      // Se la misura fallisce non parte il battito, e il genitore viene avvisato.
      .catch(() => {})
      .then(() => {
        this.polling = false;
        this.d.onChange();
      });
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    for (const c of [...this.conns]) {
      try {
        if (c.dc?.readyState === 'open') c.dc.send('{"t":"bye"}');
      } catch {}
      this.drop(c);
    }
    this.anchor.forEach((pc) => pc.close());
    this.anchor = [];
  }

  private addMic(pc: any) {
    this.d.stream.getAudioTracks().forEach((t: any) => pc.addTrack(t, this.d.stream));
  }

  private async measure(now: number) {
    const s = await findStat(
      this.anchor[0],
      (r) => r.type === 'media-source' && (r.kind ?? 'audio') === 'audio',
    );
    if (!s) {
      if (now - this.lastGrowth > MIC_STALL_MS) this.mic = 'dead';
      return;
    }
    this.level = typeof s.audioLevel === 'number' ? s.audioLevel : 0;
    const duration = typeof s.totalSamplesDuration === 'number' ? s.totalSamplesDuration : null;
    if (duration === null || duration > this.lastDuration) this.lastGrowth = now;
    if (duration !== null) this.lastDuration = duration;
    if (this.level > 0) this.lastNonZero = now;
    if (now - this.lastGrowth > MIC_STALL_MS) this.mic = 'dead';
    else if (now - this.lastNonZero > MIC_ZERO_MS) this.mic = this.d.zeroMeansDead ? 'dead' : 'silent';
    else this.mic = 'ok';
  }

  private broadcast() {
    const b = this.d.battery();
    const msg = JSON.stringify({
      t: 'hb',
      level: Math.round(this.level * 1000) / 1000,
      mic: this.mic,
      battery: Math.round(b.level * 100) / 100,
      charging: b.charging,
    });
    for (const c of this.conns) {
      try {
        if (c.dc?.readyState === 'open') c.dc.send(msg);
      } catch {}
    }
  }

  private handle(c: Conn, m: Message) {
    if (m.t === 'hi') {
      if (c.nonce) return c.line.close();
      c.nonce = String(m.n);
      c.id = String(m.id).slice(0, 40);
      c.name = String(m.name).slice(0, 40);
      c.line.send({ t: 'ch', n: c.nonce, s: c.session });
      return;
    }
    // Il codice di sessione è nuovo ogni volta: un messaggio registrato non serve a nulla.
    if (!('s' in m) || m.s !== c.session) return c.line.close();
    if (m.t === 'join' && !c.joined) {
      for (const o of [...this.conns]) if (o !== c && o.joined && o.id === c.id) this.drop(o);
      if (this.listeners.length >= MAX_LISTENERS) {
        c.line.send({ t: 'full', s: c.session, n: c.nonce });
        return;
      }
      c.joined = true;
      this.offer(c).catch(() => this.drop(c));
    } else if (m.t === 'answer' && c.pc) {
      c.pc
        .setRemoteDescription(this.d.rtc.description('answer', m.sdp))
        .then(() => c.ice?.flush())
        .catch(() => this.drop(c));
    } else if (m.t === 'ice' && m.from === 'p') {
      c.ice?.add(m.c);
    }
  }

  private async offer(c: Conn) {
    const { rtc } = this.d;
    c.pc = rtc.createPeer();
    c.ice = new IceQueue(c.pc, rtc);
    on(c.pc, 'icecandidate', (e) => {
      if (e.candidate) c.line.send({ t: 'ice', s: c.session, from: 'b', c: plain(e.candidate) });
    });
    c.dc = c.pc.createDataChannel('battito');
    this.addMic(c.pc);
    const offer = await c.pc.createOffer();
    await c.pc.setLocalDescription(offer);
    c.line.send({ t: 'offer', s: c.session, n: c.nonce, sdp: offer.sdp });
    this.d.onChange();
  }

  private drop(c: Conn) {
    if (!this.conns.delete(c)) return;
    c.line.close();
    try {
      c.pc?.close();
    } catch {}
    this.d.onChange();
  }
}

function plain(c: any) {
  return { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex };
}
