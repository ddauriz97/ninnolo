import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { loadPairing } from './src/platform';
import { BabyScreen } from './src/ui/BabyScreen';
import { ParentScreen } from './src/ui/ParentScreen';
import { RecordingsScreen } from './src/ui/RecordingsScreen';
import { ScanScreen } from './src/ui/ScanScreen';
import { SettingsScreen } from './src/ui/SettingsScreen';
import { Button, Screen, T, useTheme } from './src/ui/kit';

/** Solo per le prove automatiche: nelle build normali non esiste. */
const TEST_CODE = process.env.EXPO_PUBLIC_PROVA;

type Route = { name: 'home' | 'baby' | 'scan' | 'recordings' | 'settings' } | { name: 'parent'; code: string };

export default function App() {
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
  const t = useTheme();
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
        backgroundColor: t.fill,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <T v="title" style={{ fontSize: 26, lineHeight: 32 }}>
        {p.title}
      </T>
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
        Dove si trova questo telefono?
      </T>
      <View style={{ flexGrow: 1, gap: 12 }}>
        <Place title="Con il bimbo" detail="Riprende e ascolta la stanza" onPress={() => go({ name: 'baby' })} />
        <Place title="Con me" detail="Ti fa vedere e sentire il bimbo" onPress={() => go({ name: 'scan' })} />
      </View>
      <View style={{ gap: 12 }}>
        {TEST_CODE && <Button label="PROVA" onPress={() => go({ name: 'parent', code: TEST_CODE })} />}
        {last && <Button label="Riprendi l’ultimo ascolto" onPress={() => go({ name: 'parent', code: last })} />}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Button grow plain label="Registrazioni" onPress={() => go({ name: 'recordings' })} />
          <Button grow plain label="Impostazioni" onPress={() => go({ name: 'settings' })} />
        </View>
      </View>
      <T v="soft">
        Servono la stessa Wi-Fi o l’hotspot di uno dei due telefoni. Ninnolo non sostituisce un adulto e non controlla
        il respiro.
      </T>
    </>
  );
}
