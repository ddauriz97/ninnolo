import { expect, it } from 'vitest';
import { LogMirror, Segment, SessionLog, awaitsClip, endAt, loudness, overview, segmentAt, slotLevel, summary } from '../src/core/log';
import { answerGet } from '../src/core/transfer';

const run = (log: SessionLog, from: number, secs: number, level: number) => {
  let noisy = false;
  for (let t = from; t < from + secs * 1000; t += 500) noisy = log.push(level, t);
  return noisy;
};

it('un pianto con pause brevi è un solo rumore, uno lontano è un altro', () => {
  const l = new SessionLog('a', 0);
  run(l, 0, 10, 0.001);
  run(l, 10000, 4, 0.3);
  run(l, 14000, 4, 0.001);
  run(l, 18000, 4, 0.5);
  expect(run(l, 22000, 10, 0.001)).toBe(false);
  run(l, 32000, 3, 0.3);
  expect(l.events.length).toBe(2);
  expect(l.events[0]!.start).toBeLessThanOrEqual(10000);
  expect(l.events[0]!.end).toBeGreaterThanOrEqual(21000);
  expect(l.events[0]!.peak).toBe(-6);
  expect(l.levels.length).toBe(34);
  expect(slotLevel(l.levels, 5)).toBe(0);
  expect(slotLevel(l.levels, 12)).toBeGreaterThan(0.7);
});

it('un buco nel tempo non sposta la cronologia', () => {
  const l = new SessionLog('a', 0);
  run(l, 0, 5, 0.3);
  l.push(0.3, 65000);
  l.push(0.3, 66000);
  expect(l.levels.length).toBe(66);
  expect(slotLevel(l.levels, 30)).toBe(0);
});

it('la copia si aggiorna a pezzi e riparte se cambia sessione', () => {
  const l = new SessionLog('a', 0);
  run(l, 0, 50, 0.2);
  const m = new LogMirror();
  const pull = (x: SessionLog, now: number) => {
    const q = JSON.parse(m.request());
    return m.apply(JSON.parse(x.reply(q.id, q.from, q.rev, now)), now + 7_000_000);
  };
  pull(l, 50000);
  run(l, 50000, 5, 0.001);
  expect(JSON.parse(l.reply('a', m.data!.levels.length, l.rev, 0)).ev).toBeUndefined();
  pull(l, 55000);
  expect(m.data!.levels).toBe(l.levels);
  expect(m.data!.startedAt).toBe(7_000_000);
  const other = new SessionLog('b', 0);
  run(other, 0, 3, 0.2);
  pull(other, 3000);
  expect(m.data!.id).toBe('b');
  expect(m.data!.levels).toBe(other.levels);
});

it('scarta nomi di file pericolosi e id sconosciuti', () => {
  const m = new LogMirror();
  const seg = { kind: 'clip', start: 0, end: 1, bytes: 1, video: true };
  m.apply({ id: 'x', lv: '', el: 0, from: 0, rev: 1, ev: [], sg: [{ ...seg, id: '../../etc' }, { ...seg, id: 'ok-1' }] }, 0);
  expect(m.data!.segments.map((s) => s.id)).toEqual(['ok-1']);
  expect(m.apply({ id: '../x', lv: '', el: 0, from: 0 }, 0)).toBe(false);
  const read = () => 'AAAA';
  expect(answerGet({ s: '../db', o: 0 }, m.data!.segments, read)).toBeNull();
  expect(answerGet({ s: 'ok-1', o: -5 }, m.data!.segments, read)).toBeNull();
});

it('sceglie prima il filmato già scaricato', () => {
  const full: Segment = { id: 'f', kind: 'full', start: 0, end: 300000, bytes: 1, video: true };
  const clip: Segment = { id: 'c', kind: 'clip', start: 50000, end: 80000, bytes: 1, video: true };
  expect(segmentAt([full, clip], 60000, (s) => s.id === 'f')!.id).toBe('f');
  expect(segmentAt([full, clip], 60000, () => false)!.id).toBe('c');
  expect(segmentAt([full, clip], 10000, () => false)!.id).toBe('f');
  expect(segmentAt([clip], 10000, () => false)).toBeNull();
});

