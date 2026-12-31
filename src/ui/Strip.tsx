import { memo, useMemo } from 'react';
import { View } from 'react-native';
import { LogData, overview } from '../core/log';
import { noiseColor, useTheme } from './kit';

/** Tutta la notte in una riga: ogni barra è un pezzo di tempo, quelle piene hanno un rumore. */
export const Strip = memo(function Strip({ log, height = 52, bars = 66 }: { log: LogData; height?: number; bars?: number }) {
  const t = useTheme();
  const seconds = log.levels.length;
  // Durante l'ascolto si ridisegna ogni dieci secondi, non ogni secondo.
  const parts = useMemo(() => overview(log, bars), [log.id, Math.floor(seconds / 10), log.events.length, bars]);
  const last = Math.min(bars, seconds);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 1.5 }}
    >
      {parts.map((b, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            borderRadius: 1,
            height: i >= last ? 3 : Math.max(4, (b.noisy ? 0.45 + b.level * 0.55 : b.level * 0.6) * height),
            backgroundColor: i >= last ? t.fill : b.noisy ? noiseColor(t) : t.line,
          }}
        />
      ))}
    </View>
  );
});
