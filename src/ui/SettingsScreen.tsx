import { View } from 'react-native';
import guardia from '../../modules/guardia';
import { TextKey, t } from '../i18n';
import { Settings, setSetting, useSettings } from '../settings';
import { Button, Choice, Screen, T } from './kit';
import { useBack } from './useBack';

export function SettingsScreen({ onExit }: { onExit: () => void }) {
  const v = useSettings();
  useBack(onExit);
  return (
    <Screen>
      <T v="title">{t('settings')}</T>

      <Choice
        label={t('alarmSound')}
        hint={t('alarmSoundHint')}
        value={v.sound}
        onChange={(x: Settings['sound']) => {
          setSetting('sound', x);
          guardia.setSound(x);
          guardia.testAlarm();
        }}
        options={[
          { value: 'carillon', label: t('soundMusicBox') },
          { value: 'dindon', label: t('soundDingDong') },
          { value: 'gocce', label: t('soundDrops') },
        ]}
      />
      <Choice
        label={t('alarmAfter')}
        value={v.alarmAfter}
        onChange={(x: Settings['alarmAfter']) => setSetting('alarmAfter', x)}
        options={[
          { value: '10', label: t('seconds', { count: 10 }) },
          { value: '20', label: t('seconds', { count: 20 }) },
          { value: '30', label: t('seconds', { count: 30 }) },
        ]}
      />
      {/* Un iPhone nella stanza per ora non registra: la scelta non avrebbe effetto. */}
      {guardia.canRecord() && (
        <Choice
          label={t('record')}
          hint={recordHint(v.record)}
          value={v.record}
          onChange={(x: Settings['record']) => setSetting('record', x)}
          options={recordOptions()}
        />
      )}
      <Choice
        label={t('copyNoises')}
        value={v.copyClips ? 'si' : 'no'}
        onChange={(x) => setSetting('copyClips', x === 'si')}
        options={[
          { value: 'si', label: t('copyAlways') },
          { value: 'no', label: t('copyOnOpen') },
        ]}
      />
      <Choice
        label={t('deleteAfter')}
        value={v.keepDays}
        onChange={(x: Settings['keepDays']) => setSetting('keepDays', x)}
        options={[
          { value: '1', label: t('oneDay') },
          { value: '7', label: t('sevenDays') },
          { value: '30', label: t('thirtyDays') },
        ]}
      />
      <View style={{ marginTop: 'auto' }}>
        <Button label={t('done')} onPress={onExit} />
      </View>
    </Screen>
  );
}

export const recordOptions = (): { value: Settings['record']; label: string }[] => [
  { value: 'no', label: t('recordNo') },
  { value: 'clip', label: t('recordNoises') },
  { value: 'full', label: t('recordAll') },
];

const HINTS: Record<Settings['record'], TextKey> = {
  no: 'recordNoHint',
  clip: 'recordNoisesHint',
  full: 'recordAllHint',
};
export const recordHint = (mode: Settings['record']) => t(HINTS[mode]);
