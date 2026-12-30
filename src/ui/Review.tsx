import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useEventListener } from 'expo';
import * as Sharing from 'expo-sharing';
import { VideoView, useVideoPlayer } from 'expo-video';
import { LogData, NoiseEvent, Segment, segmentAt } from '../core/log';
import { isLocal, segmentFile } from '../recordings';
import { Button, Screen, T } from './kit';
import { Timeline, TimelineHandle, clock } from './Timeline';
import { Zoomable } from './Zoomable';
import { useBack } from './useBack';

/** Quanto prima del rumore comincia la riproduzione. */
const RUN_UP = 5000;

/** Rivede una sessione, in corso o salvata, saltando da un rumore all'altro. */
export function Review(p: {
  title: string;
  log: LogData;
  startAt: number;
  /** Solo con il monitor attivo: prende il filmato dal telefono del bimbo. */
  fetch?: (s: Segment) => Promise<boolean>;
  progress?: number | null;
  onExit: () => void;
  exitLabel: string;
}) {
  const { log } = p;
  const timeline = useRef<TimelineHandle>(null);
  const [current, setCurrent] = useState<Segment | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const at = useRef(p.startAt);
  /** Cambia a ogni richiesta: una copia arrivata tardi non fa partire il filmato sbagliato. */
  const request = useRef(0);
  const latest = useRef(p);
  latest.current = p;

  const player = useVideoPlayer(null, (x) => {
    x.timeUpdateEventInterval = 0.25;
    x.audioMixingMode = 'mixWithOthers';
  });

  const go = useCallback(
    async (t: number, play: boolean) => {
      const mine = ++request.current;
      const now = latest.current;
      at.current = t;
      timeline.current?.scrollTo(t, true);
      setMessage(null);
      const local = (s: Segment) => isLocal(now.log.id, s);
      const s = segmentAt(now.log.segments, t, local);
      if (!s) {
        player.pause();
        setCurrent(null);
        setMessage('Qui non c’è un filmato. Scorri dove vedi la linea sotto l’onda.');
        return;
      }
      if (!local(s)) {
        player.pause();
        setCurrent(null);
        setLoading(true);
        const ok = now.fetch ? await now.fetch(s) : false;
        if (mine !== request.current) return;
        setLoading(false);
        if (!ok) {
          setMessage('Questo filmato non è più disponibile sul telefono del bimbo.');
          return;
        }
      }
      try {
        await player.replaceAsync(segmentFile(now.log.id, s.id).uri);
        if (mine !== request.current) return;
        setCurrent(s);
        player.currentTime = Math.max(0, (t - s.start) / 1000);
        if (play) player.play();
      } catch {
        if (mine === request.current) setMessage('Non riesco ad aprire questo filmato.');
      }
    },
    [player],
  );

  useEffect(() => {
    go(p.startAt, true);
  }, []);
  useBack(p.onExit);

  useEventListener(player, 'playingChange', (e) => setPlaying(e.isPlaying));
  useEventListener(player, 'timeUpdate', (e) => {
    if (!current || !player.playing) return;
    at.current = current.start + e.currentTime * 1000;
    timeline.current?.scrollTo(at.current, false);
  });
  useEventListener(player, 'playToEnd', () => {
    // La registrazione continua è in più file: si passa al successivo da soli.
    const next = current && log.segments.find((s) => s.kind === current.kind && Math.abs(s.start - current.end) < 3000 && s.id !== current.id && s.end > current.end);
    if (next) go(next.start + 100, true);
  });

  const events = log.events;
  const before = useMemo(() => [...events].reverse(), [events]);
  const jump = (e: NoiseEvent | undefined) => e && go(Math.max(0, e.start - RUN_UP), true);
  const onEvent = useCallback((e: NoiseEvent) => void jump(e), [go]);
  const share = async () => {
    if (current) await Sharing.shareAsync(segmentFile(log.id, current.id).uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' });
  };

  return (
    <Screen fixed>
      <View style={{ flex: 1, padding: 24, gap: 20 }}>
        <T v="title">{p.title}</T>
        <View style={{ flex: 1, minHeight: 160, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
          {current?.video ? (
            <Zoomable>
              <VideoView player={player} nativeControls={false} contentFit="contain" style={{ flex: 1 }} />
            </Zoomable>
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
              <T style={{ color: '#FFFFFF', textAlign: 'center' }}>
                {loading
                  ? `Lo prendo dal telefono del bimbo${p.progress ? `, ${Math.round(p.progress * 100)}%` : ''}`
                  : (message ?? (current ? 'Solo audio' : ''))}
              </T>
            </View>
          )}
        </View>
        <Timeline ref={timeline} log={log} onPick={(t) => go(t, true)} onEvent={onEvent} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            grow
            plain
            label="Rumore prima"
            disabled={!events.length}
            onPress={() => jump(before.find((e) => e.start - RUN_UP < at.current - 2000))}
          />
          <Button
            grow
            label={playing ? 'Pausa' : 'Riproduci'}
            disabled={!current}
            onPress={() => (playing ? player.pause() : player.play())}
          />
          <Button
            grow
            plain
            label="Rumore dopo"
            disabled={!events.length}
            onPress={() => jump(events.find((e) => e.start - RUN_UP > at.current + 500))}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button grow plain label="Condividi" disabled={!current} onPress={() => share().catch(() => {})} />
          <Button grow plain label={p.exitLabel} onPress={p.onExit} />
        </View>
      </View>
    </Screen>
  );
}

export const sessionTitle = (log: LogData) =>
  `${new Date(log.startedAt).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}, ${clock(log.startedAt)}`;
