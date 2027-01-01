/**
 * Telefono del genitore: si collega, controlla che l'audio arrivi davvero e si ricollega.
 *
 * healthy() è vero solo se TUTTO funziona: battito recente, pacchetti audio in arrivo e
 * microfono del bimbo vivo. Solo allora l'app "dà il battito" all'allarme nativo, che
 * suona da solo se il battito manca. Qualunque guasto porta quindi all'allarme.
 */
import { Command, Heartbeat, IceQueue, Rtc, on, parseHeartbeat, parseJson, readStats } from './rtc';
import { LogMirror, Segment } from './log';
import { VoiceSender } from './room';
import { Downloader } from './transfer';
import { Message, Pairing, SecureLine, SocketLike, randomId } from './protocol';

const NEGOTIATE_MS = 8000;
const STALE_MS = 2500;
const REJOIN_MS = 4000;
const FROZEN_MS = 4000;

export type ParentState = 'connecting' | 'live' | 'lost' | 'micDead' | 'stopped' | 'full';

export type VideoState = 'off' | 'paused' | 'waiting' | 'live' | 'frozen';

export interface ParentDeps {
  rtc: Rtc;
  pairing: Pairing;
  id: string;
  name: string;
  now(): number;
  connect(host: string, port: number): SocketLike;
  onChange(): void;
  /** Un battito è arrivato: si può disegnare l'onda. */
  onHeartbeat(h: Heartbeat): void;
  onLog(): void;
  write(segment: Segment, offset: number, data: string): void;
  onProgress(segment: Segment, fraction: number): void;
  readVoice?(offset: number, length: number): string | null;
}

interface Link {
  startedAt: number;
  lines: SecureLine[];
  line: SecureLine | null;
  session: string;
  pc: any;
  ice: IceQueue | null;
  dcOpen: boolean;
  lastHb: number;
  lastPacket: number;
  packets: number;
  dc: any;
  files: any;
  frames: number;
  lastFrame: number;
  healthyAt: number;
  bye: boolean;
  full: boolean;
}

export class ParentSession {
  heartbeat: Heartbeat | null = null;
  attempts = 0;
  everLive = false;
  /** Quando il monitor è stato fermato di proposito; zero se non è successo. Vale finché l'audio non torna. */
  stoppedAt = 0;
  private link: Link | null = null;
  /** Traccia video remota: esiste sempre, ma mostra immagini solo se video è 'live'. */
  videoTrack: any = null;
  private watching = false;
  private track: any = null;
  private muted = false;
  private stopped = false;
  private polling = false;

  /** Altri indirizzi dove provare: il telefono del bimbo può averlo cambiato. La chiave resta la prova che è lui. */
  extra: string[] = [];

  readonly log = new LogMirror();
  readonly downloads: Downloader;
  /** La registrazione da suonare nella stanza. */
  readonly voice: VoiceSender;
  private ticks = 0;

  constructor(private d: ParentDeps) {
    this.voice = new VoiceSender({
      now: () => d.now(),
      send: (text) => this.sendFile(text),
      read: (offset, length) => d.readVoice?.(offset, length) ?? null,
    });
    this.downloads = new Downloader({
      now: () => d.now(),
      write: (s, offset, data) => d.write(s, offset, data),
      onProgress: (s, f) => d.onProgress(s, f),
      send: (text) => this.sendFile(text),
    });
  }

  private sendFile(text: string): boolean {
    const files = this.link?.files;
    if (files?.readyState !== 'open') return false;
    try {
      files.send(text);
      return true;
    } catch {
      return false;
    }
  }

  /** La voce in diretta. Se il canale è chiuso si perde: una frase vecchia non serve più. */
  say(pcm: string) {
    this.sendFile(JSON.stringify({ t: 'say', d: pcm }));
  }

  get state(): ParentState {
    const l = this.link;
    if (this.healthy()) return 'live';
    if (l?.full) return 'full';
    if (this.stoppedAt) return 'stopped';
    if (l?.dcOpen && this.fresh(l.lastHb) && this.heartbeat?.mic === 'dead') return 'micDead';
    return this.everLive ? 'lost' : 'connecting';
  }

  healthy(): boolean {
    const l = this.link;
    return (
      !!l &&
      l.dcOpen &&
      !l.bye &&
      this.fresh(l.lastHb) &&
      this.fresh(l.lastPacket) &&
      this.heartbeat?.mic !== 'dead'
    );
  }

  /**
   * 'frozen' serve a non mostrare mai un'immagine ferma come se fosse in diretta.
   * Il video non decide l'allarme: quello dipende solo dall'audio.
   */
  get video(): VideoState {
    const l = this.link;
    const camera = this.heartbeat?.video ?? 'off';
    if (!l || camera === 'off' || !this.healthy()) return 'off';
    if (camera === 'paused') return 'paused';
    if (!this.watching) return 'off';
    if (!l.lastFrame) return 'waiting';
    return this.d.now() - l.lastFrame < FROZEN_MS ? 'live' : 'frozen';
  }

  setWatching(on: boolean) {
    if (on === this.watching) return;
    this.watching = on;
    if (this.link) this.link.lastFrame = 0;
    this.sendWatching();
  }

  command(c: Command) {
    this.send(JSON.stringify(c));
  }

  private send(text: string) {
    try {
      const dc = this.link?.dc;
      if (dc?.readyState === 'open') dc.send(text);
    } catch {}
  }

