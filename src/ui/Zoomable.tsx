import { ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from './kit';

const MAX = 6;
const DOUBLE = 2.5;
/** All'inizio si vede almeno questa parte dell'immagine, anche in uno spazio stretto e alto. */
const SEEN = 0.6;
const MAP = 96;

/**
 * Due tocchi ingrandiscono dove si tocca, due dita ingrandiscono a piacere, un dito sposta.
 * L'immagine riempie lo spazio: quello che avanza ai lati si raggiunge trascinando, e
 * stringendo le dita si vede tutta. Mentre ci si muove, un riquadro mostra dove si è.
 */
export function Zoomable({
  children,
  aspect = 16 / 9,
  onTap,
  onZoom,
  free,
  fill,
  mapTop = 12,
}: {
  children: ReactNode;
  /** Larghezza ÷ altezza dell'immagine. */
  aspect?: number;
  onTap?: () => void;
  /** Vero quando è ingrandita: chi la contiene smette di scorrere. */
  onZoom?: (on: boolean) => void;
  /** Si sposta anche senza ingrandire: a tutto schermo, dove non c'è una pagina da scorrere. */
  free?: boolean;
  /** Riempie sempre lo spazio, anche se così si vede solo la parte centrale. */
  fill?: boolean;
  mapTop?: number;
}) {
  const t = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoomed, setZoomed] = useState(false);
  const { w, h } = size;
  // Grandezza a cui l'immagine copre tutto lo spazio.
  const cw = Math.max(w, h * aspect);
  const ch = cw / aspect;
  /** Quanto si può stringere: fino a vederla intera. */
  const least = w ? Math.min(w / cw, h / ch) : 1;

  const start = w && !fill ? Math.max(least, Math.min(1, w / (SEEN * cw), h / (SEEN * ch))) : 1;

  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const from = useSharedValue({ scale: 1, x: 0, y: 0, fx: 0, fy: 0 });
  const touched = useSharedValue(0);

  const limits = (s: number) => {
    'worklet';
    return { mx: Math.max(0, (s * cw - w) / 2), my: Math.max(0, (s * ch - h) / 2) };
  };
  const place = (s: number, nx: number, ny: number, animated: boolean) => {
    'worklet';
    const { mx, my } = limits(s);
    const tx = Math.max(-mx, Math.min(mx, nx));
    const ty = Math.max(-my, Math.min(my, ny));
    scale.value = animated ? withTiming(s) : s;
    x.value = animated ? withTiming(tx) : tx;
    y.value = animated ? withTiming(ty) : ty;
  };
  const showMap = () => {
    'worklet';
    touched.value = 1;
  };
  const hideMap = () => {
    'worklet';
    touched.value = withDelay(1400, withTiming(0));
  };

  useEffect(() => {
    // Girando il telefono i vecchi spostamenti non valgono più.
    scale.value = start;
    x.value = 0;
    y.value = 0;
  }, [w, h, aspect]);
  useAnimatedReaction(
    () => scale.value > start * 1.03,
    (now, before) => {
      if (now !== before) runOnJS(setZoomed)(now);
    },
    [start],
  );
  useEffect(() => onZoom?.(zoomed), [zoomed]);

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      from.value = { scale: scale.value, x: x.value, y: y.value, fx: e.focalX - w / 2, fy: e.focalY - h / 2 };
      showMap();
    })
    .onUpdate((e) => {
      const f = from.value;
      const s = Math.max(least, Math.min(MAX, f.scale * e.scale));
      // Il punto sotto le dita resta fermo.
      const k = s / f.scale;
      place(s, f.fx - (f.fx - f.x) * k, f.fy - (f.fy - f.y) * k, false);
    })
    .onFinalize(hideMap);
  const pan = Gesture.Pan()
    .enabled(!!free || zoomed)
    .averageTouches(true)
    .minDistance(6)
    .onStart(() => {
      from.value = { ...from.value, x: x.value, y: y.value };
      showMap();
    })
    .onUpdate((e) => {
      if (e.numberOfPointers > 1) return;
      place(scale.value, from.value.x + e.translationX, from.value.y + e.translationY, false);
    })
    .onFinalize(hideMap);
  const double = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      const s = scale.value > start * 1.05 ? start : Math.max(1, start * DOUBLE);
      const k = s / scale.value;
      const fx = e.x - w / 2;
      const fy = e.y - h / 2;
      showMap();
      hideMap();
      if (s === start) place(s, x.value * k, y.value * k, true);
      else place(s, fx - (fx - x.value) * k, fy - (fy - y.value) * k, true);
    });
  const tap = Gesture.Tap()
    .enabled(!!onTap)
    .runOnJS(true)
    .onEnd(() => onTap?.());

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));
  const mapH = MAP / aspect;
  const map = useAnimatedStyle(() => ({ opacity: touched.value }));
  const view = useAnimatedStyle(() => {
    const k = MAP / (cw * scale.value || 1);
    const vw = Math.min(MAP, w * k);
    const vh = Math.min(mapH, h * k);
    return {
      width: vw,
      height: vh,
      left: Math.max(0, Math.min(MAP - vw, (MAP - vw) / 2 - x.value * k)),
      top: Math.max(0, Math.min(mapH - vh, (mapH - vh) / 2 - y.value * k)),
    };
  });
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(double, tap))}>
      <View
        style={{ flex: 1, overflow: 'hidden', backgroundColor: '#000' }}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        {w > 0 && (
          <Animated.View
            style={[{ position: 'absolute', left: (w - cw) / 2, top: (h - ch) / 2, width: cw, height: ch }, style]}
          >
            {children}
          </Animated.View>
        )}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              direction: 'ltr',
              right: 14,
              top: mapTop,
              width: MAP + 4,
              height: mapH + 4,
              borderRadius: 6,
              borderWidth: 2,
              borderColor: '#FFFFFF',
              backgroundColor: '#000000A0',
            },
            map,
          ]}
        >
          <Animated.View style={[{ position: 'absolute', borderWidth: 2, borderRadius: 3, borderColor: t.accent }, view]} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
