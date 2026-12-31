import { expect, it } from 'vitest';
import { SessionLog } from '../src/core/log';
import { EchoGuard, MAX_VOICE, MotionDetector, VoiceReceiver, VoiceSender } from '../src/core/room';
import { parseCommand, parseHeartbeat } from '../src/core/rtc';
import { CHUNK } from '../src/core/transfer';

it('la ninna nanna non conta come rumore, il pianto sopra sì', () => {
  const g = new EchoGuard();
  // Il telefono suona a 0,3 e il microfono ne sente un decimo, con qualche oscillazione.
  for (let i = 0; i < 40; i++) expect(g.clean(0.03 * (0.9 + 0.2 * Math.random()), 0.3)).toBeLessThan(0.01);
  expect(g.tooLoud).toBe(false);
  expect(g.clean(0.2, 0.3)).toBe(0.2);
  expect(g.clean(0.07, 0.3)).toBe(0.07);
  // Finita la musica i livelli tornano quelli veri.
  expect(g.clean(0.03, 0)).toBe(0.03);
});

it('un pianto già in corso quando parte la musica non viene imparato come musica', () => {
  const g = new EchoGuard();
  expect(g.clean(0.5, 0.3)).toBe(0.5);
  let heard = 0;
  for (let i = 0; i < 60; i++) heard += g.clean(i % 3 ? 0.3 : 0.03, 0.3) > 0.1 ? 1 : 0;
  expect(heard).toBe(40);
});

it('se suona troppo forte lo dice, e un rumore forte passa comunque', () => {
  const g = new EchoGuard();
  for (let i = 0; i < 10; i++) g.clean(0.15, 0.3);
  expect(g.tooLoud).toBe(true);
  expect(g.clean(0.13, 0.3)).toBe(0.13);
  g.reset();
  expect(g.tooLoud).toBe(false);
});

it('movimento: ignora uno sfarfallio, avvisa una volta e poi aspetta', () => {
  const m = new MotionDetector();
  expect([0, 0.05, 0, 0, 0, 0, 0, 0, 0, 0.05].some((v, i) => m.push(v, i * 500))).toBe(false);
  expect(m.push(-1, 6000)).toBe(false);
  let n = 0;
  for (let i = 0; i < 40; i++) if (m.push(0.04, 7000 + i * 500)) n++;
  expect(n).toBe(1);
  expect(m.push(0.04, 90000)).toBe(true);
});

it('voce registrata: arriva identica anche se qualche pezzo si perde', () => {
  const data = Buffer.from(Uint8Array.from({ length: 200_001 }, (_, i) => (i * 7) & 255));
  let got = Buffer.alloc(0);
  let done = '';
  let now = 0;
  let sent = 0;
  const wire: string[] = [];
  const rx = new VoiceReceiver({
    write: (o, d) => (got = Buffer.concat([got.subarray(0, o), Buffer.from(d, 'base64')])),
    done: (id) => (done = id),
  });
  const tx = new VoiceSender({
    now: () => now,
    send: (t) => (++sent % 5 === 0 || wire.push(t), true),
    read: (o, n) => data.subarray(o, o + n).toString('base64'),
  });
  tx.start('v1', data.length);
  for (let i = 0; i < 400 && tx.busy; i++) {
    now += 1000;
    tx.tick();
    for (const m of wire.splice(0)) tx.handle(JSON.parse(rx.handle(JSON.parse(m))!));
  }
  expect(done).toBe('v1');
  expect(got.equals(data)).toBe(true);
  expect(tx.busy).toBe(false);
  const put = { t: 'put', id: 'v2', o: 0, n: CHUNK, d: 'AAAA' };
  expect(rx.handle({ ...put, id: '../x' })).toBeNull();
  expect(rx.handle({ ...put, n: MAX_VOICE + 1 })).toBeNull();
  expect(rx.handle({ ...put, d: 'A'.repeat(CHUNK * 3) })).toBeNull();
});

it('comandi per la stanza: solo quelli validi', () => {
  expect(parseCommand({ t: 'lull', v: 'brahms', min: 20 })).toEqual({ t: 'lull', v: 'brahms', min: 20 });
  expect(parseCommand({ t: 'lull', v: '../x', min: 20 })).toBeNull();
  expect(parseCommand({ t: 'lull', v: null, min: 20 })).toBeNull();
  expect(parseCommand({ t: 'lull', v: 'noise', min: 9999 })).toBeNull();
  expect(parseCommand({ t: 'auto', v: null, min: 20 })).toEqual({ t: 'auto', v: null, min: 20 });
  expect(parseCommand({ t: 'light', on: 1 })).toBeNull();
  expect(parseCommand({ t: 'light', on: true })).toEqual({ t: 'light', on: true });
});

it('un battito di una versione vecchia vale ancora', () => {
  const h = parseHeartbeat(JSON.stringify({ t: 'hb', level: 0.1, mic: 'ok', battery: 1, charging: true }));
  expect(h).toMatchObject({ tools: false, lull: null, light: null, cry: -1, move: -1, voice: '' });
});

it('il diario ricorda quali rumori sembravano pianto', () => {
  const l = new SessionLog('a', 0);
  let t = 0;
  const run = (secs: number, level: number, cry: boolean | null) => {
    for (const end = t + secs * 1000; t < end; t += 500) l.push(level, t, cry);
  };
  run(5, 0.001, false);
  run(5, 0.3, false);
  run(1, 0.3, true);
  run(3, 0.3, false);
  run(10, 0.001, false);
  run(5, 0.3, false);
  run(10, 0.001, false);
  run(5, 0.3, null);
  expect(l.events.map((e) => e.cry)).toEqual([true, false, undefined]);
});
