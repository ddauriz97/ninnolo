import { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { LogData, NoiseEvent, Segment, awaitsClip, loudness, summary } from '../core/log';
import { clock, t } from '../i18n';
import { isLocal } from '../recordings';
import { Strip } from './Strip';
import { LOUDNESS, length, liveTitle, sessionTitle, size } from './format';
import { Icon } from './icons';
import { Back, Bar, Button, Link, Page, Progress, Status, T, useTheme } from './kit';
import { useBack } from './useBack';

/** Quanto prima del rumore comincia la riproduzione. */
export const RUN_UP = 5000;

const covers = (s: Segment, e: NoiseEvent) => e.start >= s.start - 500 && e.start < s.end;
const wholeOf = (log: LogData) => log.segments.filter((s) => s.kind === 'full');

/** Una sessione, in corso o salvata: quanto è stata tranquilla e ogni rumore con il suo filmato. */
export function Night(p: {
  log: LogData;
  live?: boolean;
  /** I filmati stanno nascendo su questo telefono: quelli che mancano non esistono. */
  own?: boolean;
  backLabel: string;
  onExit: () => void;
  onDelete?: () => void;
  onPlay: (at: number) => void;
}) {
  const t0 = useTheme();
  const { log } = p;
  const sum = summary(log);
  const end = log.startedAt + log.levels.length * 1000;
  const whole = wholeOf(log);
  const cries = log.events.filter((e) => e.cry).length;
  /** Il telefono nella stanza sa riconoscere il pianto. */
  const knows = log.events.some((e) => e.cry !== undefined);
  useBack(p.onExit);
  const film = (e: NoiseEvent) => {
    const all = log.segments.filter((s) => covers(s, e));
    if (all.some((s) => isLocal(log.id, s))) return 'filmHere';
    if (p.own) return 'filmNone';
    if (all.some((s) => s.kind === 'clip')) return p.live ? 'filmComing' : 'filmOnBaby';
    if (all.length) return 'filmOnBaby';
    return p.live && awaitsClip(log, e) ? 'filmComing' : 'filmNone';
  };
  const first = log.events[0];
  return (
    <Page
      top={
        <Bar>
          <Back label={p.backLabel} onPress={p.onExit} />
          {p.onDelete && <Link label={t('delete')} onPress={p.onDelete} />}
        </Bar>
      }
      left={
        <>
          <View style={{ gap: 2 }}>
            <T v="title">{p.live ? liveTitle(log) : sessionTitle(log)}</T>
            <T v="soft">{t('fromFor', { time: clock(log.startedAt), length: length(sum.total) })}</T>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 26, rowGap: 12 }}>
            <Figure value={length(sum.quiet)} label={t('withoutNoise')} />
            {knows && <Figure value={String(cries)} label={t('criesLabel')} />}
            <Figure value={String(log.events.length - (knows ? cries : 0))} label={t(knows ? 'otherNoises' : 'noisesLabel')} />
            <Figure value={length(sum.pause)} label={t('longestPause')} />
          </View>
          <View>
            <Strip log={log} height={80} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 }}>
              <T v="soft">{clock(log.startedAt)}</T>
              <T v="soft">{p.live ? t('now') : clock(end)}</T>
            </View>
          </View>
        </>
      }
      right={
        <>
          <View>
            {log.events.length === 0 && <T>{t(p.live ? 'noNoisesYet' : 'noNoisesAtAll')}</T>}
            {log.events.map((e) => {
              const where = film(e);
              const at = clock(log.startedAt + e.start);
              const inside = (
                <>
                  <T v="place" style={{ minWidth: 72, fontVariant: ['tabular-nums'] }}>
                    {at}
                  </T>
                  <View style={{ flex: 1 }}>
                    <T v="heading">{t(e.cry ? 'cryName' : LOUDNESS[loudness(e.peak)])}</T>
                    <T v="soft">{t('noiseDetail', { length: length((e.end - e.start) / 1000), film: t(where) })}</T>
                  </View>
                </>
              );
              const style = {
                flexDirection: 'row' as const,
                alignItems: 'center' as const,
                gap: 12,
                minHeight: 70,
                paddingVertical: 8,
                borderBottomWidth: 1,
                borderColor: t0.fill,
              };
              const opens = where === 'filmHere' || (p.live && where !== 'filmNone');
              return opens ? (
                <Pressable
                  key={e.id}
                  accessibilityRole="button"
                  accessibilityLabel={t('noiseMark', { time: at })}
                  onPress={() => p.onPlay(Math.max(0, e.start - RUN_UP))}
                  style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}
                >
                  {inside}
                  <Icon name="play" color={t0.text} />
                </Pressable>
              ) : (
                <View key={e.id} style={style}>
                  {inside}
                </View>
              );
            })}
          </View>
          {whole.length > 0 && <Whole log={log} live={p.live} onPlay={p.onPlay} />}
          <T v="soft">{t(knows ? 'notSleepCry' : 'notSleep')}</T>
        </>
      }
      footer={
        first && log.segments.length > 0 && (p.live || log.segments.some((s) => isLocal(log.id, s))) ? (
          <Button accent icon="play" label={t('playNoises')} onPress={() => p.onPlay(Math.max(0, first.start - RUN_UP))} />
        ) : undefined
      }
    />
  );
}

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <View accessible>
      <T v="place">{value}</T>
      <T v="soft">{label}</T>
    </View>
  );
}

/** La registrazione completa: pesa molto, quindi si copia solo se lo si chiede. */
export function Whole(p: {
  log: LogData;
  live?: boolean;
  copying?: number | null;
  onCopy?: () => void;
  onPlay?: (at: number) => void;
  note?: ReactNode;
}) {
  const parts = wholeOf(p.log);
  if (!parts.length) return null;
  const here = parts.every((s) => isLocal(p.log.id, s));
  const busy = p.copying !== null && p.copying !== undefined;
  const detail = here
    ? t('wholeHere')
    : busy
      ? t('wholeCopying', { percent: Math.round(p.copying! * 100) })
      : `${t('wholeOnBaby')}${p.live ? ` ${t('wholeLater')}` : ''}`;
  return (
    <Status title={t('whole')} detail={`${size(parts.reduce((n, s) => n + s.bytes, 0))}. ${detail}`}>
      {busy && <Progress value={p.copying!} />}
      {p.note}
      {here && p.onPlay ? (
        <View style={{ marginTop: 12 }}>
          <Button plain icon="play" label={t('play')} onPress={() => p.onPlay!(parts[0]!.start)} />
        </View>
      ) : (
        !here &&
        !busy &&
        p.onCopy && (
          <View style={{ marginTop: 12 }}>
            <Button label={t('copyWhole')} onPress={p.onCopy} />
          </View>
        )
      )}
    </Status>
  );
}
