/** L'app vera su un telefono Android virtuale, con un secondo telefono simulato qui. */
import { execFileSync, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import wrtc from '@roamhq/wrtc';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BabySession } from '../../src/core/baby';
import { SessionLog } from '../../src/core/log';
import { ParentSession } from '../../src/core/parent';
import { decodePairing } from '../../src/core/protocol';
import { Rtc } from '../../src/core/rtc';

const W = wrtc as any;
const APP = 'it.ninnolo.app';
const rtc: Rtc = {
  createPeer: () => new W.RTCPeerConnection({ iceServers: [] }),
  description: (type, sdp) => ({ type, sdp }),
  candidate: (c) => c,
};
/** Minuti di solo ascolto da misurare; 0 = prova completa. */
const LISTEN = Number(process.env.ASCOLTO || 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const adb = (...a: string[]) => execFileSync('adb', a, { maxBuffer: 64e6 });
const sh = (c: string) => adb('shell', c).toString();
async function until(f: () => boolean | Promise<boolean>, ms: number, what: string) {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) {
      shot('scaduto-' + what);
      diagnose();
      throw new Error('scaduto: ' + what);
    }
    await sleep(200);
  }
}
/** Cosa stava facendo l'app quando non ha risposto: le funzioni in corso e le ultime righe del registro. */
function diagnose() {
  try {
    const id = sh(`pidof ${APP}`).trim();
    sh(`kill -3 ${id}; sleep 3`);
    const trace = sh('cat /data/anr/$(ls -t /data/anr | head -1)');
    for (const name of ['"main"', 'mqt_v_js', 'mqt_v_native', 'pool-'])
      for (const part of trace.split('\n\n').filter((x) => x.startsWith(name.startsWith('"') ? name : `"${name}`)).slice(0, 3))
        console.log('FILO', part.split('\n').filter((l) => /^"|^  (at|-|native)/.test(l)).slice(0, 22).join('\n'));
    console.log('REGISTRO', sh(`logcat -d --pid=${id} | tail -70`));
  } catch (e) {
    console.log('diagnosi non riuscita', e);
  }
}
/** Falso se al centro dello schermo è tutto nero. */
function picture() {
  const png = PNG.sync.read(screen());
  let sum = 0;
  for (let i = 0; i < 400; i++) {
    const x = Math.floor(png.width * (0.3 + 0.4 * ((i % 20) / 20)));
    const y = Math.floor(png.height * (0.38 + 0.16 * (Math.floor(i / 20) / 20)));
    sum += png.data[(y * png.width + x) * 4]!;
  }
  return sum / 400 > 25;
}
/** Il video deve comparire entro pochi secondi; si annota quanto ci mette. */
async function seen(what: string) {
  const from = Date.now();
  await until(picture, 12000, 'video nero ' + what);
  return Math.round((Date.now() - from) / 100) / 10;
}
const screen = () => adb('exec-out', 'screencap', '-p');
/** Le immagini finiscono nel registro della build, in piccolo. */
function shot(name: string) {
  fs.writeFileSync('/tmp/s.png', screen());
  const jpg = execSync('convert /tmp/s.png -resize 300x -quality 55 jpg:- | base64 -w0').toString();
  console.log(`\n@@FOTO ${name.replace(/\W+/g, '-')} ${jpg}\n`);
}
function find(text: string): [number, number] | null {
  try {
    sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml >/dev/null 2>&1');
    const xml = sh('cat /sdcard/u.xml');
    for (const m of xml.matchAll(/<node [^>]*>/g)) {
      const n = m[0];
      const label = /text="([^"]*)"/.exec(n)![1] || /content-desc="([^"]*)"/.exec(n)![1];
      if (label !== text) continue;
      const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n)!.slice(1).map(Number);
      if (b[3]! - b[1]! < 5) continue;
      return [(b[0]! + b[2]!) / 2, (b[1]! + b[3]!) / 2];
    }
  } catch {}
  return null;
}
async function tap(text: string, scroll = false) {
  let p: [number, number] | null = null;
  await until(() => {
    p = find(text);
    if (!p && scroll) sh('input swipe 500 1500 500 900 300');
    return !!p;
  }, 60000, 'trovare ' + text);
  sh(`input tap ${p![0]} ${p![1]}`);
  await sleep(700);
}
/**
 * Dove l'onda si muove, Android non elenca i pulsanti, e cercarli ferma per minuti il telefono simulato:
 * lì si tocca per posizione (su 1080 × 2400).
 */
async function tapAt(x: number, y: number) {
  sh(`input tap ${x} ${y}`);
  await sleep(700);
}
/** Il telefono simulato a volte esita e il tocco cade mentre la schermata cambia: si riprova, come farebbe chiunque. */
async function tapUntil(x: number, y: number, done: () => boolean, what: string) {
  for (let i = 1; i <= 3; i++) {
    await tapAt(x, y);
    const end = Date.now() + 6000;
    while (!done() && Date.now() < end) await sleep(200);
    if (done()) return i > 1 && console.log(what, 'al tentativo', i);
  }
  await until(done, 0, what);
}
const back = async () => {
  sh('input keyevent 4');
  // Il telefono simulato può metterci più di un secondo a far scendere un pannello: prima, il tocco va perso.
  await sleep(2000);
};
/** Finestre dell'app: con un pannello aperto sono due. Il telefono simulato può metterci secondi. */
const windows = () => (sh('dumpsys window windows').match(/Window #\d+ Window\{[^}]*it\.ninnolo\.app\//g) ?? []).length;
async function untilWindows(n: number) {
  const end = Date.now() + 12000;
  while (windows() !== n && Date.now() < end) await sleep(300);
  console.log('finestre:', windows(), 'attese:', n);
  await sleep(1000);
}
const memory = (when: string) =>
  console.log('memoria', when, sh(`dumpsys meminfo ${APP}`).split('\n').filter((l) => /TOTAL PSS|Native Heap|Dalvik Heap|Graphics/.test(l)).map((l) => l.trim().replace(/\s+/g, ' ')).join(' | '));
/** Il numero che Android dà alla Wi-Fi di adesso: cambia ogni volta che si riaccende. */
const wifi = () => Number(/network\{(\d+)\}[^\n]*WIFI CONNECTED/.exec(sh('dumpsys connectivity'))?.[1] ?? 0);
/** Su quale rete ascoltano le porte di Ninnolo; 0 = su tutte. */
let main = 47650;
const doors = () =>
  sh('ss -tlne').split('\n').filter((l) => l.includes(`:${main} `) || l.includes(':47651 '))
    .map((l) => Number(/fwmark:(0x[0-9a-f]+)/.exec(l)?.[1] ?? 0) & 0xffff);
const crashes = () => adb('logcat', '-d', '-b', 'crash').toString();
const probe = (f: string) =>
  JSON.parse(execSync(`ffprobe -v error -show_format -show_streams -count_frames -of json ${f}`, { maxBuffer: 64e6 }).toString());

beforeAll(() => {
  adb('root');
  execSync('sleep 3; adb wait-for-device');
  for (const p of ['CAMERA', 'RECORD_AUDIO', 'POST_NOTIFICATIONS']) sh(`pm grant ${APP} android.permission.${p}`);
  // Le prove cercano i pulsanti per nome: l'app segue la lingua del telefono, che qui è l'inglese.
  sh(`cmd locale set-app-locales ${APP} --user 0 --locales it-IT`);
  // Le macchine di prova sono lente: niente finestre "non risponde" di altre app.
  sh('settings put global hide_error_dialogs 1; am force-stop com.google.android.apps.nexuslauncher');
  adb('forward', 'tcp:47650', 'tcp:47650');
  // Senza Wi-Fi l'app ha ragione a non trovare nessuno: si aspetta che il telefono simulato l'abbia.
  for (let i = 0; i < 60 && !wifi(); i++) {
    if (i % 20 === 10) sh('svc wifi disable; sleep 2; svc wifi enable');
    execSync('sleep 2');
  }
  console.log('Wi-Fi del telefono simulato:', wifi());
});
afterAll(() => {
  console.log('CRASH:', crashes().slice(0, 6000) || 'nessuno');
  console.log(adb('logcat', '-d', '-s', 'Ninnolo:*', 'ReactNativeJS:*').toString().slice(-4000));
});

it('telefono del bimbo: video, zoom, cronologia e filmato scaricato', async () => {
  sh(`monkey --pct-syskeys 0 -p ${APP} 1`);
  await until(() => !!find('Con il bimbo'), 90000, 'apertura');
  shot('home');
  await tap('Con il bimbo');
  await sleep(5000);
  shot('bimbo-inquadra');
  // Finché nessuno si collega non si registra e non nasce nessuna sessione.
  const saved = () => sh(`find /data/data/${APP}/files -name "*.mp4" -o -name "diario.json"`).trim();
  await sleep(4000);
  expect(saved()).toBe('');
  await tap('Collega l’altro telefono');
  let code: string | null = null;
  await until(() => {
    const png = PNG.sync.read(screen());
    code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data ?? null;
    return !!code;
  }, 60000, 'QR');
  shot('bimbo-qr');
  expect(saved()).toBe('');
  const pairing = { ...decodePairing(code!)!, addresses: ['127.0.0.1'] };
  // Se la porta solita è occupata Ninnolo ne usa un'altra e la scrive nel codice: la si segue, come fa un telefono vero.
  if (pairing.port !== 47650) {
    console.log('porta solita occupata, si usa la', pairing.port, sh('ss -tanp | grep 47650 || true'));
    adb('forward', `tcp:${pairing.port}`, `tcp:${pairing.port}`);
    main = pairing.port;
  }
  const got = new Map<string, Buffer>();
  const fine: number[][] = [];
  const moves: number[] = [];
  const dial = () => new ParentSession({
    rtc, pairing, id: 'prova', name: 'Prova', now: Date.now,
    connect: (host, port) => net.connect({ host, port }) as any,
    onChange: () => {}, onLog: () => {}, onProgress: () => {},
    onHeartbeat: (h) => { fine.push(h.fine); moves.push(h.move); },
    write: (s, o, d) => got.set(s.id, Buffer.concat([(got.get(s.id) ?? Buffer.alloc(0)).subarray(0, o), Buffer.from(d, 'base64')])),
  });
  let p = dial();
  const h = setInterval(() => p.tick(), 500);
  try {
    p.setWatching(true);
    await until(() => p.heartbeat !== null, 40000, 'battito');
    console.log('battito', p.heartbeat, 'stato', p.state);
    await until(() => p.video === 'live', 40000, 'video');
    p.command({ t: 'zoom', v: 3 });
    p.command({ t: 'rec', v: 'full' });
    await until(() => p.heartbeat!.zoom === 3 && p.heartbeat!.record === 'full', 5000, 'comandi');
    await sleep(3000);
    shot('bimbo-zoom');
    memory('bimbo');
    if (LISTEN) {
      // Come di notte: il genitore ascolta a schermo spento, qui si registra solo quando c'è rumore.
      p.command({ t: 'rec', v: 'clip' });
      p.setWatching(false);
      const same = sh(`pidof ${APP}`);
      let down = 0;
      for (let m = 1; m <= LISTEN; m++) {
        for (let i = 0; i < 60; i++) {
          await sleep(1000);
          if (p.state !== 'live') down++;
        }
        memory(`bimbo ${m} min, secondi senza collegamento ${down}`);
      }
      shot('bimbo-alla-fine');
      expect(sh(`pidof ${APP}`)).toBe(same);
      expect(p.state).toBe('live');
      return;
    }
    // Comandi dalla stanza accanto: luce, ninna nanna, voce.
    expect(p.heartbeat!.tools).toBe(true);
    console.log('pianto', p.heartbeat!.cry, 'movimento', p.heartbeat!.move);
    expect(p.heartbeat!.cry).toBeGreaterThanOrEqual(0);
    p.command({ t: 'light', on: true });
    await until(() => p.heartbeat!.light === true, 5000, 'luce');
    await sleep(1500);
    shot('bimbo-luce');
    p.command({ t: 'light', on: false });
    p.command({ t: 'lull', v: 'brahms', min: 10 });
    await until(() => p.heartbeat!.lull === 'brahms', 5000, 'ninna nanna');
    for (let i = 0; i < 20; i++) {
      p.say(Buffer.alloc(3200, 7).toString('base64'));
      await sleep(100);
    }
    console.log('livello con la musica', p.heartbeat!.level);
    const playing = sh('dumpsys audio | grep -i "state:started" | head -5');
    console.log('suoni:', playing);
    expect(playing).toContain('USAGE_MEDIA');
    p.command({ t: 'hush' });
    await until(() => p.heartbeat!.lull === null, 5000, 'fine della ninna nanna');
    await sleep(9000);
    expect(p.video).toBe('live');
    // Cambiando modalità il file continuo si chiude ed entra nell'elenco.
    expect(p.log.data!.segments).toEqual([]);
    console.log('movimento', moves.join(' '));
    expect(Math.max(...moves)).toBeGreaterThanOrEqual(0);
    p.command({ t: 'rec', v: 'clip' });
    await until(() => (p.log.data?.segments.length ?? 0) > 0, 15000, 'filmato in elenco');
    const s = p.log.data!.segments[0]!;
    console.log('filmato', s, 'levels', p.log.data!.levels, 'fine', JSON.stringify(fine.slice(-4)));
    expect(s.video).toBe(true);
    expect(await p.downloads.get(s, true)).toBe(true);
    fs.writeFileSync('/tmp/scaricato.mp4', got.get(s.id)!);
    const info = probe('/tmp/scaricato.mp4');
    console.log(info.streams.map((x: any) => [x.codec_name, x.width, x.height, x.duration, x.nb_read_frames, x.r_frame_rate]), info.format.duration);
    expect(info.streams.map((x: any) => x.codec_name).sort()).toEqual(['aac', 'h264']);
    expect(Number(info.format.duration)).toBeGreaterThan(9);
    execSync('ffmpeg -v error -y -ss 5 -i /tmp/scaricato.mp4 -frames:v 1 /tmp/f.png && convert /tmp/f.png -resize 300x -quality 55 /tmp/f.jpg');
    console.log('\n@@FOTO fotogramma ' + fs.readFileSync('/tmp/f.jpg').toString('base64') + '\n');
    // La Wi-Fi si spegne e torna: il genitore deve ritrovare la porta aperta sulla rete nuova.
    const before = wifi();
    console.log('Wi-Fi', before, 'porte', doors());
    expect(before).toBeGreaterThan(0);
    sh('svc wifi disable');
    await sleep(6000);
    sh('svc wifi enable');
    await until(() => wifi() > 0 && wifi() !== before, 60000, 'Wi-Fi tornata');
    await sleep(5000);
    console.log('Wi-Fi tornata', wifi(), 'porte', doors());
    p.stop();
    p = dial();
    p.setWatching(true);
    await until(() => p.state === 'live' && p.video === 'live', 40000, 'ricollegato dopo la Wi-Fi');
    shot('bimbo-ricollegato');
    expect(doors().length).toBe(2);
    expect(doors().filter((n) => n && n !== wifi()), 'porte rimaste sulla rete vecchia').toEqual([]);
  } finally {
    clearInterval(h);
    p.stop();
  }
  await sleep(2000);
  // Un rumore vero nel microfono virtuale non si può fare: si riapre e si guarda l'elenco.
  sh(`am force-stop ${APP}`);
  sh(`monkey --pct-syskeys 0 -p ${APP} 1`);
  await tap('Impostazioni');
  shot('impostazioni');
  for (const sound of ['Din don', 'Gocce', 'Carillon']) {
    await tap('Suono dell’allarme');
    await tap(sound);
    await tap('Fatto');
  }
  await tap('Se fermo io il monitor');
  shot('impostazioni-foglio');
  await tap('Fatto');
  await tap('Informazioni', true);
  await sleep(500);
  shot('informazioni');
  await back();
  await tap('Come si usa', true);
  await sleep(500);
  shot('come-si-usa');
  await back();
  await back();
  // Lo schermo segue il telefono.
  sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
  await sleep(2500);
  shot('home-girata');
  sh('settings put system user_rotation 0');
  sh('cmd uimode night yes');
  await sleep(2500);
  shot('home-scura');
  sh('cmd uimode night no');
  await sleep(1500);
  await tap('Registrazioni');
  await sleep(1500);
  shot('registrazioni');
  await tapAt(300, 664);
  await sleep(1500);
  shot('sessione-bimbo');
  // In arabo tutto si specchia, compresa la parte piena degli interruttori.
  sh(`am force-stop ${APP}; cmd locale set-app-locales ${APP} --user 0 --locales ar`);
  sh(`monkey --pct-syskeys 0 -p ${APP} 1`);
  await tap('مع الطفل');
  await sleep(4000);
  shot('arabo');
  sh(`am force-stop ${APP}; cmd locale set-app-locales ${APP} --user 0 --locales it-IT`);
  expect(crashes()).not.toContain(APP);
});

it('telefono del genitore: onda, cronologia, copia e revisione', async () => {
  const pairing = decodePairing(process.env.EXPO_PUBLIC_PROVA!)!;
  const src = new W.nonstandard.RTCAudioSource();
  const track = src.createTrack();
  let amp = 0.002;
  let n = 0;
  const mic = setInterval(() => {
    const samples = new Int16Array(480);
    for (let i = 0; i < 480; i++) samples[i] = Math.sin((n++ * 2 * Math.PI * 440) / 48000) * amp * (0.6 + 0.4 * Math.sin(n / 9000)) * 32767;
    src.onData({ samples, sampleRate: 48000, bitsPerSample: 16, channelCount: 1, numberOfFrames: 480 });
  }, 10);
  let upright = false;
  const cam = new W.nonstandard.RTCVideoSource();
  const video = cam.createTrack();
  const frame = new Uint8ClampedArray((960 * 540 * 3) / 2).fill(128);
  let k = 0;
  const camera = setInterval(() => {
    // Questa libreria non sa mandare la rotazione: in verticale i fotogrammi nascono già alti.
    const [w, h] = upright ? [540, 960] : [960, 540];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x += 1) frame[y * w + x] = ((x + k * 8) >> 6) % 2 === (y >> 6) % 2 ? 210 : 60;
    k++;
    cam.onFrame({ width: w, height: h, data: frame });
  }, 100);
  if (!fs.existsSync('/tmp/scaricato.mp4')) {
    execSync('ffmpeg -v error -f lavfi -i testsrc=s=960x540:r=15 -f lavfi -i sine=440 -t 12 -pix_fmt yuv420p /tmp/scaricato.mp4');
  }
  const clip = fs.readFileSync('/tmp/scaricato.mp4');
  // Il secondo è verticale: deve riempire lo schermo anche quando si rivede.
  execSync('ffmpeg -v error -y -f lavfi -i testsrc=s=540x960:r=15 -f lavfi -i sine=440 -t 12 -pix_fmt yuv420p /tmp/verticale.mp4');
  const tall = fs.readFileSync('/tmp/verticale.mp4');
  const log = new SessionLog('sprova1', Date.now() - 150000);
  for (let t = log.startedAt; t < Date.now(); t += 500) {
    const at = (t - log.startedAt) / 1000;
    log.push((at > 40 && at < 48) || (at > 100 && at < 112) ? 0.3 : 0.004 + 0.004 * Math.random(), t);
  }
  log.addSegment({ id: 'clip-1', kind: 'clip', start: 33000, end: 33000 + 12000, bytes: clip.length, video: true });
  log.addSegment({ id: 'clip-2', kind: 'clip', start: 95000, end: 95000 + 12000, bytes: tall.length, video: true });
  let zoom = 1;
  let light = false;
  let lull: 'brahms' | null = null;
  const said: string[] = [];
  const b = new BabySession({
    rtc, key: pairing.key, stream: new W.MediaStream([track]), now: Date.now, zeroMeansDead: false,
    battery: () => ({ level: 0.6, charging: true }), onChange: () => {}, log,
    read: (id, o, len) => (id === 'clip-2' ? tall : clip).subarray(o, o + len).toString('base64'),
    fineLevels: () => [0.5 + Math.random(), 0.5 + Math.random()], status: () => ({
      zoom, record: 'clip', tools: true, light, lull, voice: '', cry: amp > 0.1 ? 0.8 : 0, move: 0,
    }),
    onCommand: (c) => {
      if (c.t === 'zoom') zoom = c.v;
      if (c.t === 'light') light = c.on;
      if (c.t === 'lull') lull = 'brahms';
      if (c.t === 'hush') lull = null;
      if (c.t === 'cut') {
        // Come il telefono vero: chiude il filmato aperto e, se c'è ancora rumore, ne comincia un altro.
        const at = Date.now() - log.startedAt;
        log.addSegment({ id: 'clip-3', kind: 'clip', start: at - 9000, end: at, bytes: clip.length, video: true });
        log.addSegment({ id: 'clip-4', kind: 'clip', start: at + 300, end: at + 30000, bytes: clip.length, video: true });
      }
    },
    onSay: (d) => said.push(d), onLevel: () => {},
  });
  await b.start();
  await b.setCamera(video);
  let down = false;
  const server = net.createServer((x) => (down ? x.destroy() : b.accept(x as any))).listen(pairing.port, '0.0.0.0');
  /** Come una Wi-Fi che esita: il collegamento resta, ma non arriva più niente. */
  let hold = false;
  const h = setInterval(() => hold || b.tick(), 500);
  try {
    sh(`am force-stop ${APP}`);
    sh(`monkey --pct-syskeys 0 -p ${APP} 1`);
    await tap('PROVA');
    await until(() => b.listeners.some((l) => l.connected), 40000, 'app collegata');
    await sleep(8000);
    shot('genitore');
    if (LISTEN) {
      // Solo la memoria: tre minuti guardando il video, il resto con lo schermo spento, come di notte.
      const same = sh(`pidof ${APP}`);
      memory('0 min, schermo acceso');
      for (let m = 1; m <= LISTEN; m++) {
        if (m === 4) sh('input keyevent KEYCODE_SLEEP');
        await sleep(60000);
        memory(`${m} min, schermo ${m > 3 ? 'spento' : 'acceso'}`);
      }
      expect(b.listeners.some((l) => l.connected)).toBe(true);
      expect(sh(`pidof ${APP}`)).toBe(same);
      sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard');
      await sleep(5000);
      memory('riaperta');
      shot('riaperta');
      return;
    }
    memory('genitore, inizio');
    // Fluidità misurata da Android, con l'onda in movimento.
    sh(`dumpsys gfxinfo ${APP} reset`);
    amp = 0.4;
    await sleep(8000);
    console.log(sh(`dumpsys gfxinfo ${APP} | head -40`).split('\n').filter((l) => /Total frames|Janky|percentile/.test(l)).join('\n'));
    shot('genitore-rumore');
    amp = 0.002;
    const w = sh(`find /data/data/${APP}/files/sessioni -name '*.mp4' -size +1k`);
    console.log('copiati:', w);
    expect(w).toContain('clip-1');
    expect(w).toContain('clip-2');
    await tapAt(986, 1325);
    await sleep(4000);
    shot('intero');
    sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
    await sleep(3000);
    console.log('girato, video dopo', await seen('girato'));
    shot('intero-girato');
    // Raddrizzando il telefono il video torna piccolo da solo.
    sh('settings put system user_rotation 0');
    await sleep(2500);
    // Avanti e indietro tra piccolo e schermo intero: nessuna volta deve restare nero.
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      await tapAt(986, 1325);
      await sleep(1200);
      waits.push(await seen('intero'));
      await back();
    }
    console.log('schermo intero, attese:', waits.join(' '));
    await tapAt(911, 194);
    await untilWindows(2);
    shot('regola');
    hold = true;
    await sleep(3400);
    hold = false;
    await sleep(4000);
    await untilWindows(2);
    shot('regola-dopo-esitazione');
    expect(windows(), 'un attimo di Wi-Fi incerta ha chiuso il pannello').toBe(2);
    await back();
    await untilWindows(1);
    await tapUntil(868, 1552, () => light, 'comando luce');
    await tapAt(540, 1552);
    await untilWindows(2);
    shot('ninna-nanna');
    await tapUntil(540, 2206, () => lull === 'brahms', 'comando ninna nanna');
    await back();
    await untilWindows(1);
    // Senza aspettare: intanto il telefono simulato deve ricevere la voce.
    spawn('adb', ['shell', 'input swipe 209 1552 209 1552 3000']);
    await sleep(2000);
    shot('parla');
    await sleep(2500);
    console.log('pezzi di voce:', said.length);
    expect(said.length).toBeGreaterThan(5);
    const after = said.length;
    await sleep(1500);
    // Lasciato il pulsante il microfono è spento: al massimo arriva l'ultimo pezzo.
    expect(said.length - after).toBeLessThan(4);
    shot('comandi');
    await tapAt(540, 1717);
    await sleep(1000);
    shot('stanotte');
    await tapAt(540, 2221);
    await sleep(5000);
    shot('revisione');
    // Al secondo rumore, quello con il filmato verticale.
    await tapAt(540, 700);
    await sleep(700);
    await tapAt(860, 2230);
    await sleep(3000);
    shot('revisione-verticale');
    await back();
    await back();
    await sleep(500);
    shot('tornato-indietro');
    upright = true;
    await sleep(3000);
    shot('diretta-verticale');
    await tapAt(540, 1000);
    await sleep(5000);
    shot('intero-verticale');
    await back();
    await sleep(500);
    // Schermo bloccato: il collegamento deve reggere.
    sh('input keyevent 26');
    await sleep(15000);
    expect(b.listeners.some((l) => l.connected)).toBe(true);
    // Un pianto a telefono bloccato arriva anche come notifica, quella che va all'orologio.
    amp = 0.4;
    await until(() => sh('dumpsys notification --noredact').includes('Dalla stanza sembra pianto'), 15000, 'notifica');
    amp = 0.002;
    await sleep(3000);
    sh('input keyevent 26; wm dismiss-keyguard');
    await sleep(2000);
    const alarm = () => sh('dumpsys audio | grep -i "USAGE_ALARM" | head -5');
    // Cade il collegamento: l'allarme suona dopo 10 secondi, poi si torna in ascolto da soli.
    down = true;
    (b as any).conns.forEach((c: any) => c.pc?.close());
    await sleep(6000);
    shot('perso');
    await sleep(8000);
    shot('allarme');
    console.log('allarme:', alarm());
    expect(alarm()).toContain('ALARM');
    down = false;
    await until(() => b.listeners.some((l) => l.connected), 60000, 'app ricollegata');
    await sleep(4000);
    shot('ricollegato');
    memory('genitore, dopo cinque minuti');
    // Si smette con il rumore ancora in corso: la copia deve finire lo stesso.
    amp = 0.4;
    await sleep(4000);
    // Un tocco breve non fa niente, nemmeno una domanda.
    await tapAt(830, 2227);
    await sleep(1500);
    expect(windows(), 'un tocco breve su «Smetti» ha aperto una finestra').toBe(1);
    sh('input swipe 830 2227 830 2227 2000');
    // Prima di cercare si aspetta: con la barra in movimento il telefono simulato si ferma.
    await sleep(14000);
    shot('smesso');
    await until(() => !!find('Tutto salvato qui'), 15000, 'fine della copia');
    shot('salvato');
    amp = 0.002;
    await tap('Fine');
    await tap('PROVA');
    await sleep(9000);
    expect(b.listeners.some((l) => l.connected)).toBe(true);
    // Android chiude l'app mentre si ascolta: suona l'allarme scelto in Ninnolo, non la sveglia del telefono.
    sh('input keyevent 3');
    await sleep(2000);
    sh(`kill -9 $(pidof ${APP})`);
    const notes = () => sh('dumpsys notification --noredact');
    await until(() => notes().includes('interrotto-carillon'), 30000, 'avviso di chiusura');
    await sleep(2000);
    shot('app-chiusa');
    console.log('chiusura:', notes().split('\n').filter((l) => /interrotto|allarme_/.test(l)).slice(0, 6).join('\n'), alarm());
    expect(notes()).toContain('raw/allarme_carillon');
    console.log('uscita:', sh(`dumpsys activity exit-info ${APP}`).split('\n').filter((l) => /reason=|importance=|state=/.test(l)).slice(0, 4).join('\n'));
    await until(() => alarm().includes('started'), 5000, 'suono di chiusura');
    await sleep(4000);
    sh(`monkey --pct-syskeys 0 -p ${APP} 1`);
    await tap('PROVA');
    await sleep(9000);
    expect(b.listeners.some((l) => l.connected)).toBe(true);
    // Con Ninnolo in secondo piano la schermata non si aggiorna: l'app deve reggere lo stesso, anche quando si torna.
    const pid = () => sh(`pidof ${APP} || true`).trim();
    const first = pid();
    sh('input keyevent 3');
    await sleep(2000);
    down = true;
    (b as any).conns.forEach((c: any) => c.pc?.close());
    await sleep(8000);
    down = false;
    await until(() => b.listeners.some((l) => l.connected), 60000, 'ricollegata in secondo piano');
    await sleep(3000);
    expect(pid(), 'chiusa in secondo piano, collegamento caduto').toBe(first);
    sh(`monkey --pct-syskeys 0 -p ${APP} 1`);
    await sleep(7000);
    shot('tornato-dopo-caduta');
    expect(pid(), 'chiusa tornando, collegamento caduto').toBe(first);
    // Fermato di proposito: niente allarme subito, il conto alla rovescia dà il tempo di tornare.
    sh('input keyevent 3');
    await sleep(2000);
    b.stop();
    await sleep(20000);
    shot('fermato-in-secondo-piano');
    expect(pid(), 'chiusa in secondo piano, monitor fermato').toBe(first);
    sh(`monkey --pct-syskeys 0 -p ${APP} 1`);
    await sleep(6000);
    shot('fermato');
    expect(pid(), 'chiusa tornando, monitor fermato').toBe(first);
    expect(notes()).not.toContain('channel=interrotto');
    // La libreria non chiude più l'app per un errore, ma qui non ce ne devono proprio essere.
    const failed = adb('logcat', '-d', '-s', 'WebRTCModule:E').toString();
    console.log('video cercato troppo presto:', adb('logcat', '-d', '-s', 'com.oney.WebRTCModule.WebRTCModule:W').toString().slice(0, 1500));
    console.log('errori WebRTC:', failed.slice(0, 3000));
    expect(failed).not.toContain('WebRTC call failed');
    await tapAt(540, 2048);
    await sleep(2000);
    shot('fine');
    expect(find('Rivedi i rumori') ?? find('Fine')).not.toBeNull();
  } finally {
    clearInterval(h);
    clearInterval(mic);
    clearInterval(camera);
    server.close();
    b.stop();
  }
  expect(crashes()).not.toContain(APP);
});
