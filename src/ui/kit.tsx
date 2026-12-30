import { ReactNode, createContext, useContext } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextProps, View, useColorScheme } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toDb } from '../core/noise';

/** Solo bianco e nero. Il rosso esiste per un unico motivo: il bimbo non si sente. */
const light = { bg: '#FFFFFF', text: '#000000', soft: '#5E5E5E', fill: '#F1F1F1', line: '#D6D6D6' };
const dark: Theme = { bg: '#000000', text: '#FFFFFF', soft: '#A8A8A8', fill: '#1E1E1E', line: '#3D3D3D' };
const alert: Theme = { bg: '#C4161C', text: '#FFFFFF', soft: '#FFFFFF', fill: '#A50F15', line: '#E0777B' };
type Theme = typeof light;

const ThemeContext = createContext<Theme>(light);
export const useTheme = () => useContext(ThemeContext);

export function Screen(p: { children: ReactNode; alarm?: boolean; fixed?: boolean; black?: boolean }) {
  const scheme = useColorScheme();
  const t = p.black ? dark : p.alarm ? alert : scheme === 'dark' ? dark : light;
  return (
    <ThemeContext.Provider value={t}>
      <StatusBar style={t === light ? 'dark' : 'light'} hidden={!!p.black} />
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
        {p.fixed ? (
          p.children
        ) : (
          <ScrollView contentContainerStyle={s.page}>{p.children}</ScrollView>
        )}
      </SafeAreaView>
    </ThemeContext.Provider>
  );
}

type Variant = 'title' | 'heading' | 'body' | 'soft';

export function T({ v = 'body', style, ...rest }: TextProps & { v?: Variant }) {
  const t = useTheme();
  return <Text {...rest} style={[s[v], { color: v === 'soft' ? t.soft : t.text }, style]} />;
}

export function Button(p: { label: string; onPress: () => void; plain?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={p.onPress}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: p.plain ? t.fill : t.text },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={[s.buttonText, { color: p.plain ? t.text : t.bg }]}>{p.label}</Text>
    </Pressable>
  );
}

/** Avviso: un filetto a sinistra e il testo, senza riquadro. */
export function Notice({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={[s.notice, { borderColor: t.text }]}>
      <T>{children}</T>
    </View>
  );
}

export const WAVE_BARS = 48;

/**
 * I suoni degli ultimi 24 secondi, dal più vecchio al più recente. Le barre piene sono
 * quelle abbastanza forti da far vibrare il telefono, se `threshold` è indicata.
 */
export function Wave({ levels, threshold }: { levels: number[]; threshold?: number }) {
  const t = useTheme();
  const bars = [...Array(Math.max(0, WAVE_BARS - levels.length)).fill(0), ...levels.slice(-WAVE_BARS)];
  return (
    <View style={s.wave} accessible accessibilityLabel="Suoni degli ultimi 24 secondi">
      {bars.map((level, i) => {
        const db = toDb(level);
        const loud = threshold === undefined ? level > 0 : db >= threshold;
        return (
          <View
            key={i}
            style={{
              flex: 1,
              borderRadius: 2,
              height: 4 + ((Math.max(-60, db) + 60) / 60) * 116,
              backgroundColor: loud ? t.text : t.line,
            }}
          />
        );
      })}
    </View>
  );
}

export function Choice<V extends string>(p: {
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <T v="heading">{p.label}</T>
      <View style={[s.choices, { backgroundColor: t.fill }]} accessibilityRole="radiogroup">
        {p.options.map((o) => {
          const on = o.value === p.value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => p.onChange(o.value)}
              style={[s.choice, on && { backgroundColor: t.text }]}
            >
              <Text style={[s.choiceText, { color: on ? t.bg : t.text }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const fontFamily = 'Plus Jakarta Sans';

export const s = StyleSheet.create({
  page: { flexGrow: 1, padding: 24, gap: 28 },
  title: { fontFamily, fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.7 },
  heading: { fontFamily, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  body: { fontFamily, fontSize: 17, lineHeight: 26, fontWeight: '400' },
  soft: { fontFamily, fontSize: 15, lineHeight: 23, fontWeight: '400' },
  button: { minHeight: 56, borderRadius: 12, padding: 16, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  notice: { borderLeftWidth: 3, paddingLeft: 14 },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 120 },
  choices: { flexDirection: 'row', borderRadius: 12, padding: 4 },
  choice: { flex: 1, minHeight: 48, borderRadius: 8, padding: 6, alignItems: 'center', justifyContent: 'center' },
  choiceText: { fontFamily, fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
