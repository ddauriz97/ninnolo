import { ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  I18nManager,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextProps,
  View,
  ViewProps,
  useColorScheme,
  useWindowDimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { lettering } from '../core/language';
import { language, t as text } from '../i18n';
import { Icon, IconName } from './icons';
import { useSheetBack } from './useBack';

/** Giallo: c'è un rumore. Rosso: il bimbo non si sente. Nessun altro colore. */
const light = {
  bg: '#FFFFFF',
  text: '#000000',
  soft: '#5E5E5E',
  fill: '#F1F1F1',
  line: '#C9C9C9',
  sheet: '#FFFFFF',
  accent: '#F6E27F',
  onAccent: '#000000',
};
type Theme = typeof light;
const dark: Theme = { ...light, bg: '#000000', text: '#FFFFFF', soft: '#A8A8A8', fill: '#1E1E1E', line: '#484848', sheet: '#151515' };
const alert: Theme = { ...light, bg: '#C4161C', text: '#FFFFFF', soft: '#FFFFFF', fill: '#A50F15', line: '#E0777B', sheet: '#C4161C' };
export const RED = '#C4161C';

const ThemeContext = createContext<Theme | null>(null);
/** Fuori da una schermata valgono i colori scelti nelle Impostazioni, o quelli del telefono. */
const usePhoneTheme = () => (useColorScheme() === 'dark' ? dark : light);
export function useTheme(): Theme {
  const phone = usePhoneTheme();
  return useContext(ThemeContext) ?? phone;
}
/** Il giallo sul bianco non si legge: lì i rumori restano neri. */
export const noiseColor = (t: Theme) => (t.bg === light.bg ? t.text : t.accent);

/** Verso di lettura: in arabo o ebraico ciò che si muove va al contrario. */
export const forward = () => (I18nManager.isRTL ? -1 : 1);

/** Telefono di traverso: due colonne. */
export function useWide() {
  const { width, height } = useWindowDimensions();
  return width > height && width >= 560;
}

const PAD = 22;

/** Schermata libera, senza margini: video a tutto schermo, schermo nero. */
export function Bare(p: { children: ReactNode; onTouch?: () => void }) {
  return (
    <ThemeContext.Provider value={dark}>
      <StatusBar style="light" hidden />
      <View style={{ flex: 1, backgroundColor: dark.bg }} onTouchStart={p.onTouch}>
        {p.children}
      </View>
    </ThemeContext.Provider>
  );
}

/**
 * Schermata normale. In piedi: barra, `left`, `right`, e in fondo i comandi sempre in vista.
 * Di traverso: `left` e `right` affiancati, con i comandi sotto il secondo.
 */
export function Page(p: {
  top?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  footer?: ReactNode;
  alarm?: boolean;
  /** Falso mentre un dito sposta il video ingrandito. */
  scroll?: boolean;
  onTouch?: () => void;
}) {
  const phone = usePhoneTheme();
  const t = p.alarm ? alert : phone;
  const wide = useWide();
  const scroller = (inside: ReactNode) => (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={s.page}
      scrollEnabled={p.scroll !== false}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
    >
      {inside}
    </ScrollView>
  );
  const top = p.top && <View style={{ paddingHorizontal: PAD }}>{p.top}</View>;
  const footer = p.footer && <View style={s.footer}>{p.footer}</View>;
  return (
    <ThemeContext.Provider value={t}>
      <StatusBar style={t === light ? 'dark' : 'light'} />
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} onTouchStart={p.onTouch}>
        {wide ? (
          <View style={{ flex: 1, flexDirection: 'row', maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
            <View style={{ flex: 1 }}>
              {top}
              {scroller(p.left)}
            </View>
            <View style={{ flex: 1 }}>
              {scroller(p.right)}
              {footer}
            </View>
          </View>
        ) : (
          <View style={{ flex: 1, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
            {top}
            {scroller(
              <>
                {p.left}
                {p.right}
              </>,
            )}
            {footer}
          </View>
        )}
      </SafeAreaView>
    </ThemeContext.Provider>
  );
}

/** In piedi il video arriva ai bordi dello schermo; di traverso ha gli angoli tondi. */
export function Stage({ children, style, tall }: ViewProps & { tall?: boolean }) {
  const wide = useWide();
  const { width } = useWindowDimensions();
  return (
    <View
      style={[
        { flexGrow: 1, flexBasis: 270, minHeight: 190, overflow: 'hidden', backgroundColor: '#0B0B0B' },
        // In piedi non più alto di così: si taglierebbe troppa stanza ai lati. Un video verticale invece ci guadagna.
        wide ? { borderRadius: 18 } : { marginHorizontal: -PAD, maxHeight: Math.min(width, 640) * (tall ? 1.25 : 0.78) },
        style,
      ]}
    >
      {children}
    </View>
  );
}

type Variant = 'title' | 'place' | 'heading' | 'body' | 'soft';

/** Il carattere dell'app ha solo le lettere latine: per le altre si usa quello del telefono. */
export function script(v?: Variant) {
  const l = lettering(language());
  if (l.latin) return null;
  return { fontFamily: undefined, letterSpacing: 0, ...(v && { lineHeight: Math.round(s[v].lineHeight * l.tall) }) };
}

export function T({ v = 'body', style, ...rest }: TextProps & { v?: Variant }) {
  const t = useTheme();
  return (
    <Text
      {...(v === 'title' && { accessibilityRole: 'header' as const })}
      {...rest}
      style={[s[v], script(v), { color: v === 'soft' ? t.soft : t.text }, style]}
    />
  );
}

/** Titolo della schermata, con una riga di spiegazione. */
export function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T v="title">{title}</T>
      {!!children && <T>{children}</T>}
    </View>
  );
}

/** Riga in alto: a sinistra di solito «indietro», a destra ciò che serve alla schermata. */
export function Bar({ children }: { children: ReactNode }) {
  return <View style={s.bar}>{children}</View>;
}

export function Link(p: { label: string; onPress: () => void; icon?: IconName }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={p.onPress}
      hitSlop={8}
      style={({ pressed }) => [s.link, pressed && { opacity: 0.6 }]}
    >
      {p.icon && <Icon name={p.icon} color={t.text} />}
      <Text style={[s.linkText, script(), { color: t.text }]}>{p.label}</Text>
    </Pressable>
  );
}

export const Back = (p: { label?: string; onPress: () => void }) => (
  <Link icon="back" label={p.label ?? text('back')} onPress={p.onPress} />
);

export function Button(p: {
  label: string;
  /** Seconda riga, più piccola. */
  detail?: string;
  onPress: () => void;
  plain?: boolean;
  accent?: boolean;
  icon?: IconName;
  disabled?: boolean;
  grow?: boolean;
}) {
  const t = useTheme();
  const color = p.accent ? t.onAccent : p.plain ? t.text : t.bg;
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
        { backgroundColor: p.accent ? t.accent : p.plain ? t.fill : t.text },
        pressed && { opacity: 0.7 },
      ]}
    >
      {p.icon && <Icon name={p.icon} color={color} />}
      <View style={{ flexShrink: 1 }}>
        <Text style={[s.buttonText, script(), { color }]}>{p.label}</Text>
        {p.detail && <Text style={[s.small, script(), { color }]}>{p.detail}</Text>}
      </View>
    </Pressable>
  );
}

