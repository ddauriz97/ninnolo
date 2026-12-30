import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import guardia from './modules/guardia';
import { loadPairing } from './src/platform';
import { BabyScreen } from './src/ui/BabyScreen';
import { ParentScreen } from './src/ui/ParentScreen';
import { ScanScreen } from './src/ui/ScanScreen';
import { Button, Screen, T, useTheme } from './src/ui/kit';

type Route = { name: 'home' | 'baby' | 'scan' } | { name: 'parent'; code: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const home = () => setRoute({ name: 'home' });
  return (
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
    </SafeAreaProvider>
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
        Dove sta questo telefono?
      </T>
      <View style={{ flexGrow: 1, gap: 12 }}>
        <Place title="Con il bimbo" detail="Riprende e ascolta la stanza" onPress={() => go({ name: 'baby' })} />
        <Place title="Con me" detail="Ti fa vedere e sentire il bimbo" onPress={() => go({ name: 'scan' })} />
      </View>
      <View style={{ gap: 12 }}>
        {last && <Button label="Riprendi l’ultimo ascolto" onPress={() => go({ name: 'parent', code: last })} />}
        <Button label="Prova l’allarme" plain onPress={() => guardia.testAlarm()} />
      </View>
      <T v="soft">
        Servono la stessa Wi-Fi o l’hotspot di uno dei due telefoni. Ninnolo non sostituisce un adulto e non controlla
        il respiro.
      </T>
    </>
  );
}