it('riassume la notte: silenzio, pausa più lunga e barre', () => {
  const l = new SessionLog('a', 0);
  run(l, 0, 100, 0.001);
  run(l, 100000, 10, 0.4);
  run(l, 110000, 200, 0.001);
  run(l, 310000, 10, 0.4);
  run(l, 320000, 80, 0.001);
  const d = l.toData();
  expect(d.events.length).toBe(2);
  const s = summary(d);
  // L'ultimo secondo è ancora aperto.
  expect(s.total).toBe(399);
  expect(s.quiet).toBeGreaterThan(370);
  expect(s.quiet).toBeLessThan(385);
  expect(s.pause).toBeGreaterThan(190);
  expect(s.pause).toBeLessThanOrEqual(200);
  const bars = overview(d, 40);
  expect(bars.length).toBe(40);
  expect(bars.map((b, i) => (b.noisy ? i : -1)).filter((i) => i >= 0)).toEqual([10, 11, 31, 32]);
  expect(bars[10]!.level).toBeGreaterThan(bars[5]!.level);
  // Appena cominciato non divide per zero.
  expect(summary(new SessionLog('b', 0).toData())).toEqual({ total: 0, quiet: 0, pause: 0 });
  expect(overview(new SessionLog('b', 0).toData(), 5).every((b) => b.level === 0 && !b.noisy)).toBe(true);
});

it('aspetta il filmato di un rumore solo per poco', () => {
  const l = new SessionLog('a', 0);
  run(l, 0, 20, 0.001);
  run(l, 20000, 5, 0.4);
  run(l, 25000, 10, 0.001);
  const e = l.events[0]!;
  expect(awaitsClip(l.toData(), e)).toBe(true);
  l.addSegment({ id: 'c', kind: 'clip', start: 10000, end: 34000, bytes: 1, video: true });
  expect(awaitsClip(l.toData(), e)).toBe(false);
  l.removeSegments(new Set(['c']));
  run(l, 35000, 30, 0.001);
  expect(awaitsClip(l.toData(), e)).toBe(false);
  expect(['soft', 'medium', 'loud']).toContain(loudness(e.peak));
  expect(loudness(0)).toBe('loud');
  expect(loudness(-90)).toBe('soft');
});

it('smesso di ascoltare, i rumori e i filmati che nascono dopo non si aspettano', () => {
  const l = new SessionLog('a', 1000);
  run(l, 1000, 30, 0.001);
  run(l, 31000, 60, 0.3);
  l.addSegment({ id: 'prima', kind: 'clip', start: 20000, end: 51000, bytes: 1, video: true });
  l.addSegment({ id: 'dopo', kind: 'clip', start: 49500, end: 85000, bytes: 1, video: true });
  l.events.push({ id: 9, start: 70000, end: 75000, peak: -5 });
  const d = endAt(l.toData(), 51000);
  expect(d.segments.map((s) => s.id)).toEqual(['prima']);
  expect(d.events.length).toBe(1);
  expect(d.events[0]!.end).toBe(50000);
  expect(d.levels.length).toBe(50);
  expect(d.events.some((e) => awaitsClip(d, e))).toBe(false);
  // Il diario vero non cambia.
  expect(l.segments.length).toBe(2);
});

it('ricominciato, il diario dimentica quello che c’era prima', () => {
  const log = new SessionLog('s', 0);
  for (let t = 0; t < 20000; t += 500) log.push(0.5, t);
  expect(log.events).toHaveLength(1);
  log.restart(20000);
  expect(log.toData()).toEqual({ id: 's', startedAt: 20000, levels: '', events: [], segments: [] });
  for (let t = 20000; t < 25000; t += 500) log.push(0.001, t);
  expect(log.events).toEqual([]);
  expect(log.levels.length).toBe(4);
});
