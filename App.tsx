import { useEffect, useState } from 'react';
import { Appearance, Pressable, View } from 'react-native';
import { useLocales } from 'expo-localization';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { followPhone, t } from './src/i18n';
import { loadPairing } from './src/platform';
import { useSettings } from './src/settings';
import { BabyScreen } from './src/ui/BabyScreen';
import { GuideScreen } from './src/ui/GuideScreen';
import { InfoScreen } from './src/ui/InfoScreen';
import { ParentScreen } from './src/ui/ParentScreen';
import { RecordingsScreen } from './src/ui/RecordingsScreen';
import { ScanScreen } from './src/ui/ScanScreen';
import { SettingsScreen } from './src/ui/SettingsScreen';
import { Art } from './src/ui/art';
import { Logo } from './src/ui/icons';
import { Button, Page, T, useTheme, useWide } from './src/ui/kit';
import { version } from './src/version';

/** Solo per le prove automatiche: nelle build normali non esiste. */
const TEST_CODE = process.env.EXPO_PUBLIC_PROVA;

type Route =
  | { name: 'home' | 'baby' | 'scan' | 'recordings' | 'settings' | 'guide' }
  | { name: 'info'; from: 'home' | 'settings' }
  | { name: 'parent'; code: string };

export default function App() {
  // Se la lingua del telefono cambia, i testi cambiano senza interrompere l'ascolto.
  followPhone(useLocales());
  const { theme } = useSettings();
  useEffect(() => Appearance.setColorScheme(theme === 'auto' ? 'unspecified' : theme), [theme]);
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const go = (name: 'home' | 'scan' | 'settings' | 'guide') => () => setRoute({ name });
  const home = go('home');
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {route.name === 'home' && <Home go={setRoute} />}
        {route.name === 'baby' && <BabyScreen onExit={home} />}
        {route.name === 'scan' && (
          <ScanScreen onExit={home} onCode={(code) => setRoute({ name: 'parent', code })} />
        )}
        {route.name === 'parent' && <ParentScreen code={route.code} onExit={home} onRescan={go('scan')} />}
        {route.name === 'recordings' && <RecordingsScreen onExit={home} />}
        {route.name === 'settings' && (
          <SettingsScreen
            onExit={home}
            onGuide={go('guide')}
            onInfo={() => setRoute({ name: 'info', from: 'settings' })}
          />
        )}
        {route.name === 'guide' && <GuideScreen onExit={go('settings')} />}
        {route.name === 'info' && <InfoScreen onExit={go(route.from)} />}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Place(p: { art: 'baby' | 'me'; title: string; detail: string; onPress: () => void }) {
  const theme = useTheme();
  const wide = useWide();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={p.onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: wide ? 0 : 'auto',
        borderRadius: 22,
        overflow: 'hidden',
        backgroundColor: theme.fill,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <View style={{ flexGrow: 1, minHeight: 120 }}>
        <Art name={p.art} />
      </View>
      <View style={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: 13 }}>
        <T v="place">{p.title}</T>
        <T v="soft">{p.detail}</T>
      </View>
    </Pressable>
  );
}

function Home({ go }: { go: (r: Route) => void }) {
  const theme = useTheme();
  const wide = useWide();
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    loadPairing().then(setLast);
  }, []);
  const mark = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Logo size={40} color={theme.text} inside={theme.bg} />
      <T v="place" accessibilityRole="header">
        Ninnolo
      </T>
    </View>
  );
  const resume = last && (
    <Button
      icon="play"
      label={t('resume')}
      detail={t('resumeHint')}
      onPress={() => go({ name: 'parent', code: last })}
    />
  );
  const places = (
    <>
      <T v="place" accessibilityRole="header">
        {t('where')}
      </T>
      <View style={{ flexGrow: 1, gap: 12, ...(wide && { flexDirection: 'row' as const }) }}>
        <Place art="baby" title={t('withBaby')} detail={t('withBabyHint')} onPress={() => go({ name: 'baby' })} />
        <Place art="me" title={t('withMe')} detail={t('withMeHint')} onPress={() => go({ name: 'scan' })} />
      </View>
    </>
  );
  const rest = (
    <>
      {TEST_CODE && <Button plain label="PROVA" onPress={() => go({ name: 'parent', code: TEST_CODE })} />}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button grow plain label={t('recordings')} onPress={() => go({ name: 'recordings' })} />
        <Button grow plain label={t('settings')} onPress={() => go({ name: 'settings' })} />
      </View>
      <View>
        <T v="soft">{t('disclaimer')}</T>
        <Pressable
          accessibilityRole="button"
          onPress={() => go({ name: 'info', from: 'home' })}
          style={{ minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' }}
        >
          <T v="soft" style={{ textDecorationLine: 'underline' }}>
            {t('version', { version: version.full })}
          </T>
        </Pressable>
      </View>
    </>
  );
  return wide ? (
    <Page
      left={
        <>
          {mark}
          {resume}
          {rest}
        </>
      }
      right={places}
    />
  ) : (
    <Page
      left={
        <>
          {mark}
          {resume}
          {places}
          {rest}
        </>
      }
    />
  );
}
