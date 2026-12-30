/** Abbinamento con le 8 cifre, su vero TCP. */
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { CodeHost, askPairing, neighbours, newCode, parseCode } from '../src/core/code';
import { encodePairing, newKey } from '../src/core/protocol';

const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));

async function setup() {
  const clock = { t: 1000 };
  const pairing = encodePairing({ key: newKey(), port: 47650, addresses: ['192.168.1.20'] });
  const host = new CodeHost({ now: () => clock.t, pairing: () => pairing });
  const seen: string[] = [];
  const server = net.createServer((s) => {
    s.on('error', () => {});
    s.on('data', (d) => seen.push(String(d)));
    host.accept(s as any);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  cleanup.push(() => host.stop(), () => server.close());
  const { port } = server.address() as net.AddressInfo;
  const dial = () => {
    const s = net.connect({ host: '127.0.0.1', port });
    cleanup.push(() => s.destroy());
    return s;
  };
  return { host, pairing, dial, clock, seen };
}
const other = (digits: string) => String((Number(digits[0]) + 1) % 10) + digits.slice(1);

describe('codice', () => {
  it('sono sempre 8 cifre, ben distribuite', () => {
    const count = Array(10).fill(0);
    for (let i = 0; i < 2000; i++) {
      const c = newCode();
      expect(c).toMatch(/^\d{8}$/);
      for (const d of c) count[Number(d)]++;
    }
    for (const n of count) expect(Math.abs(n - 1600)).toBeLessThan(250);
  });
  it('accetta spazi e trattini, rifiuta il resto', () => {
    expect(parseCode('1234 5678')).toBe('12345678');
    expect(parseCode('1234-5678')).toBe('12345678');
    for (const s of ['', '1234567', '123456789', '1234567a']) expect(parseCode(s)).toBeNull();
  });
  it('cerca su tutta la rete, tranne se stesso', () => {
    const n = neighbours(['192.168.1.20', '172.20.10.1']);
    expect(n.length).toBe(253 * 2);
    expect(n).toContain('192.168.1.1');
    expect(n).not.toContain('192.168.1.20');
    expect(n.slice(0, 3).sort()).toEqual(['172.20.10.2', '192.168.1.19', '192.168.1.21']);
  });
});

describe('abbinamento con il codice', () => {
  it('le cifre giuste danno il contenuto del QR, che in rete non passa in chiaro', async () => {
    const { host, pairing, dial, seen } = await setup();
    expect(await askPairing(host.digits, dial() as any)).toBe(pairing);
    expect(await askPairing(host.digits, dial() as any)).toBe(pairing);
    expect(seen.join('')).not.toContain(host.digits);
  });

  it('le cifre sbagliate non danno nulla', async () => {
    const { host, dial } = await setup();
    expect(await askPairing(other(host.digits), dial() as any)).toBeNull();
  });

  it('dopo 5 errori cambia codice e si ferma per 30 secondi', async () => {
    const { host, pairing, dial, clock } = await setup();
    const first = host.digits;
    for (let i = 0; i < 5; i++) expect(await askPairing(other(first), dial() as any)).toBeNull();
    expect(host.digits).not.toBe(first);
    expect(await askPairing(host.digits, dial() as any)).toBeNull();
    clock.t += 30001;
    expect(await askPairing(first, dial() as any)).toBeNull();
    expect(await askPairing(host.digits, dial() as any)).toBe(pairing);
  });

  it('limita gli scambi ravvicinati', async () => {
    const { host, pairing, dial, clock } = await setup();
    for (let i = 0; i < 10; i++) expect(await askPairing(host.digits, dial() as any)).toBe(pairing);
    expect(await askPairing(host.digits, dial() as any)).toBeNull();
    clock.t += 10001;
    expect(await askPairing(host.digits, dial() as any)).toBe(pairing);
  });

  it('chiude chi manda altro o resta fermo', async () => {
    const { host, dial, clock } = await setup();
    const closed = (s: net.Socket) => new Promise<void>((r) => s.on('close', () => r()));
    for (const text of ['GET / HTTP/1.1\n', 'NINC1 corto\n', 'x'.repeat(3000)]) {
      const s = dial();
      s.on('error', () => {});
      s.write(text);
      await closed(s);
    }
    const idle = dial();
    await new Promise((r) => idle.on('connect', r));
    await new Promise((r) => setTimeout(r, 50));
    clock.t += 8001;
    host.tick();
    await closed(idle);
  });

  it('un finto telefono del bimbo che non sa le cifre non viene creduto', async () => {
    const real = await setup();
    const fake = await setup();
    fake.host.digits = other(real.host.digits);
    expect(await askPairing(real.host.digits, fake.dial() as any)).toBeNull();
  });
});
