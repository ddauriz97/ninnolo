import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import guardia from '../../modules/guardia';
import { TextKey, t } from '../i18n';
import { Settings, setSetting, useSettings } from '../settings';
import { version } from '../version';
import { Back, Bar, Button, Head, List, Options, Page, Row, Sheet, T } from './kit';
import { useBack } from './useBack';

type Pick = 'sound' | 'alarmAfter' | 'stopAfter' | 'silent' | 'notice' | 'record' | 'copyClips' | 'keepDays' | 'theme';

export const KEEP: Record<Settings['keepDays'], TextKey> = { '1': 'oneDay', '7': 'sevenDays', '30': 'thirtyDays' };

/** Titolo, voci e spiegazione di ogni scelta. */
const CHOICES: Record<Pick, { title: TextKey; hint?: TextKey; options: Record<string, TextKey> }> = {
  sound: {
    title: 'alarmSound',
    hint: 'alarmSoundHint',
    options: { carillon: 'soundMusicBox', dindon: 'soundDingDong', gocce: 'soundDrops' },
  },
  alarmAfter: {
    title: 'whenLost',
    hint: 'whenLostHint',
    options: { '10': 'after10s', '20': 'after20s', '30': 'after30s' },
  },
  stopAfter: {
    title: 'whenStopped',
    hint: 'whenStoppedHint',
    options: { '0': 'afterNow', '60': 'after1min', '120': 'after2min', '300': 'after5min' },
  },
  silent: { title: 'whenSilent', hint: 'whenSilentHint', options: { ring: 'silentRing', buzz: 'silentBuzz' } },
  notice: { title: 'noticeSetting', hint: 'noticeSettingHint', options: { si: 'yes', no: 'no' } },
  record: { title: 'record', options: { no: 'recordNo', clip: 'recordNoises', full: 'recordAll' } },
  copyClips: { title: 'copyNoises', options: { si: 'copyAlways', no: 'copyOnOpen' } },
  keepDays: { title: 'deleteAfter', options: KEEP },
  theme: { title: 'appearance', hint: 'appearanceHint', options: { auto: 'themePhone', light: 'themeLight', dark: 'themeDark' } },
};

const RECORD_HINTS: Record<Settings['record'], TextKey> = {
  no: 'recordNoHint',
  clip: 'recordNoisesHint',
  full: 'recordAllHint',
};
export const recordHint = (mode: Settings['record']) => t(RECORD_HINTS[mode]);

const listOf = (k: Pick) => Object.entries(CHOICES[k].options).map(([value, text]) => ({ value, label: t(text) }));
export const recordOptions = () => listOf('record') as { value: Settings['record']; label: string }[];

export function SettingsScreen(p: { onExit: () => void; onGuide: () => void; onInfo: () => void }) {
  const v = useSettings();
  const [open, setOpen] = useState<Pick | null>(null);
  const [volume, setVolume] = useState(() => guardia.getAlarmVolume());
  useEffect(() => {
    // Il volume si cambia con i tasti mentre si guarda questa schermata.
    const timer = setInterval(() => setVolume(guardia.getAlarmVolume()), 1000);
    return () => clearInterval(timer);
  }, []);
  useBack(p.onExit);

  const valueOf = (k: Pick) => (typeof v[k] === 'boolean' ? (v[k] ? 'si' : 'no') : String(v[k]));
  const row = (k: Pick) => (
    <Row label={t(CHOICES[k].title)} value={t(CHOICES[k].options[valueOf(k)]!)} onPress={() => setOpen(k)} />
  );
  const choose = (k: Pick, x: string) => {
    if (k === 'copyClips' || k === 'notice') return setSetting(k, x === 'si');
    setSetting(k, x as never);
    if (k !== 'sound') return;
    guardia.setSound(x as Settings['sound']);
    guardia.testAlarm();
  };
  const choice = open && CHOICES[open];
  const hint = open === 'record' ? recordHint(v.record) : choice?.hint && t(choice.hint);
  return (
    <Page
      top={
        <Bar>
          <Back onPress={p.onExit} />
        </Bar>
      }
      left={
        <>
          <Head title={t('settings')} />
          <View>
            <T v="soft">{t('groupAlarm')}</T>
            <List>
              {row('sound')}
              {row('alarmAfter')}
              {row('stopAfter')}
              {/* iOS non dice alle app se il telefono è in silenzioso: lì l'allarme suona sempre. */}
              {Platform.OS === 'android' && row('silent')}
              {row('notice')}
            </List>
          </View>
          <TestAlarm volume={volume} />
        </>
      }
      right={
        <>
          <View>
            <T v="soft">{t('recordings')}</T>
            <List>
              {/* Un iPhone nella stanza per ora non registra: la scelta non avrebbe effetto. */}
              {guardia.canRecord() && row('record')}
              {row('copyClips')}
              {row('keepDays')}
            </List>
          </View>
          <View>
            <T v="soft">{t('groupApp')}</T>
            <List>
              {row('theme')}
              <Row label={t('guide')} onPress={p.onGuide} />
              <Row label={t('info')} value={version.full} onPress={p.onInfo} />
            </List>
          </View>
          {open && choice && (
            <Sheet title={t(choice.title)} onClose={() => setOpen(null)}>
              <Options label={t(choice.title)} value={valueOf(open)} options={listOf(open)} onChange={(x) => choose(open, x)} />
              {!!hint && <T v="soft">{hint}</T>}
            </Sheet>
          )}
        </>
      }
    />
  );
}

export const TestAlarm = ({ volume }: { volume: number }) => (
  <Button
    accent
    icon="bell"
    label={t('testAlarm')}
    detail={t(Platform.OS === 'android' ? 'alarmVolume' : 'phoneVolume', { percent: Math.round(volume * 100) })}
    onPress={() => guardia.testAlarm()}
  />
);
