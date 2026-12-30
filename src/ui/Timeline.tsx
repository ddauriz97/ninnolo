import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { FlatList, NativeScrollEvent, NativeSyntheticEvent, Pressable, View } from 'react-native';
import { LogData, NoiseEvent, slotLevel } from '../core/log';
import { clock, t as text } from '../i18n';
import { T, forward, useTheme } from './kit';

const MINUTE = 60;
/** Punti per secondo. */
const PX = 2.5;
const CHUNK = MINUTE * PX;
const FLAGS = 30;
const WAVE = 56;

export interface TimelineHandle {
  /** Millisecondi dall'inizio della sessione. */
  scrollTo(t: number, animated: boolean): void;
}

/**
 * Cronologia da scorrere: la linea fissa indica l'istante scelto. Sopra l'onda ci
 * sono i segni dei rumori, sotto una riga dove esiste un filmato.
 */
export const Timeline = forwardRef<
  TimelineHandle,
  {
    log: LogData;
    /** Istante su cui si apre; senza, l'ultimo secondo. */
    startAt?: number;
    /** Resta agganciata all'ultimo secondo finché non la si sposta. */
    follow?: boolean;
    onPick: (t: number) => void;
    onEvent: (e: NoiseEvent) => void;
  }
>(function Timeline({ log, startAt, follow, onPick, onEvent }, ref) {
  const t = useTheme();
  const list = useRef<FlatList<number>>(null);
  const [width, setWidth] = useState(0);
  const opening = useRef(Math.min(log.levels.length, (startAt ?? Infinity) / 1000)).current;
  const [at, setAt] = useState(opening * 1000);
  const dragging = useRef(false);
  const atEnd = useRef(true);
  // Fissa: se cambiasse a ogni secondo riporterebbe la vista alla fine.
  // Nelle lingue da destra a sinistra il tempo scorre al contrario, e la fine è allo zero.
  const mirrored = forward() < 0;
  const first = useRef({ x: (mirrored ? log.levels.length - opening : opening) * PX, y: 0 });
  const seconds = log.levels.length;
  // In diretta conta il passato: la linea sta a destra, non al centro.
  const line = follow ? width - 28 : width / 2;
  const chunks = useMemo(
    () => Array.from({ length: Math.max(1, Math.ceil(seconds / MINUTE)) }, (_, i) => i),
    [Math.ceil(seconds / MINUTE)],
  );

  /** Dove deve stare la linea, finché non la sposta un dito. */
  const target = useRef<number | null>(follow ? null : opening * 1000);
  // Prima di essere misurata la lista ignora gli spostamenti: appena pronta si rimette a posto.
  const place = () => {
    if (target.current === null || dragging.current) return;
    list.current?.scrollToOffset({ offset: (target.current / 1000) * PX, animated: false });
  };

  useImperativeHandle(ref, () => ({
    scrollTo(ms, animated) {
      if (dragging.current) return;
      atEnd.current = false;
      target.current = ms;
      list.current?.scrollToOffset({ offset: (ms / 1000) * PX, animated });
    },
  }));

  useEffect(() => {
    if (follow && atEnd.current && !dragging.current && width) {
      list.current?.scrollToOffset({ offset: seconds * PX, animated: false });
    }
  }, [seconds, width, follow]);

  const timeOf = ({ nativeEvent: n }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = mirrored ? n.contentSize.width - n.layoutMeasurement.width - n.contentOffset.x : n.contentOffset.x;
    return Math.max(0, Math.min(seconds, x / PX)) * 1000;
  };
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!dragging.current) return;
    dragging.current = false;
    const ms = timeOf(e);
    atEnd.current = ms > seconds * 1000 - 3000;
    onPick(ms);
  };

  const render = useCallback(
    ({ item }: { item: number }) => {
      const from = item * MINUTE;
      const inside = (x: { start: number; end: number }) =>
        x.end / 1000 >= from && x.start / 1000 < from + MINUTE;
      return (
        <Minute
          index={item}
          label={clock(log.startedAt + from * 1000)}
          levels={log.levels.slice(from, from + MINUTE)}
          events={log.events.filter(inside)}
          films={log.segments.filter(inside).map((s) => `${s.start}-${s.end}`).join()}
          onEvent={onEvent}
        />
      );
    },
    [log, onEvent],
  );

  return (
    <View style={{ gap: 8 }}>
      <T v="heading" style={{ textAlign: follow ? 'right' : 'center', fontVariant: ['tabular-nums'] }}>
        {follow && atEnd.current ? text('now') : clock(log.startedAt + at, true)}
      </T>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: FLAGS + WAVE + 34 }}>
        {width > 0 && (
          <FlatList
            ref={list}
            horizontal
            data={chunks}
            extraData={log}
            keyExtractor={String}
            renderItem={render}
            getItemLayout={(_, i) => ({ index: i, length: CHUNK, offset: line + i * CHUNK })}
            // L'ultimo minuto può essere incompleto: non si scorre oltre l'ultimo secondo.
            contentContainerStyle={{
              paddingLeft: line,
              paddingRight: Math.max(0, width - line - (chunks.length * MINUTE - seconds) * PX),
            }}
            contentOffset={first.current}
            // Disegna subito i minuti intorno all'apertura: da solo partirebbe dal primo.
            initialScrollIndex={Math.max(0, Math.floor(opening / MINUTE) - 2)}
            initialNumToRender={6}
            windowSize={5}
            showsHorizontalScrollIndicator={false}
            onLayout={place}
            onContentSizeChange={place}
            scrollEventThrottle={32}
            decelerationRate="fast"
            onScroll={(e) => setAt(timeOf(e))}
            onScrollBeginDrag={() => {
              dragging.current = true;
              target.current = null;
              atEnd.current = false;
            }}
            onScrollEndDrag={(e) => {
              // Se parte lo slancio, si aspetta che finisca.
              if (Math.abs(e.nativeEvent.velocity?.x ?? 0) < 0.05) settle(e);
            }}
            onMomentumScrollEnd={settle}
          />
        )}
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: line - 1, top: 0, height: FLAGS + WAVE + 8, width: 2, backgroundColor: t.text }}
        />
      </View>
    </View>
  );
});

