import { ReactNode, useEffect, useState } from 'react';
import { ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useReader } from './RoomTools';

/** A tutto schermo i comandi spariscono dopo questo tempo senza tocchi. */
const CONTROLS_MS = 3500;

/** I comandi sopra un video a tutto schermo. `hold`: restano finché serve. */
export function useControls(hold = false) {
  const [shown, setShown] = useState(true);
  const [touches, setTouches] = useState(0);
  const reader = useReader();
  const stay = hold || reader;
  useEffect(() => {
    if (!shown || stay) return;
    const timer = setTimeout(() => setShown(false), CONTROLS_MS);
    return () => clearTimeout(timer);
  }, [shown, stay, touches]);
  return {
    visible: shown || stay,
    toggle: () => setShown(!shown),
    touch: () => {
      setShown(true);
      setTouches((n) => n + 1);
    },
  };
}

/** Fascia di comandi in alto o in basso, che svanisce quando non serve. */
export function Over(p: { at: 'top' | 'bottom'; controls: ReturnType<typeof useControls>; style?: ViewStyle; children: ReactNode }) {
  const { visible, touch } = p.controls;
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(visible ? 1 : 0, { duration: 220 }) }), [visible]);
  return (
    <Animated.View
      pointerEvents={visible ? 'box-none' : 'none'}
      onTouchStart={touch}
      style={[{ position: 'absolute', [p.at]: 0, left: 0, right: 0, backgroundColor: '#000000BF' }, p.style, fade]}
    >
      {p.children}
    </Animated.View>
  );
}
