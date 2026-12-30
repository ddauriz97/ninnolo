import { ReactNode, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const MAX = 5;

/** Pizzica per ingrandire, trascina per spostarti, due tocchi per tornare intero. */
export function Zoomable({ children, onTap }: { children: ReactNode; onTap?: () => void }) {
  const [size, setSize] = useState({ w: 1, h: 1 });
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const from = useSharedValue({ scale: 1, x: 0, y: 0, fx: 0, fy: 0 });

  const { w, h } = size;
  const place = (s: number, nx: number, ny: number) => {
    'worklet';
    const mx = ((s - 1) * w) / 2;
    const my = ((s - 1) * h) / 2;
    scale.value = s;
    x.value = Math.max(-mx, Math.min(mx, nx));
    y.value = Math.max(-my, Math.min(my, ny));
  };

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      from.value = { scale: scale.value, x: x.value, y: y.value, fx: e.focalX - w / 2, fy: e.focalY - h / 2 };
    })
    .onUpdate((e) => {
      const f = from.value;
      const s = Math.max(1, Math.min(MAX, f.scale * e.scale));
      // Il punto sotto le dita resta fermo.
      const k = s / f.scale;
      place(s, f.fx - (f.fx - f.x) * k, f.fy - (f.fy - f.y) * k);
    });
  const pan = Gesture.Pan()
    .averageTouches(true)
    .minDistance(6)
    .onStart(() => {
      from.value = { ...from.value, x: x.value, y: y.value };
    })
    .onUpdate((e) => {
      if (e.numberOfPointers > 1) return;
      place(scale.value, from.value.x + e.translationX, from.value.y + e.translationY);
    });
  const reset = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const big = scale.value > 1.05;
      scale.value = withTiming(big ? 1 : 2.5);
      x.value = withTiming(0);
      y.value = withTiming(0);
    });
  const tap = Gesture.Tap()
    .enabled(!!onTap)
    .runOnJS(true)
    .onEnd(() => onTap?.());

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(reset, tap))}>
      <View
        style={{ flex: 1, overflow: 'hidden', backgroundColor: '#000' }}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}