const Minute = memo(
  function Minute(p: {
    index: number;
    label: string;
    levels: string;
    events: NoiseEvent[];
    films: string;
    onEvent: (e: NoiseEvent) => void;
  }) {
    const t = useTheme();
    const from = p.index * MINUTE;
    const clip = (ms: number) => Math.max(0, Math.min(CHUNK, (ms / 1000 - from) * PX));
    const noisy = (second: number) =>
      p.events.some((e) => second + 1 >= e.start / 1000 && second <= e.end / 1000);
    return (
      <View style={{ width: CHUNK, height: FLAGS + WAVE + 34 }}>
        {Array.from({ length: Math.ceil(p.levels.length / 2) }, (_, i) => {
          const level = Math.max(slotLevel(p.levels, i * 2), slotLevel(p.levels, i * 2 + 1));
          const height = 3 + level * (WAVE - 3);
          return (
            <View
              key={i}
              style={{
                position: 'absolute',
                left: i * 2 * PX + 1,
                top: FLAGS + (WAVE - height) / 2,
                width: 3,
                height,
                borderRadius: 1.5,
                backgroundColor: noisy(from + i * 2) ? t.text : t.line,
              }}
            />
          );
        })}
        {p.films.split(',').map((f) => {
          const [a, b] = f.split('-').map(Number) as [number, number];
          return f ? (
            <View
              key={f}
              style={{
                position: 'absolute',
                left: clip(a),
                width: Math.max(1, clip(b) - clip(a)),
                top: FLAGS + WAVE + 6,
                height: 2,
                backgroundColor: t.soft,
              }}
            />
          ) : null;
        })}
        <T v="soft" style={{ position: 'absolute', left: 0, top: FLAGS + WAVE + 11, fontSize: 13, lineHeight: 18 }}>
          {p.label}
        </T>
        {/* Il segno sta solo nel minuto in cui il rumore comincia. */}
        {p.events
          .filter((e) => e.start / 1000 >= from)
          .map((e) => (
            <Pressable
              key={e.id}
              accessibilityRole="button"
              accessibilityLabel={text('noiseMark', { time: p.label })}
              onPress={() => p.onEvent(e)}
              hitSlop={{ top: 8, bottom: WAVE }}
              style={{ position: 'absolute', left: clip(e.start) - 18, top: 0, width: 36, height: FLAGS, alignItems: 'center' }}
            >
              <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: t.text }} />
              <View style={{ width: 2, height: FLAGS - 16, backgroundColor: t.text }} />
            </Pressable>
          ))}
      </View>
    );
  },
  (a, b) =>
    a.levels === b.levels &&
    a.films === b.films &&
    a.onEvent === b.onEvent &&
    a.events.length === b.events.length &&
    a.events.every((e, i) => e.id === b.events[i]!.id && e.end === b.events[i]!.end),
);
