/** Prova completa: vero TCP, vero WebRTC, microfono finto. */
import net from 'node:net';
import wrtc from '@roamhq/wrtc';
import { afterEach, expect, it } from 'vitest';
import { BabySession } from '../src/core/baby';
import { ParentSession } from '../src/core/parent';
import { SessionLog } from '../src/core/log';
import { VoiceReceiver } from '../src/core/room';
import { Rtc } from '../src/core/rtc';
import { Pairing, newKey } from '../src/core/protocol';

const W = wrtc as any;
const rtc: Rtc = {
  createPeer: () => new W.RTCPeerConnection({ iceServers: [] }),
  description: (type, sdp) => ({ type, sdp }),
  candidate: (c) => c,
};
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).reverse().forEach((f) => f()));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error('scaduto: ' + what);
    await sleep(50);
  }
}

function fakeMic() {
  const src = new W.nonstandard.RTCAudioSource();
  const track = src.createTrack();
  const mic = { amp: 0.4, on: true, stream: new W.MediaStream([track]) };
  let n = 0;
  const h = setInterval(() => {
    if (!mic.on) return;
    const samples = new Int16Array(480);
    for (let i = 0; i < 480; i++) samples[i] = Math.sin((n++ * 2 * Math.PI * 440) / 48000) * mic.amp * 32767;
    src.onData({ samples, sampleRate: 48000, bitsPerSample: 16, channelCount: 1, numberOfFrames: 480 });
  }, 10);
  cleanup.push(() => clearInterval(h), () => track.stop());
  return mic;
}

async function baby(key: Uint8Array, port = 0, zeroMeansDead = true) {
  const mic = fakeMic();
  const files = new Map<string, Buffer>();
  const commands: any[] = [];
  const said: string[] = [];
  let joins = 0;
  const heard = { bytes: Buffer.alloc(0), id: '' };
  const voice = new VoiceReceiver({
    write: (o, d) => (heard.bytes = Buffer.concat([heard.bytes.subarray(0, o), Buffer.from(d, 'base64')])),
    done: (id) => (heard.id = id),
  });
  let noisy = false;
  const log = new SessionLog('s' + Math.random().toString(36).slice(2), Date.now());
  const s = new BabySession({
    log, fineLevels: () => [0.1, 0.2], status: () => ({ zoom: 2, record: 'clip' }),
    read: (id, o, n) => files.get(id)?.subarray(o, o + n).toString('base64') ?? null,
    onJoin: () => joins++,
    onCommand: (c) => commands.push(c), onLevel: (v) => (noisy = v),
    rtc, key, stream: mic.stream, now: Date.now, zeroMeansDead,
    battery: () => ({ level: 0.8, charging: true }), onChange: () => {},
    onSay: (d) => said.push(d), onVoice: (m) => voice.handle(m),
  });
  await s.start();
  const socks = new Set<net.Socket>();
  const server = net.createServer((x) => { socks.add(x); s.accept(x as any); });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
  const h = setInterval(() => s.tick(), 500);
  let dead = false;
  /** Come se il telefono si spegnesse: nessun saluto. */
  const kill = () => {
    if (dead) return;
    dead = true;
    clearInterval(h);
    server.close();
    socks.forEach((x) => x.destroy());
    (s as any).conns.forEach((c: any) => c.pc?.close());
    (s as any).anchor.forEach((p: any) => p.close());
  };
  cleanup.push(kill);
  return { said, heard, s, mic, log, files, commands, isNoisy: () => noisy, joins: () => joins, kill, port: (server.address() as net.AddressInfo).port, stopTicks: () => clearInterval(h) };
}

function parent(pairing: Pairing, id = 'g1', recorded?: Buffer) {
  const got = new Map<string, Buffer>();
  const s = new ParentSession({
    onHeartbeat: () => {}, onLog: () => {}, onProgress: () => {},
    write: (seg, o, d) => got.set(seg.id, Buffer.concat([(got.get(seg.id) ?? Buffer.alloc(0)).subarray(0, o), Buffer.from(d, 'base64')])),
    rtc, pairing, id, name: 'Papà ❤', now: Date.now,
    connect: (host, port) => net.connect({ host, port }) as any, onChange: () => {},
    readVoice: (o, n) => recorded?.subarray(o, o + n).toString('base64') ?? null,
  });
  // Stessa regola dell'allarme nativo: 10 secondi senza battito.
  const p = { s, got, lastBeat: Date.now(), beats: 0 };
  const h = setInterval(() => {
    s.tick();
    if (s.healthy()) { p.lastBeat = Date.now(); p.beats++; }
  }, 500);
  cleanup.push(() => { clearInterval(h); s.stop(); });
  return p;
}

it('si collega, riceve audio e battito, segue il livello', async () => {
  const key = newKey();
  const b = await baby(key);
  expect(b.joins()).toBe(0);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.s.state === 'live', 8000, 'live');
  expect(b.joins()).toBe(1);
  await until(() => (p.s.heartbeat?.level ?? 0) > 0.2, 4000, 'livello');
  expect(p.s.heartbeat).toMatchObject({ mic: 'ok', battery: 0.8, charging: true });
  expect(b.s.listeners).toEqual([{ id: 'g1', name: 'Papà ❤', connected: true }]);
  b.mic.amp = 0.001;
  await until(() => (p.s.heartbeat?.level ?? 1) < 0.05, 5000, 'silenzio');
  expect(p.s.state).toBe('live');
});