  private sendWatching() {
    this.command({ t: 'watch', on: this.watching });
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.track) this.track.enabled = !muted;
  }

  tick() {
    if (this.stopped) return;
    const now = this.d.now();
    const l = this.link;
    if (!l) {
      this.open();
    } else if (this.healthy()) {
      l.healthyAt = now;
      this.stoppedAt = 0;
      this.everLive = true;
    } else {
      const micOnly = this.state === 'micDead';
      const limit = l.healthyAt ? REJOIN_MS : NEGOTIATE_MS;
      if (!micOnly && now - Math.max(l.healthyAt, l.startedAt) > limit) {
        this.close();
        this.open();
      }
    }
    this.poll();
    if (this.ticks++ % 2 === 0) this.send(this.log.request());
    this.downloads.tick();
    this.voice.tick();
    this.d.onChange();
  }

  stop() {
    this.stopped = true;
    this.downloads.cancel();
    this.close();
  }

  private fresh(t: number) {
    return t > 0 && this.d.now() - t < STALE_MS;
  }

  private open() {
    this.attempts++;
    const l: Link = {
      startedAt: this.d.now(),
      lines: [],
      line: null,
      session: '',
      pc: null,
      ice: null,
      dcOpen: false,
      lastHb: 0,
      lastPacket: 0,
      packets: 0,
      dc: null,
      files: null,
      frames: 0,
      lastFrame: 0,
      healthyAt: 0,
      bye: false,
      full: false,
    };
    this.link = l;
    // Una lettura rimasta senza risposta sul vecchio collegamento non deve fermare quelle nuove.
    this.polling = false;
    // Prova tutti gli indirizzi insieme: vince il primo che dimostra di avere la chiave.
    for (const host of new Set([...this.d.pairing.addresses, ...this.extra])) {
      const nonce = randomId();
      let socket: SocketLike;
      try {
        socket = this.d.connect(host, this.d.pairing.port);
      } catch {
        continue;
      }
      const line: SecureLine = new SecureLine(
        socket,
        this.d.pairing.key,
        (m) => this.handle(l, line, nonce, m),
        () => {},
      );
      l.lines.push(line);
      socket.on('connect', () =>
        line.send({ t: 'hi', n: nonce, id: this.d.id, name: this.d.name }),
      );
    }
  }

  private close() {
    const l = this.link;
    if (!l) return;
    this.link = null;
    this.track = null;
    this.videoTrack = null;
    l.lines.forEach((x) => x.close());
    try {
      l.pc?.close();
    } catch {}
  }

  private handle(l: Link, line: SecureLine, nonce: string, m: Message) {
    if (l !== this.link) return line.close();
    if (m.t === 'ch') {
      if (m.n !== nonce || (l.line && l.line !== line)) return line.close();
      if (l.line) return;
      l.line = line;
      l.session = m.s;
      l.lines.forEach((x) => x !== line && x.close());
      line.send({ t: 'join', s: m.s });
      return;
    }
    if (line !== l.line || !('s' in m) || m.s !== l.session) return line.close();
    if (m.t === 'full') {
      l.full = true;
    } else if (m.t === 'offer' && m.n === nonce && !l.pc) {
      this.answer(l, m.sdp).catch(() => l === this.link && this.close());
    } else if (m.t === 'ice' && m.from === 'b') {
      l.ice?.add(m.c);
    }
  }

  private async answer(l: Link, sdp: string) {
    const { rtc } = this.d;
    const pc = (l.pc = rtc.createPeer());
    l.ice = new IceQueue(pc, rtc);
    on(pc, 'icecandidate', (e) => {
      if (!e.candidate) return;
      const { candidate, sdpMid, sdpMLineIndex } = e.candidate;
      l.line?.send({
        t: 'ice',
        s: l.session,
        from: 'p',
        c: { candidate, sdpMid, sdpMLineIndex },
      });
    });
    on(pc, 'track', (e) => {
      if (l !== this.link) return;
      if (e.track.kind === 'video') {
        this.videoTrack = e.track;
        return;
      }
      this.track = e.track;
      e.track.enabled = !this.muted;
    });
    on(pc, 'datachannel', (e) => {
      if (e.channel.label === 'filmati') {
        l.files = e.channel;
        on(e.channel, 'message', (ev) => {
          if (l !== this.link) return;
          const m = parseJson(ev.data) ?? {};
          if (m.t === 'got') this.voice.handle(m);
          else this.downloads.handle(m);
        });
        return;
      }
      l.dcOpen = true;
      l.dc = e.channel;
      on(e.channel, 'open', () => this.sendWatching());
      this.sendWatching();
      on(e.channel, 'message', (ev) => this.onData(l, ev.data));
      on(e.channel, 'close', () => (l.dcOpen = false));
    });
    await pc.setRemoteDescription(rtc.description('offer', sdp));
    l.ice.flush();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    l.line?.send({ t: 'answer', s: l.session, sdp: answer.sdp });
  }

  private onData(l: Link, data: unknown) {
    if (l !== this.link) return;
    if (typeof data === 'string' && data.startsWith('{"t":"log"')) {
      if (this.log.apply(parseJson(data), this.d.now())) this.d.onLog();
      return;
    }
    const hb = parseHeartbeat(data);
    if (hb === 'bye') {
      l.bye = true;
      this.stoppedAt = this.d.now();
    } else if (hb) {
      this.heartbeat = hb;
      l.lastHb = this.d.now();
      this.d.onHeartbeat(hb);
    }
  }

  private poll() {
    const l = this.link;
    if (!l?.pc || this.polling) return;
    this.polling = true;
    readStats(l.pc)
      .then((stat) => {
        const frames = Number(stat('inbound-rtp', 'video')?.framesReceived ?? 0);
        if (frames > l.frames) {
          l.frames = frames;
          l.lastFrame = this.d.now();
        }
        const n = Number(stat('inbound-rtp', 'audio')?.packetsReceived ?? 0);
        if (n > l.packets) {
          l.packets = n;
          l.lastPacket = this.d.now();
        }
      })
      .catch(() => {})
      .then(() => {
        this.polling = false;
      });
  }
}
