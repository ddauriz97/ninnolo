import { LogData, Loudness } from '../core/log';
import { TextKey, clock, day, language, t } from '../i18n';

/** Per esempio «45 s», «2 min 10 s», «7 h 40 min». */
export function length(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return t('shortSeconds', { seconds: s });
  if (s < 600 && s % 60) return t('minutesSeconds', { minutes: Math.floor(s / 60), seconds: s % 60 });
  const m = Math.round(s / 60);
  if (m >= 60 && m % 60 === 0) return t('hoursOnly', { hours: m / 60 });
  return m < 60 ? t('minutes', { minutes: m }) : t('hours', { hours: Math.floor(m / 60), minutes: m % 60 });
}

/** Il conto alla rovescia: 1:59. */
export function countdown(until: number): string {
  const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function size(bytes: number): string {
  const n = bytes > 1e9 ? bytes / 1e9 : Math.max(1, Math.round(bytes / 1e6));
  return `${n.toLocaleString(language(), { maximumFractionDigits: 1 })} ${bytes > 1e9 ? 'GB' : 'MB'}`;
}

export const noises = (count: number) =>
  count === 0 ? t('noNoises') : count === 1 ? t('oneNoise') : t('manyNoises', { count });

export const capital = (text: string) => text.charAt(0).toLocaleUpperCase(language()) + text.slice(1);

export const LOUDNESS: Record<Loudness, TextKey> = { soft: 'softNoise', medium: 'mediumNoise', loud: 'loudNoise' };

export const sessionTitle = (log: LogData) => `${day(log.startedAt)}, ${clock(log.startedAt)}`;

/** La sessione in corso: «Stanotte» solo se è cominciata di sera o di notte. */
export function liveTitle(log: LogData): string {
  const hour = new Date(log.startedAt).getHours();
  return t(hour >= 18 || hour < 6 ? 'tonight' : 'today');
}
