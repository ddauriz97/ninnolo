import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useEventListener } from 'expo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import { VideoView, useVideoPlayer } from 'expo-video';
import { LogData, NoiseEvent, Segment, segmentAt } from '../core/log';
import { t } from '../i18n';
import { isLocal, segmentFile } from '../recordings';
import { RUN_UP } from './Night';
import { Back, Bar, Bare, Button, Link, Progress, T, useWide } from './kit';
import { Timeline, TimelineHandle } from './Timeline';
import { Zoomable } from './Zoomable';
import { useBack } from './useBack';

/** Rivede una sessione, in corso o salvata, saltando da un rumore all'altro. */
export function Review(p: {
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
  const [aspect, setAspect] = useState(16 / 9);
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
    async (to: number, play: boolean) => {
      const mine = ++request.current;
      const now = latest.current;
      at.current = to;
      timeline.current?.scrollTo(to, true);
      setMessage(null);
      const local = (s: Segment) => isLocal(now.log.id, s);
      const s = segmentAt(now.log.segments, to, local);
      if (!s) {
        player.pause();
        setCurrent(null);
        setMessage(t('noFilmHere'));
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
          setMessage(t('filmGone'));
          return;
        }
      }
      try {
        await player.replaceAsync(segmentFile(now.log.id, s.id).uri);
        if (mine !== request.current) return;
        setCurrent(s);
        player.currentTime = Math.max(0, (to - s.start) / 1000);
        if (play) player.play();
      } catch {
        if (mine === request.current) setMessage(t('filmError'));
      }
    },
    [player],
  );

  useEffect(() => {
    go(p.startAt, true);
  }, []);
  useBack(p.onExit);

  useEventListener(player, 'videoTrackChange', ({ videoTrack: v }) => {
    if (v?.size.width && v.size.height) setAspect(v.size.width / v.size.height);
  });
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

  const wide = useWide();
  const edges = useSafeAreaInsets();
  return (
    <Bare>
      <View style={{ flex: 1 }}>
        {current?.video ? (
          <Zoomable free aspect={aspect} mapTop={edges.top + 64}>
            <VideoView player={player} nativeControls={false} contentFit="contain" style={{ flex: 1 }} />
          </Zoomable>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
            <T style={{ textAlign: 'center' }}>
              {!loading
                ? (message ?? (current ? t('transmitAudio') : ''))
                : p.progress
                  ? t('fetchingAt', { percent: Math.round(p.progress * 100) })
                  : t('fetching')}
            </T>
            {loading && !!p.progress && (
              <View style={{ width: 220 }}>
                <Progress value={p.progress} />
              </View>
            )}
          </View>
        )}
        <View style={{ position: 'absolute', left: edges.left + 22, right: edges.right + 22, top: edges.top + 6 }}>
          <Bar>
            <Back label={p.exitLabel} onPress={p.onExit} />
            {current && <Link label={t('share')} onPress={() => share().catch(() => {})} />}
          </Bar>
        </View>
      </View>
      <View
        style={{
          paddingLeft: edges.left + 22,
          paddingRight: edges.right + 22,
          paddingTop: 10,
          paddingBottom: edges.bottom + 14,
          gap: 14,
          ...(wide && { flexDirection: 'row' as const, alignItems: 'center' as const }),
        }}
      >
        <View style={wide && { flex: 1 }}>
          <Timeline ref={timeline} log={log} startAt={p.startAt} onPick={(to) => go(to, true)} onEvent={onEvent} />
        </View>
        <View style={[{ flexDirection: 'row', gap: 8 }, wide && { width: 380 }]}>
          <Button
            grow
            plain
            label={t('previous')}
            disabled={!events.length}
            onPress={() => jump(before.find((e) => e.start - RUN_UP < at.current - 2000))}
          />
          <Button
            grow
            label={playing ? t('pause') : t('play')}
            disabled={!current}
            onPress={() => (playing ? player.pause() : player.play())}
          />
          <Button
            grow
            plain
            label={t('next')}
            disabled={!events.length}
            onPress={() => jump(events.find((e) => e.start - RUN_UP > at.current + 500))}
          />
        </View>
      </View>
    </Bare>
  );
}
