/** Quale traduzione usare. Senza dipendenze dal telefono, così si può provare. */

export const LANGUAGES = [
  'ar', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'fa', 'fi', 'fr', 'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja',
  'ko', 'ms', 'nb', 'nl', 'pl', 'pt-BR', 'pt-PT', 'ro', 'ru', 'sk', 'sv', 'th', 'tr', 'uk', 'ur', 'vi', 'zh-Hans',
  'zh-Hant',
] as const;
export type Language = (typeof LANGUAGES)[number];

/** Per esempio pt-BR o zh-Hant-HK. La zona impostata sul telefono non conta: può essere un'altra. */
export interface PhoneLocale {
  languageTag: string;
}

/** Nomi vecchi o vicini che i telefoni usano ancora per una lingua che abbiamo. */
const ALIAS: Record<string, Language> = { no: 'nb', nn: 'nb', iw: 'he', in: 'id' };

/** Dove si parla il portoghese europeo; altrove quello brasiliano, come fa iOS. */
const EUROPEAN_PORTUGUESE = ['PT', 'AO', 'MZ', 'CV', 'GW', 'ST', 'TL', 'MO', 'LU', 'CH'];

function match({ languageTag }: PhoneLocale): Language | null {
  const [first = '', ...rest] = languageTag.replace(/_/g, '-').split('-');
  const code = first.toLowerCase();
  const script = rest.find((p) => p.length === 4)?.toLowerCase();
  const region = rest.find((p) => p.length === 2)?.toUpperCase() ?? '';
  if (code === 'zh') {
    const traditional = script ? script === 'hant' : ['TW', 'HK', 'MO'].includes(region);
    return traditional ? 'zh-Hant' : 'zh-Hans';
  }
  if (code === 'pt') return EUROPEAN_PORTUGUESE.includes(region) ? 'pt-PT' : 'pt-BR';
  return ALIAS[code] ?? LANGUAGES.find((l) => l === code) ?? null;
}

/** La prima lingua del telefono che l'app conosce; se non ce n'è nessuna, l'inglese. */
export function pickLanguage(locales: PhoneLocale[]): Language {
  for (const l of locales) {
    const found = match(l);
    if (found) return found;
  }
  return 'en';
}

const NOT_LATIN = ['ar', 'bn', 'el', 'fa', 'he', 'hi', 'ja', 'ko', 'ru', 'th', 'uk', 'ur', 'zh-Hans', 'zh-Hant'];
/** Scritture con segni sopra e sotto le lettere: servono righe più alte, o si tagliano. */
const TALL: Partial<Record<Language, number>> = { ar: 1.2, bn: 1.2, fa: 1.2, hi: 1.2, th: 1.2, ur: 1.6 };

export const lettering = (l: Language) => ({ latin: !NOT_LATIN.includes(l), tall: TALL[l] ?? 1 });

/** Mette i valori al posto di {nome}. */
export const fill = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (hole, name: string) => String(values[name] ?? hole));