it('chi non ha il QR non si collega', async () => {
  const b = await baby(newKey());
  const p = parent({ key: newKey(), port: b.port, addresses: ['127.0.0.1'] });
  await sleep(4000);
  expect(p.s.state).toBe('connecting');
  expect(p.beats).toBe(0);
  expect(b.s.listeners).toEqual([]);
  expect(b.joins()).toBe(0);
});

it('un indirizzo irraggiungibile nel QR non blocca quello giusto', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['10.255.255.1', '127.0.0.1'] });
  await until(() => p.s.state === 'live', 8000, 'live');
});

it('due genitori insieme', async () => {
  const key = newKey();
  const b = await baby(key);
  const pair = { key, port: b.port, addresses: ['127.0.0.1'] };
  const p1 = parent(pair, 'g1');
  const p2 = parent(pair, 'g2');
  await until(() => p1.s.state === 'live' && p2.s.state === 'live', 10000, 'due live');
  expect(b.s.listeners.length).toBe(2);
});

it('telefono del bimbo spento: il battito si ferma, poi si ricollega da solo', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.s.state === 'live', 8000, 'live');
  await until(() => p.beats >= 2, 5000, 'primi battiti');
  b.kill();
  await until(() => p.s.state === 'lost', 5000, 'lost');
  const beats = p.beats;
  await sleep(11000);
  expect(p.beats).toBe(beats);
  expect(Date.now() - p.lastBeat).toBeGreaterThan(10000);
  await baby(key, b.port);
  await until(() => p.s.state === 'live', 20000, 'ricollegato');
}, 60000);

it('microfono fermo o rubato da un’altra app: niente battito', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.s.state === 'live', 8000, 'live');
  b.mic.on = false;
  await until(() => !p.s.healthy(), 8000, 'non sano');
  await sleep(1500);
  const beats = p.beats;
  await sleep(6000);
  expect(p.beats).toBe(beats);
  b.mic.on = true;
  await until(() => p.s.state === 'live', 20000, 'torna live');
}, 60000);

it('app del bimbo bloccata ma audio ancora attivo: niente battito', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.s.state === 'live', 8000, 'live');
  b.stopTicks();
  await until(() => !p.s.healthy(), 5000, 'non sano');
}, 30000);

it('fermato sul telefono del bimbo: stato chiaro e niente battito', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.s.state === 'live', 8000, 'live');
  b.stopTicks();
  b.s.stop();
  await until(() => !p.s.healthy(), 5000, 'fermato');
  // Resta «fermato» anche mentre prova a ricollegarsi: è da qui che parte il conto prima dell'allarme.
  await sleep(6000);
  expect(p.s.state).toBe('stopped');
  expect(p.s.stoppedAt).toBeGreaterThan(Date.now() - 12000);
}, 30000);

function fakeCamera() {
  const src = new W.nonstandard.RTCVideoSource();
  const track = src.createTrack();
  const data = new Uint8ClampedArray((320 * 240 * 3) / 2).fill(120);
  const cam = { on: true, track };
  const h = setInterval(() => {
    data[Math.floor(Math.random() * 7000)] = 255;
    if (cam.on) src.onFrame({ width: 320, height: 240, data });
  }, 66);
  cleanup.push(() => clearInterval(h), () => track.stop());
  return cam;
}

it('video: parte solo se guardi, si ferma, si riaccende, e l’audio non ne risente', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.s.state === 'live', 8000, 'live');
  const cam = fakeCamera();
  await b.s.setCamera(cam.track);
  await sleep(2000);
  expect(p.s.video).toBe('off');
  p.s.setWatching(true);
  await until(() => p.s.video === 'live', 10000, 'video in diretta');
  expect(p.s.videoTrack.kind).toBe('video');

  cam.on = false;
  await until(() => p.s.video === 'frozen', 8000, 'fermo riconosciuto');
  expect(p.s.state).toBe('live');
  cam.on = true;
  await until(() => p.s.video === 'live', 10000, 'riparte');

  p.s.setWatching(false);
  await sleep(1500);
  const before = (p.s as any).link.frames;
  await sleep(2000);
  expect((p.s as any).link.frames - before).toBeLessThan(3);

  p.s.setWatching(true);
  await until(() => p.s.video === 'live', 10000, 'riparte di nuovo');
  await b.s.setCamera(null, true);
  await until(() => p.s.video === 'paused', 4000, 'in pausa');
  await b.s.setCamera(null);
  await until(() => p.s.video === 'off', 4000, 'spento dal bimbo');
  expect(p.s.healthy()).toBe(true);
  expect(p.s.attempts).toBe(1);
}, 60000);

