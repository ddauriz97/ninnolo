import { expect, it } from 'vitest';
import { Door } from '../src/core/door';

function scene() {
  const s = { network: 'a', fail: false, opened: [] as number[], closed: 0, open: 0 };
  const listen = async (port: number) => {
    if (s.fail) throw new Error('occupata');
    s.opened.push(port);
    s.open++;
    return { port, close: () => { s.closed++; s.open--; } };
  };
  return { s, make: () => Door.open(() => listen(47650), listen, () => s.network) };
}

it('riapre la stessa porta quando la rete cambia, e solo allora', async () => {
  const { s, make } = scene();
  const d = await make();
  await d.follow();
  expect(s.opened).toEqual([47650]);
  s.network = '';
  await d.follow();
  s.network = 'b';
  await d.follow();
  await d.follow();
  expect(s.opened).toEqual([47650, 47650, 47650]);
  expect(s.open).toBe(1);
});

it('se la riapertura non riesce ci riprova', async () => {
  const { s, make } = scene();
  const d = await make();
  s.network = 'b';
  s.fail = true;
  await d.follow();
  s.fail = false;
  await d.follow();
  expect(s.opened).toEqual([47650, 47650]);
  expect(d.port).toBe(47650);
});

it('chiusa mentre si riapre, non resta aperta', async () => {
  const { s, make } = scene();
  const d = await make();
  s.network = 'b';
  const again = d.follow();
  d.close();
  await again;
  await d.follow();
  expect(s.opened.length).toBe(2);
  expect(s.closed).toBeGreaterThanOrEqual(2);
});
