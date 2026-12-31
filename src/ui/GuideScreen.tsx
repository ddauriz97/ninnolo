import { View } from 'react-native';
import guardia from '../../modules/guardia';
import { TextKey, t } from '../i18n';
import { TestAlarm } from './SettingsScreen';
import { Art } from './art';
import { Back, Bar, Head, Page, T, useTheme } from './kit';
import { useBack } from './useBack';

const STEPS: [TextKey, TextKey][] = [
  ['guideBaby', 'guideBabyHint'],
  ['guideMe', 'guideMeHint'],
  ['guideLock', 'guideLockHint'],
  ['guideTest', 'guideTestHint'],
];

export function GuideScreen({ onExit }: { onExit: () => void }) {
  const theme = useTheme();
  useBack(onExit);
  return (
    <Page
      top={
        <Bar>
          <Back onPress={onExit} />
        </Bar>
      }
      left={
        <>
          <Head title={t('guide')} />
          <View style={{ height: 150, borderRadius: 22, overflow: 'hidden' }}>
            <Art name="link" />
          </View>
        </>
      }
      right={
        <View>
          {STEPS.map(([title, hint]) => (
            <View key={title} style={{ paddingVertical: 13, gap: 2, borderBottomWidth: 1, borderColor: theme.fill }}>
              <T v="heading">{t(title)}</T>
              <T v="soft">{t(hint)}</T>
            </View>
          ))}
        </View>
      }
      footer={<TestAlarm volume={guardia.getAlarmVolume()} />}
    />
  );
}
