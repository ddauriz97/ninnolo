/**
 * Telefono nella stanza del bimbo: accetta gli ascoltatori e manda audio e battito.
 *
 * Niente setTimeout: a schermo spento Android ferma i timer JavaScript. Il tempo arriva
 * da tick(), chiamato due volte al secondo dal codice nativo.
 */
import { Command, Heartbeat, IceQueue, RecordState, Rtc, on, parseCommand, parseJson, readStats } from './rtc';
import { SessionLog } from './log';
import { CHUNK, ReadChunk, answerGet } from './transfer';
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
  videoSender: any;
  /** Il genitore sta guardando: a schermo spento il video non si manda. */
  watching: boolean;
  videoWork: Promise<void>;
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
  log: SessionLog;
  read: ReadChunk;
  /** Picchi recenti dal microfono, se il telefono li fornisce. */
  fineLevels(): number[];
  status(): Partial<Heartbeat> & { zoom: number; record: RecordState };
  /** Toglie dal livello quello che sta suonando questo stesso telefono. */
  clean?(level: number): number;
  /** Il rumore somiglia a un pianto; null se il telefono non lo sa dire. */
  crying?(): boolean | null;
  /** Voce del genitore in diretta: audio a 16 kHz in base64. */
  onSay?(pcm: string): void;
  /** Un pezzo della registrazione del genitore; restituisce la risposta. */
  onVoice?(m: any): string | null;
  /** Un genitore con il codice giusto si sta collegando; non ha ancora ricevuto niente. */
  onJoin?(): void;
  onCommand(c: Exclude<Command, { t: 'watch' }>): void;
  /** Chiamata a ogni misura; `noisy` è vero finché c'è rumore. */
  onLevel(noisy: boolean): void;
}

export class BabySession {
  level = 0;
  mic: Heartbeat['mic'] = 'ok';
  private conns = new Set<Conn>();
  private anchor: any[] = [];
  private camera: any = null;
  private cameraPaused = false;
  private stopped = false;
  private polling = false;
  private lastDuration = -1;
  private lastGrowth: number;
  private lastNonZero: number;
  /** Fin dove è stato mandato ogni filmato. */
  private sent = new Map<string, number>();
  private lastAsk = 0;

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

  /** Accende, cambia o spegne (null) il video, senza toccare l'audio. */
  async setCamera(track: any | null, paused = false) {
    this.camera = track;
    this.cameraPaused = paused;
    await Promise.all([...this.conns].map((c) => this.syncVideo(c)));
  }

  private syncVideo(c: Conn): Promise<void> {
    // In fila: due cambi ravvicinati non devono arrivare in disordine.
    c.videoWork = c.videoWork
      .then(() => c.videoSender?.replaceTrack(c.watching ? this.camera : null))
      .catch(() => {});
    return c.videoWork;
  }

  get listeners(): { id: string; name: string; connected: boolean }[] {
    return [...this.conns]
      .filter((c) => c.joined)
      .map((c) => ({ id: c.id, name: c.name, connected: c.dc?.readyState === 'open' }));
  }

  /** Filmati dei rumori non ancora arrivati a un genitore; `asked` è l'ultima richiesta. */
  get outgoing(): { left: number; bytes: number; asked: number } {
    let left = 0;
    let bytes = 0;
    for (const s of this.d.log.segments) {
      if (s.kind !== 'clip') continue;
      const rest = Math.max(0, s.bytes - (this.sent.get(s.id) ?? 0));
      if (!rest) continue;
      left += rest;
      bytes += s.bytes;
    }
    return { left, bytes, asked: this.lastAsk };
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
      videoSender: null,
      watching: false,
      videoWork: Promise.resolve(),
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
      .then(() => {
        // Prima il battito: un errore nel diario non deve far suonare l'allarme.
        this.broadcast();
        this.d.onLevel(this.d.log.push(this.level, now, this.d.crying?.() ?? null));
      })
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
    const s = (await readStats(this.anchor[0]))('media-source', 'audio');
    if (!s) {
      if (now - this.lastGrowth > MIC_STALL_MS) this.mic = 'dead';
      return;
    }
    this.level = typeof s.audioLevel === 'number' ? s.audioLevel : 0;
    const duration = typeof s.totalSamplesDuration === 'number' ? s.totalSamplesDuration : null;
    if (duration === null || duration > this.lastDuration) this.lastGrowth = now;
    if (duration !== null) this.lastDuration = duration;
    if (this.level > 0) this.lastNonZero = now;
    this.level = this.d.clean?.(this.level) ?? this.level;
    if (now - this.lastGrowth > MIC_STALL_MS) this.mic = 'dead';
    else if (now - this.lastNonZero > MIC_ZERO_MS) this.mic = this.d.zeroMeansDead ? 'dead' : 'silent';
    else this.mic = 'ok';
  }

  /** La forma viene dal microfono, l'altezza dalla misura usata per i rumori. */
  private fine(): number[] {
    const raw = this.d.fineLevels().slice(-2);
    const top = Math.max(0, ...raw);
    if (raw.length < 2 || top === 0) return [this.level, this.level].map(round);
    return raw.map((v) => round((v / top) * this.level));
  }

  private broadcast() {
    const b = this.d.battery();
    const msg = JSON.stringify({
      t: 'hb',
      level: round(this.level),
      mic: this.mic,
      battery: Math.round(b.level * 100) / 100,
      charging: b.charging,
      video: this.camera ? 'on' : this.cameraPaused ? 'paused' : 'off',
      fine: this.fine(),
      ...this.d.status(),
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
      this.d.onJoin?.();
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
    on(c.dc, 'message', (e) => {
      const m = parseJson(e.data);
      if (m?.t === 'pull') {
        try {
          c.dc.send(this.d.log.reply(m.id, m.from, m.rev, this.d.now()));
        } catch {}
        return;
      }
      const command = parseCommand(m);
      if (command?.t === 'watch') {
        c.watching = command.on;
        this.syncVideo(c);
      } else if (command) this.d.onCommand(command);
    });
    // Canale a parte: un filmato in viaggio non deve ritardare il battito.
    const files = c.pc.createDataChannel('filmati');
    on(files, 'message', (e) => {
      const m = parseJson(e.data);
      if (m?.t === 'say') {
        if (typeof m.d === 'string' && m.d.length < 20000) this.d.onSay?.(m.d);
        return;
      }
      if (m?.t === 'put') {
        const got = this.d.onVoice?.(m);
        if (got && files.readyState === 'open') files.send(got);
        return;
      }
      const reply = m?.t === 'get' ? answerGet(m, this.d.log.segments, this.d.read) : null;
      try {
        if (!reply || files.readyState !== 'open') return;
        files.send(reply);
        this.lastAsk = this.d.now();
        this.sent.set(m.s, Math.max(this.sent.get(m.s) ?? 0, m.o + CHUNK));
      } catch {}
    });
    this.addMic(c.pc);
    // Il canale video c'è sempre, vuoto: così si accende senza rifare il collegamento.
    c.videoSender = c.pc.addTransceiver('video', { direction: 'sendonly' }).sender;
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

const round = (v: number) => Math.round(v * 1000) / 1000;

function plain(c: any) {
  return { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex };
}
