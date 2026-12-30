/** I testi dell'app nella lingua del telefono. Le traduzioni sono in locales/app. */
import { getCalendars, getLocales } from 'expo-localization';
import { Language, PhoneLocale, fill, pickLanguage } from './core/language';
import ar from '../locales/app/ar.json';
import bn from '../locales/app/bn.json';
import ca from '../locales/app/ca.json';
import cs from '../locales/app/cs.json';
import da from '../locales/app/da.json';
import de from '../locales/app/de.json';
import el from '../locales/app/el.json';
import en from '../locales/app/en.json';
import es from '../locales/app/es.json';
import fa from '../locales/app/fa.json';
import fi from '../locales/app/fi.json';
import fr from '../locales/app/fr.json';
import he from '../locales/app/he.json';
import hi from '../locales/app/hi.json';
import hr from '../locales/app/hr.json';
import hu from '../locales/app/hu.json';
import id from '../locales/app/id.json';
import it from '../locales/app/it.json';
import ja from '../locales/app/ja.json';
import ko from '../locales/app/ko.json';
import ms from '../locales/app/ms.json';
import nb from '../locales/app/nb.json';
import nl from '../locales/app/nl.json';
import pl from '../locales/app/pl.json';
import ptBR from '../locales/app/pt-BR.json';
import ptPT from '../locales/app/pt-PT.json';
import ro from '../locales/app/ro.json';
import ru from '../locales/app/ru.json';
import sk from '../locales/app/sk.json';
import sv from '../locales/app/sv.json';
import th from '../locales/app/th.json';
import tr from '../locales/app/tr.json';
import uk from '../locales/app/uk.json';
import ur from '../locales/app/ur.json';
import vi from '../locales/app/vi.json';
import zhHans from '../locales/app/zh-Hans.json';
import zhHant from '../locales/app/zh-Hant.json';

export type Texts = typeof it;
export type TextKey = keyof Texts;

const TEXTS: Record<Language, Texts> = {
  ar, bn, ca, cs, da, de, el, en, es, fa, fi, fr, he, hi, hr, hu, id, it, ja, ko, ms, nb, nl, pl,
  'pt-BR': ptBR, 'pt-PT': ptPT, ro, ru, sk, sv, th, tr, uk, ur, vi, 'zh-Hans': zhHans, 'zh-Hant': zhHant,
};

let current = pickLanguage(getLocales());

/** Da chiamare quando il telefono cambia lingua, prima di ridisegnare. */
export const followPhone = (locales: PhoneLocale[]) => {
  current = pickLanguage(locales);
};

export const language = () => current;

export const t = (key: TextKey, values?: Record<string, string | number>) => fill(TEXTS[current][key], values);

/** L'ora come la mostra il telefono: 15:46 oppure 3:46 PM. */
export function clock(at: number, seconds = false): string {
  const d = new Date(at);
  if (getCalendars()[0]?.uses24hourClock ?? true)
    return [d.getHours(), d.getMinutes(), ...(seconds ? [d.getSeconds()] : [])]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  return d.toLocaleTimeString(current, {
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    hour12: true,
  });
}

/** Per esempio «mer 30 dic». */
export const day = (at: number) =>
  new Date(at).toLocaleDateString(current, { weekday: 'short', day: 'numeric', month: 'short' });

/** Tiene le cifre da sinistra a destra anche in arabo o ebraico, dove i due gruppi si scambierebbero. */
export const digitsLtr = (digits: string) => `\u2066${digits}\u2069`;
