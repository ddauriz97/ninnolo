import { memo, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { toDb } from '../core/noise';
import { LevelFeed } from '../feed';
import { t as text } from '../i18n';
import { forward, useTheme } from './kit';

const STEP = 7;
/** Quattro barre al secondo. */
const SPEED = STEP * 4;
/** Le barre nascono fuori dal bordo: così un ritardo della rete non si vede. */
const LEAD = SPEED * 0.9;
const HOURS = 12;

interface Bar {
  id: number;
  x: number;
  level: number;
}

/**
 * L'onda scorre a velocità costante sul thread della grafica, qualunque cosa stia facendo
 * il resto dell'app. JavaScript aggiunge solo barre nuove, oltre il bordo destro.
 */
export function LiveWave({
  feed,
  threshold,
  height = 120,
  overVideo,
}: {
  feed: LevelFeed;
  threshold?: number;
  height?: number;
  /** Sopra il video: barre chiare, gialle dove c'è rumore. */
  overVideo?: boolean;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const [bars, setBars] = useState<Bar[]>([]);
  const start = useRef(Date.now());
  const last = useRef({ id: 0, x: 0 });
  const recent = useRef<Bar[]>([]);
  const shift = useSharedValue(0);

  useEffect(() => {
    start.current = Date.now();
    shift.value = withTiming(-SPEED * 3600 * HOURS, {
      duration: 3600 * 1000 * HOURS,
      easing: Easing.linear,
      // È un indicatore, non una decorazione: resta anche con "riduci movimento".
      reduceMotion: ReduceMotion.Never,
    });
  }, []);

  useEffect(
    () =>
      feed.subscribe((levels) => {
        const passed = (SPEED * (Date.now() - start.current)) / 1000;
        const added = levels.map((level, i) => {
          const target = passed + LEAD + i * STEP;
          let x = last.current.x + STEP;
          // Piccole correzioni invisibili; dopo una pausa si riparte dal punto giusto.
          x = Math.abs(target - x) > STEP * 4 ? target : x + (target - x) * 0.08;
          last.current = { id: last.current.id + 1, x };
          return { id: last.current.id, x, level };
        });
        recent.current = [...recent.current.filter((b) => b.x > passed - width - STEP), ...added];
        // Con l'app non visibile Android mette da parte i disegni senza farli: in una notte riempirebbero la memoria.
        if (AppState.currentState !== 'background') setBars(recent.current);
      }),
    [feed, width],
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setBars(recent.current));
    return () => sub.remove();
  }, []);

  const way = forward();
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value * way }] }));
  return (
    <View
      accessible
      accessibilityLabel={text('wave')}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height, overflow: 'hidden' }}
    >
      <Animated.View style={[{ position: 'absolute', left: width, top: 0, bottom: 0, width: 1 }, moving]}>
        {bars.map((b) => {
          const loud = threshold === undefined ? b.level > 0 : toDb(b.level) >= threshold;
          return (
            <BarView
              key={b.id}
              x={b.x}
              level={b.level}
              room={height}
              color={overVideo ? (loud && threshold !== undefined ? t.accent : '#FFFFFFB0') : loud ? t.text : t.line}
            />
          );
        })}
      </Animated.View>
    </View>
  );
}

const BarView = memo(function BarView(p: { x: number; level: number; room: number; color: string }) {
  const { x, level, room, color } = p;
  const height = 4 + ((Math.max(-60, toDb(level)) + 60) / 60) * (room - 4);
  return (
    <View
      style={{
        position: 'absolute',
        left: x,
        top: (room - height) / 2,
        width: 4,
        height,
        borderRadius: 2,
        backgroundColor: color,
      }}
    />
  );
});
