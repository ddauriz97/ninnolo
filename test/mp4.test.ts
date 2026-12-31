import { expect, it } from 'vitest';
import { videoAspect } from '../src/core/mp4';

const box = (name: string, ...inside: Uint8Array[]) => {
  const body = Buffer.concat(inside);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(name, 4, 'latin1');
  return Buffer.concat([head, body]);
};
const tkhd = (w: number, h: number, turned = false) => {
  const b = Buffer.alloc(84);
  if (!turned) b.writeUInt32BE(0x10000, 40);
  b.writeUInt32BE(w * 65536, 76);
  b.writeUInt32BE(h * 65536, 80);
  return box('trak', box('tkhd', b), box('mdia', Buffer.alloc(30)));
};
const film = (...tracks: Buffer[]) =>
  Buffer.concat([box('ftyp', Buffer.alloc(16)), box('mdat', Buffer.alloc(5000)), box('moov', box('mvhd', Buffer.alloc(100)), ...tracks)]);
const aspect = (b: Buffer) => videoAspect((o, n) => b.subarray(o, o + n), b.length);

it('la forma del filmato si legge dal file, dritto o girato', () => {
  expect(aspect(film(tkhd(0, 0), tkhd(540, 960)))).toBeCloseTo(0.5625);
  expect(aspect(film(tkhd(960, 540), tkhd(0, 0)))).toBeCloseTo(16 / 9);
  expect(aspect(film(tkhd(960, 540, true)))).toBeCloseTo(0.5625);
});

it('senza video, o con un file rovinato, si arrende', () => {
  expect(aspect(film(tkhd(0, 0)))).toBeNull();
  expect(aspect(film(tkhd(540, 960)).subarray(0, 300))).toBeNull();
  expect(aspect(Buffer.alloc(64))).toBeNull();
  expect(aspect(Buffer.alloc(0))).toBeNull();
});