export const HOLD_MS = 900;

/**
 * Per fermare: si tiene premuto finché il rosso riempie il pulsante. A un tocco breve
 * la scritta «tieni premuto» si scuote e basta; solo con un lettore di schermo chiede conferma.
 */
export function HoldButton(p: { label: string; onHold: () => void; onTap: () => void }) {
  const t = useTheme();
  const fill = useSharedValue(0);
  const [width, setWidth] = useState(0);
  const way = forward();
  const grow = useAnimatedStyle(() => ({ transform: [{ translateX: (fill.value - 1) * width * way }] }));
  const settle = (to: number, ms: number) => {
    fill.value = withTiming(to, { duration: ms, easing: Easing.linear });
  };
  const nudge = useSharedValue(0);
  const shaken = useAnimatedStyle(() => ({ transform: [{ translateX: nudge.value }] }));
  const touched = async () => {
    // Chi usa il lettore dello schermo non può tenere premuto: a lui si chiede conferma.
    if (await AccessibilityInfo.isScreenReaderEnabled().catch(() => false)) return p.onTap();
    nudge.value = withSequence(...[-6, 6, -4, 4, 0].map((x) => withTiming(x, { duration: 60 })));
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.label}
      delayLongPress={HOLD_MS}
      onPressIn={() => settle(1, HOLD_MS)}
      onPressOut={() => settle(0, 160)}
      onLongPress={p.onHold}
      onPress={touched}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[s.button, { flex: 1, paddingHorizontal: 6, overflow: 'hidden', backgroundColor: t.fill }]}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: t.bg === RED ? '#000000' : RED, opacity: width ? 1 : 0 }, grow]}
      />
      <Animated.View style={[{ flexShrink: 1 }, shaken]}>
        <Text style={[s.buttonText, script(), { color: t.text }]}>{p.label}</Text>
        <Text style={[s.small, script(), { color: t.text }]}>{text('hold')}</Text>
      </Animated.View>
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

