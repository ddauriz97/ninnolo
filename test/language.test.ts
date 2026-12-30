import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANGUAGES, fill, pickLanguage } from '../src/core/language';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const flat = (o: object, at = ''): [string, unknown][] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${at}${k}.`) : [[at + k, v]]));
const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('lingua del telefono', () => {
  const pick = (...tags: string[]) => pickLanguage(tags.map((languageTag) => ({ languageTag })));

  it('usa la prima lingua che l’app conosce', () => {
    expect(pick('it-IT', 'en-US')).toBe('it');
    expect(pick('sw-KE', 'fr-FR', 'en-US')).toBe('fr');
    expect(pick('es-419')).toBe('es');
  });
  it('senza una lingua nota usa l’inglese', () => {
    expect(pick('sw-KE')).toBe('en');
    expect(pick()).toBe('en');
    expect(pick('')).toBe('en');
  });
  it('distingue cinese e portoghese', () => {
    expect(pick('zh-Hans-CN')).toBe('zh-Hans');
    expect(pick('zh-Hant-HK')).toBe('zh-Hant');
    expect(pick('zh-TW')).toBe('zh-Hant');
    expect(pick('zh-CN')).toBe('zh-Hans');
    expect(pick('pt-BR')).toBe('pt-BR');
    expect(pick('pt')).toBe('pt-BR');
    expect(pick('pt-PT')).toBe('pt-PT');
    expect(pick('pt-AO')).toBe('pt-PT');
    expect(pick('pt-US')).toBe('pt-BR');
    expect(pick('zh_Hant_TW')).toBe('zh-Hant');
  });
  it('riconosce i nomi vecchi', () => {
    for (const [old, now] of [['iw', 'he'], ['in', 'id'], ['no', 'nb'], ['nn', 'nb']] as const)
      expect(pick(old)).toBe(now);
  });
});

it('i segnaposto mancanti restano visibili', () => {
  expect(fill('alle {time}, {n}', { time: '15:46' })).toBe('alle 15:46, {n}');
});

describe('traduzioni', () => {
  it('app.json, cartelle e codice elencano le stesse lingue', () => {
    const { expo } = read('app.json');
    const plugin = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-localization');
    const files = (dir: string) => readdirSync(new URL(`../locales/${dir}`, import.meta.url)).sort();
    const want = [...LANGUAGES].sort();
    expect(Object.keys(expo.locales).sort()).toEqual(want);
    expect([...plugin[1].supportedLocales].sort()).toEqual(want);
    expect(files('app')).toEqual(want.map((l) => `${l}.json`).sort());
    expect(files('system')).toEqual(want.map((l) => `${l}.json`).sort());
  });
  it.each(LANGUAGES.flatMap((l) => [[l, 'app'], [l, 'system']] as const))('%s/%s è completa', (l, dir) => {
    const source = new Map(flat(read(`locales/${dir}/it.json`)));
    const got = new Map(flat(read(`locales/${dir}/${l}.json`)));
    expect([...got.keys()].sort()).toEqual([...source.keys()].sort());
    for (const [key, value] of got) {
      expect(String(value).trim(), key).not.toBe('');
      expect(holes(String(value)), key).toEqual(holes(String(source.get(key))));
    }
  });
});
