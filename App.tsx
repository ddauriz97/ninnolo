import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useLocales } from 'expo-localization';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { followPhone, t } from './src/i18n';
import { loadPairing } from './src/platform';
import { BabyScreen } from './src/ui/BabyScreen';
import { ParentScreen } from './src/ui/ParentScreen';
import { RecordingsScreen } from './src/ui/RecordingsScreen';
import { ScanScreen } from './src/ui/ScanScreen';
import { SettingsScreen } from './src/ui/SettingsScreen';
import { Button, Screen, T, useTheme } from './src/ui/kit';

const PRIVACY_URL = 'https://github.com/ddauriz97/ninnolo/blob/main/PRIVACY.md';

/** Solo per le prove automatiche: nelle build normali non esiste. */
const TEST_CODE = process.env.EXPO_PUBLIC_PROVA;

type Route = { name: 'home' | 'baby' | 'scan' | 'recordings' | 'settings' } | { name: 'parent'; code: string };

export default function App() {
  // Se la lingua del telefono cambia, i testi cambiano senza interrompere l'ascolto.
  followPhone(useLocales());
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const home = () => setRoute({ name: 'home' });
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {route.name === 'home' && (
          <Screen>
            <Home go={setRoute} />
          </Screen>
        )}
        {route.name === 'baby' && <BabyScreen onExit={home} />}
        {route.name === 'scan' && (
          <ScanScreen onExit={home} onCode={(code) => setRoute({ name: 'parent', code })} />
        )}
        {route.name === 'parent' && <ParentScreen code={route.code} onExit={home} />}
        {route.name === 'recordings' && <RecordingsScreen onExit={home} />}
        {route.name === 'settings' && <SettingsScreen onExit={home} />}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Place(p: { title: string; detail: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={p.onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        minHeight: 132,
        borderRadius: 16,
        padding: 20,
        justifyContent: 'flex-end',
        gap: 4,
        backgroundColor: theme.fill,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <T v="place">{p.title}</T>
      <T v="soft">{p.detail}</T>
    </Pressable>
  );
}

function Home({ go }: { go: (r: Route) => void }) {
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    loadPairing().then(setLast);
  }, []);
  return (
    <>
      <T v="title" style={{ marginTop: 12 }}>
        {t('where')}
      </T>
      <View style={{ flexGrow: 1, gap: 12 }}>
        <Place title={t('withBaby')} detail={t('withBabyHint')} onPress={() => go({ name: 'baby' })} />
        <Place title={t('withMe')} detail={t('withMeHint')} onPress={() => go({ name: 'scan' })} />
      </View>
      <View style={{ gap: 12 }}>
        {TEST_CODE && <Button label="PROVA" onPress={() => go({ name: 'parent', code: TEST_CODE })} />}
        {last && <Button label={t('resume')} onPress={() => go({ name: 'parent', code: last })} />}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Button grow plain label={t('recordings')} onPress={() => go({ name: 'recordings' })} />
          <Button grow plain label={t('settings')} onPress={() => go({ name: 'settings' })} />
        </View>
      </View>
      <T v="soft">{t('disclaimer')}</T>
      <Pressable
        accessibilityRole="link"
        onPress={() => Linking.openURL(PRIVACY_URL).catch(() => {})}
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
      >
        <T v="soft" style={{ textDecorationLine: 'underline' }}>
          {t('privacy')}
        </T>
      </Pressable>
    </>
  );
}