/** Riquadro di stato: giallo quando c'è rumore, bordato quando qualcosa è diverso dal solito. */
export function Status(p: {
  title: string;
  detail?: string;
  tone?: 'plain' | 'accent' | 'outline';
  big?: boolean;
  /** Per esempio il conto alla rovescia. */
  side?: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  const color = p.tone === 'accent' ? t.onAccent : t.text;
  return (
    <View
      accessibilityLiveRegion={p.side ? 'none' : 'polite'}
      style={[
        s.status,
        { backgroundColor: p.tone === 'accent' ? t.accent : p.tone === 'outline' ? 'transparent' : t.fill },
        { borderColor: p.tone === 'outline' ? t.text : 'transparent' },
      ]}
    >
      <View style={s.between}>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <T v={p.big ? 'title' : 'heading'} style={{ color }}>
            {p.title}
          </T>
          {!!p.detail && <T style={{ color, opacity: 0.85 }}>{p.detail}</T>}
        </View>
        {p.side && (
          <T v="title" style={{ color, fontVariant: ['tabular-nums'] }}>
            {p.side}
          </T>
        )}
      </View>
      {p.children}
    </View>
  );
}

/** Elenco a righe con un filo sottile tra l'una e l'altra. */
export function List({ children }: { children: ReactNode }) {
  return <View>{children}</View>;
}

export function Row(p: { label: string; value?: string; detail?: string; onPress?: () => void }) {
  const t = useTheme();
  const inside = (
    <>
      <View style={{ flexShrink: 1, flexGrow: 1 }}>
        <T>{p.label}</T>
        {!!p.detail && <T v="soft">{p.detail}</T>}
      </View>
      {!!p.value && (
        <T v="soft" style={{ textAlign: I18nManager.isRTL ? 'left' : 'right', flexShrink: 1, maxWidth: '58%' }}>
          {p.value}
        </T>
      )}
      {p.onPress && <Icon name="forward" color={t.soft} />}
    </>
  );
  const style = [s.row, { borderColor: t.fill }];
  if (!p.onPress) return <View style={style}>{inside}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={p.onPress} style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}>
      {inside}
    </Pressable>
  );
}

export function Progress({ value, color }: { value: number; color?: string }) {
  const t = useTheme();
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: t.line, marginTop: 12 }}
    >
      <View style={{ height: 8, width: `${percent}%`, backgroundColor: color ?? t.text }} />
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

/** Scelta tra voci lunghe, una per riga. */
export function Options<V extends string>(p: {
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={p.label}>
      {p.options.map((o) => {
        const on = o.value === p.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => p.onChange(o.value)}
            style={({ pressed }) => [s.row, { borderColor: t.fill, minHeight: 58 }, pressed && { opacity: 0.6 }]}
          >
            <T v="heading" style={{ flex: 1 }}>
              {o.label}
            </T>
            <View
              style={{ width: 24, height: 24, borderRadius: 12, borderWidth: on ? 8 : 2, borderColor: on ? t.text : t.soft }}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

/** Foglio che sale dal basso; di traverso resta a destra, così il video si vede ancora. */
export function Sheet(p: { title: string; close?: string; onClose: () => void; children: ReactNode }) {
  const t = useTheme();
  const wide = useWide();
  const edges = useSafeAreaInsets();
  useSheetBack(p.onClose);
  return (
    <Modal
      visible
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={p.onClose}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: wide ? 'flex-end' : 'stretch' }}>
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          onPress={p.onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: '#000000A0' }]}
        />
        <View
          accessibilityViewIsModal
          style={[
            { backgroundColor: t.sheet, flexShrink: 1 },
            wide
              ? { width: 440, height: '100%', borderTopLeftRadius: 28, borderBottomLeftRadius: 28, paddingRight: edges.right }
              : { borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '90%' },
          ]}
        >
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ padding: PAD, paddingTop: 16, paddingBottom: PAD + edges.bottom, gap: 20 }}
          >
            <View style={s.bar}>
              <T v="place" accessibilityRole="header" style={{ flexShrink: 1 }}>
                {p.title}
              </T>
              <View style={{ flexShrink: 0, maxWidth: '45%' }}>
                <Link label={p.close ?? text('done')} onPress={p.onClose} />
              </View>
            </View>
            {p.children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const fontFamily = 'Plus Jakarta Sans';

export const s = StyleSheet.create({
  page: { flexGrow: 1, paddingHorizontal: PAD, paddingTop: 8, paddingBottom: 18, gap: 18 },
  footer: { paddingHorizontal: PAD, paddingTop: 10, paddingBottom: 14, gap: 10 },
  title: { fontFamily, fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.7 },
  place: { fontFamily, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  heading: { fontFamily, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  body: { fontFamily, fontSize: 17, lineHeight: 25, fontWeight: '400' },
  soft: { fontFamily, fontSize: 15, lineHeight: 22, fontWeight: '400' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, flexShrink: 1 },
  linkText: { fontFamily, fontSize: 16, fontWeight: '600', flexShrink: 1 },
  button: {
    minHeight: 56,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 14,
    gap: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontFamily, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  small: { fontFamily, fontSize: 13, lineHeight: 17, textAlign: 'center' },
  notice: { borderStartWidth: 3, paddingStart: 14 },
  status: { borderRadius: 20, paddingVertical: 13, paddingHorizontal: 16, borderWidth: 3 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingVertical: 8, borderBottomWidth: 1 },
  choices: { flexDirection: 'row', borderRadius: 12, padding: 4 },
  thumb: { position: 'absolute', top: 0, bottom: 0, start: 0, borderRadius: 9 },
  choice: { flex: 1, minHeight: 48, padding: 6, alignItems: 'center', justifyContent: 'center' },
  choiceText: { fontFamily, fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
