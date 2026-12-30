import { ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react';
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, TextProps, View, useColorScheme } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { lettering } from '../core/language';
import { language } from '../i18n';

/** Solo bianco e nero. Il rosso esiste per un unico motivo: il bimbo non si sente. */
const light = { bg: '#FFFFFF', text: '#000000', soft: '#5E5E5E', fill: '#F1F1F1', line: '#D6D6D6' };
const dark: Theme = { bg: '#000000', text: '#FFFFFF', soft: '#A8A8A8', fill: '#1E1E1E', line: '#3D3D3D' };
const alert: Theme = { bg: '#C4161C', text: '#FFFFFF', soft: '#FFFFFF', fill: '#A50F15', line: '#E0777B' };
type Theme = typeof light;

const ThemeContext = createContext<Theme>(light);
export const useTheme = () => useContext(ThemeContext);

/** Verso di lettura: in arabo o ebraico ciò che si muove va al contrario. */
export const forward = () => (I18nManager.isRTL ? -1 : 1);

export function Screen(p: {
  children: ReactNode;
  alarm?: boolean;
  fixed?: boolean;
  black?: boolean;
  onTouch?: () => void;
}) {
  const scheme = useColorScheme();
  const t = p.black ? dark : p.alarm ? alert : scheme === 'dark' ? dark : light;
  return (
    <ThemeContext.Provider value={t}>
      <StatusBar style={t === light ? 'dark' : 'light'} hidden={!!p.black} />
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} onTouchStart={p.onTouch}>
        {p.fixed ? (
          p.children
        ) : (
          <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {p.children}
          </ScrollView>
        )}
      </SafeAreaView>
    </ThemeContext.Provider>
  );
}

type Variant = 'title' | 'place' | 'heading' | 'body' | 'soft';

/** Il carattere dell'app ha solo le lettere latine: per le altre si usa quello del telefono. */
function script(v?: Variant) {
  const l = lettering(language());
  if (l.latin) return null;
  return { fontFamily: undefined, letterSpacing: 0, ...(v && { lineHeight: Math.round(s[v].lineHeight * l.tall) }) };
}

export function T({ v = 'body', style, ...rest }: TextProps & { v?: Variant }) {
  const t = useTheme();
  return <Text {...rest} style={[s[v], script(v), { color: v === 'soft' ? t.soft : t.text }, style]} />;
}

export function Button(p: { label: string; onPress: () => void; plain?: boolean; disabled?: boolean; grow?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={p.disabled}
      accessibilityState={{ disabled: !!p.disabled }}
      onPress={p.onPress}
      style={({ pressed }) => [
        s.button,
        p.grow && { flex: 1, paddingHorizontal: 8 },
        p.disabled && { opacity: 0.4 },
        { backgroundColor: p.plain ? t.fill : t.text },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={[s.buttonText, script(), { color: p.plain ? t.text : t.bg }]}>{p.label}</Text>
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

/** Interruttore a più voci: la parte piena scivola sulla scelta. */
export function Choice<V extends string>(p: {
  label?: string;
  hint?: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  const t = useTheme();
  const index = Math.max(0, p.options.findIndex((o) => o.value === p.value));
  const [width, setWidth] = useState(0);
  const cell = width / p.options.length;
  const x = useSharedValue(0);
  const placed = useRef(false);
  const way = forward();
  useEffect(() => {
    if (!cell) return;
    // La prima volta è già al suo posto; poi si muove.
    x.value = placed.current ? withTiming(index * cell, { duration: 180 }) : index * cell;
    placed.current = true;
  }, [index, cell]);
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * way }] }));
  return (
    <View style={{ gap: 10 }}>
      {p.label && <T v="heading">{p.label}</T>}
      <View style={[s.choices, { backgroundColor: t.fill }]} accessibilityRole="radiogroup">
        <View style={{ flex: 1, flexDirection: 'row' }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {cell > 0 && (
            <Animated.View style={[s.thumb, { width: cell, backgroundColor: t.text }, thumb]} />
          )}
          {p.options.map((o) => {
            const on = o.value === p.value;
            return (
              <Pressable
                key={o.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => p.onChange(o.value)}
                style={s.choice}
              >
                <Text style={[s.choiceText, script(), { color: on && cell > 0 ? t.bg : t.text }]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {p.hint && <T v="soft">{p.hint}</T>}
    </View>
  );
}

const fontFamily = 'Plus Jakarta Sans';

export const s = StyleSheet.create({
  page: { flexGrow: 1, padding: 24, gap: 28 },
  title: { fontFamily, fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.7 },
  place: { fontFamily, fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.7 },
  heading: { fontFamily, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  body: { fontFamily, fontSize: 17, lineHeight: 26, fontWeight: '400' },
  soft: { fontFamily, fontSize: 15, lineHeight: 23, fontWeight: '400' },
  button: { minHeight: 56, borderRadius: 12, padding: 16, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  notice: { borderLeftWidth: 3, paddingLeft: 14 },
  choices: { flexDirection: 'row', borderRadius: 12, padding: 4 },
  thumb: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: 8 },
  choice: { flex: 1, minHeight: 48, padding: 6, alignItems: 'center', justifyContent: 'center' },
  choiceText: { fontFamily, fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
