import { Linking, Platform, Share, View } from 'react-native';
import guardia from '../../modules/guardia';
import { language, t } from '../i18n';
import { version } from '../version';
import { Logo } from './icons';
import { Back, Bar, Button, List, Page, Row, T, useTheme } from './kit';
import { useBack } from './useBack';

const REPO = 'https://github.com/ddauriz97/ninnolo';

export function InfoScreen({ onExit }: { onExit: () => void }) {
  const theme = useTheme();
  useBack(onExit);
  const date = version.date?.toLocaleDateString(language(), { day: 'numeric', month: 'long', year: 'numeric' });
  const details = [
    `Ninnolo ${version.full}`,
    date,
    version.commit,
    `${Platform.OS} ${Platform.Version}`,
    language(),
  ].filter(Boolean);
  return (
    <Page
      top={
        <Bar>
          <Back onPress={onExit} />
        </Bar>
      }
      left={
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <Logo size={72} color={theme.text} inside={theme.bg} />
            <View style={{ flex: 1 }}>
              <T v="title">Ninnolo</T>
              <T v="soft">{t('version', { version: version.name })}</T>
            </View>
          </View>
          <List>
            {version.build && <Row label={t('build')} value={version.build} />}
            {date && <Row label={t('buildDate')} value={date} />}
            {version.commit && <Row label={t('buildCode')} value={version.commit} />}
          </List>
        </>
      }
      right={
        <List>
          <Row label={t('whatsNew')} onPress={() => Linking.openURL(`${REPO}/commits/main`).catch(() => {})} />
          <Row label={t('privacy')} onPress={() => Linking.openURL(`${REPO}/blob/main/PRIVACY.md`).catch(() => {})} />
          <Row label={t('reportProblem')} onPress={() => Linking.openURL(`${REPO}/issues`).catch(() => {})} />
        </List>
      }
      footer={
        <Button plain label={t('shareDetails')} onPress={() => Share.share({ message: [...details, ...guardia.lastExits()].join('\n') }).catch(() => {})} />
      }
    />
  );
}