it('video: torna da solo dopo una riconnessione', async () => {
  const key = newKey();
  const b = await baby(key);
  await b.s.setCamera(fakeCamera().track);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  p.s.setWatching(true);
  await until(() => p.s.video === 'live', 15000, 'video');
  (b.s as any).conns.forEach((c: any) => c.pc.close());
  await until(() => p.s.video !== 'live', 8000, 'caduto');
  await until(() => p.s.video === 'live', 25000, 'tornato');
}, 60000);

it('cronologia: rumori e livelli arrivano al genitore, anche a chi si collega dopo', async () => {
  const key = newKey();
  const b = await baby(key);
  b.mic.amp = 0.001;
  await sleep(2500);
  b.mic.amp = 0.5;
  await until(() => b.isNoisy(), 6000, 'rumore riconosciuto');
  await sleep(1500);
  b.mic.amp = 0.001;
  await until(() => !b.isNoisy(), 12000, 'rumore finito');
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.s.log.data?.events.length === 1, 9000, 'evento ricevuto');
  const e = p.s.log.data!.events[0]!;
  expect(e.start).toBeGreaterThan(1000);
  expect(e.end - e.start).toBeGreaterThan(1500);
  expect(p.s.log.data!.levels.length).toBeGreaterThan(8);
  await until(() => p.s.log.data!.levels.length >= b.log.levels.length - 2, 4000, 'allineato');
  expect(b.log.levels.startsWith(p.s.log.data!.levels)).toBe(true);
  expect(Math.abs(p.s.log.data!.startedAt - b.log.startedAt)).toBeLessThan(500);
}, 60000);

it('filmati: copia identica, e riprende dopo una caduta senza toccare il battito', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.beats > 1, 9000, 'live');
  const data = Buffer.from(Uint8Array.from({ length: 6_000_001 }, (_, i) => (i * 31 + (i >> 9)) & 255));
  b.files.set('f1', data);
  b.log.addSegment({ id: 'f1', kind: 'clip', start: 0, end: 9000, bytes: data.length, video: true });
  await until(() => p.s.log.data?.segments.length === 1, 4000, 'elenco');
  const seg = p.s.log.data!.segments[0]!;
  expect(b.s.outgoing).toMatchObject({ left: data.length, bytes: data.length });
  const started = Date.now();
  const done = p.s.downloads.get(seg, true);
  await until(() => (p.got.get('f1')?.length ?? 0) > 500_000, 9000, 'in corso');
  (b.s as any).conns.forEach((c: any) => c.pc.close());
  expect(await done).toBe(true);
  expect(p.got.get('f1')!.equals(data)).toBe(true);
  expect(b.s.outgoing.left).toBe(0);
  expect(Date.now() - b.s.outgoing.asked).toBeLessThan(5000);
  console.log('6 MB con caduta in', Date.now() - started, 'ms');
  b.log.removeSegments(new Set(['f1']));
  b.log.addSegment({ ...seg, id: 'f2' });
  expect(await p.s.downloads.get({ ...seg, id: 'f2' }, true)).toBe(false);
}, 60000);

it('comandi: arrivano solo quelli validi', async () => {
  const key = newKey();
  const b = await baby(key);
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] });
  await until(() => p.beats > 0, 9000, 'live');
  expect(p.s.heartbeat).toMatchObject({ zoom: 2, record: 'clip' });
  p.s.command({ t: 'zoom', v: 3 });
  p.s.command({ t: 'zoom', v: 99 });
  p.s.command({ t: 'rec', v: 'full' });
  p.s.command({ t: 'cut' });
  await sleep(500);
  expect(b.commands).toEqual([{ t: 'zoom', v: 3 }, { t: 'rec', v: 'full' }, { t: 'cut' }]);
}, 20000);

it('voce: il genitore parla in diretta e manda la sua registrazione', async () => {
  const key = newKey();
  const b = await baby(key);
  const recorded = Buffer.from(Uint8Array.from({ length: 300_000 }, (_, i) => (i * 13) & 255));
  const p = parent({ key, port: b.port, addresses: ['127.0.0.1'] }, 'g1', recorded);
  await until(() => p.beats > 0, 15000, 'collegamento');
  // Il canale dei filmati si apre insieme al battito, a volte un attimo dopo.
  await until(() => {
    p.s.say('AAAA');
    return b.said.length > 0;
  }, 5000, 'voce in diretta');
  expect(b.said[0]).toBe('AAAA');
  p.s.voice.start('v1', recorded.length);
  await until(() => b.heard.id === 'v1', 10000, 'registrazione');
  expect(b.heard.bytes.equals(recorded)).toBe(true);
  p.s.command({ t: 'lull', v: 'voice', min: 20 });
  await until(() => b.commands.some((c) => c.t === 'lull'), 5000, 'comando');
}, 40000);

it('ritrova il telefono del bimbo che ha cambiato indirizzo', async () => {
  const key = newKey();
  const b = await baby(key);
  // A questo indirizzo non c'è più nessuno.
  const p = parent({ key, port: b.port, addresses: ['127.0.0.9'] });
  p.s.extra = ['127.0.0.1'];
  await until(() => p.s.state === 'live', 12000, 'live');
}, 20000);
