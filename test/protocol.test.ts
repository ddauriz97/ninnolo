import { describe, expect, it } from 'vitest';
import { decodePairing, encodePairing, fromB64, isPrivateIPv4, newKey, toB64 } from '../src/core/protocol';
import { NoiseDetector } from '../src/core/noise';
import { parseHeartbeat } from '../src/core/rtc';

describe('QR', () => {
  it('andata e ritorno', () => {
    const p = { key: newKey(), port: 47650, addresses: ['192.168.1.20', '172.20.10.1'] };
    expect(decodePairing(encodePairing(p))).toEqual(p);
  });
  it('rifiuta QR estranei, rotti o con indirizzi pubblici', () => {
    const k = toB64(newKey());
    for (const s of [
      '', 'https://example.com', 'NIN1/a/b/c', `NIN1/${k}/0/10.0.0.1`,
      `NIN1/${k}/47650/8.8.8.8`, `NIN1/${k}/47650/evil.example`, `NIN1/${k.slice(4)}/47650/10.0.0.1`,
    ]) expect(decodePairing(s), s).toBeNull();
  });
  it('base64 per ogni lunghezza', () => {
    for (let n = 0; n < 70; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
      expect(fromB64(toB64(b))).toEqual(b);
    }
  });
  it('indirizzi privati', () => {
    expect(['10.1.2.3', '192.168.43.1', '172.20.10.1'].every(isPrivateIPv4)).toBe(true);
    expect(['172.32.0.1', '192.169.1.1', '1.1.1.1', '10.0.0.300', 'x'].some(isPrivateIPv4)).toBe(false);
  });
});

describe('rumore', () => {
  it('ignora un colpo singolo, avvisa se dura, poi fa pausa', () => {
    const n = new NoiseDetector('media');
    let t = 0;
    const push = (l: number) => n.push(l, (t += 500));
    expect([0.5, 0, 0, 0, 0, 0].map(push).some(Boolean)).toBe(false);
    expect([0.3, 0.3, 0.3].map(push)).toEqual([false, false, true]);
    expect([0.3, 0.3, 0.3, 0.3, 0.3].map(push).some(Boolean)).toBe(false);
    t += 15000;
    expect([0.3, 0.3, 0.3].map(push).some(Boolean)).toBe(true);
  });
});

it('battito malformato non vale come battito', () => {
  expect(parseHeartbeat('{}')).toBeNull();
  expect(parseHeartbeat('x')).toBeNull();
  expect(parseHeartbeat('{"t":"hb"}')).toMatchObject({ mic: 'dead' });
});
