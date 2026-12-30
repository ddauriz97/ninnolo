import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Pressable, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { MediaStream, RTCView } from 'react-native-webrtc';
import { ParentControls, ParentView, startParent } from '../parentMonitor';
import { NoiseEvent } from '../core/log';
import { THRESHOLD_DB } from '../core/noise';
import { LevelFeed } from '../feed';
import { clock, t } from '../i18n';
import { setSetting, useSettings } from '../settings';
import { LiveWave } from './LiveWave';
import { Review } from './Review';
import { recordHint, recordOptions } from './SettingsScreen';
import { Timeline } from './Timeline';
import { ZoomChoice } from './ZoomChoice';
import { Zoomable } from './Zoomable';
import { useBack } from './useBack';
import { Button, Choice, Notice, Screen, T } from './kit';

function Awake() {
  useKeepAwake();
  return null;
}

/** L'immagine si vede solo se è in diretta: mai un fotogramma vecchio. */
function Video({ track, state, full }: { track: any; state: ParentView['video']; full?: boolean }) {
  const stream = useMemo(() => new MediaStream([track]), [track]);
  useEffect(() => () => stream.release(false), [stream]);
  return (
    <View pointerEvents="none" style={{ flex: 1, backgroundColor: '#000' }}>
      <RTCView
        streamURL={stream.toURL()}
        objectFit={full ? 'contain' : 'cover'}
        style={{ flex: 1 }}
      />
      {state !== 'live' && (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            padding: 20,
            // Coperta nera e non trasparenza: su Android il video ignora l'opacità.
            backgroundColor: '#000',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <T style={{ color: '#FFFFFF', textAlign: 'center' }}>
            {state === 'frozen' ? t('videoFrozen') : t('videoComing')}
          </T>
        </View>
      )}
    </View>
  );
}

function headline(v: ParentView | null): { text: string; detail: string; bad?: boolean } {
  switch (v?.state) {
    case 'live':
      return { text: t('listening'), detail: t('listeningHint') };
    case 'lost':
      return { text: t('lost'), detail: t('lostHint'), bad: true };
    case 'micDead':
      return { text: t('micDead'), detail: t('micDeadHint'), bad: true };
    case 'stopped':
      return { text: t('stopped'), detail: t('stoppedHint'), bad: true };
    case 'full':
      return { text: t('full'), detail: t('fullHint') };
    default:
      return { text: t('connecting'), detail: t('connectingHint') };
  }
}

export function ParentScreen({ code, onExit }: { code: string; onExit: () => void }) {
  const [view, setView] = useState<ParentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [silenced, setSilenced] = useState(false);
  const [reviewAt, setReviewAt] = useState<number | null>(null);
  const picked = useRef<number | null>(null);
  const { notify, sensitivity } = useSettings();
  const feed = useMemo(() => new LevelFeed(), []);
  const controls = useRef<ParentControls | null>(null);
  const reviewing = reviewAt !== null;

  useEffect(() => {
    let gone = false;
    startParent(code, feed, (v) => AppState.currentState === 'active' && !gone && setView(v))
      .then((c) => {
        if (gone) c.stop();
        else controls.current = c;
      })
      .catch((e) => !gone && setError(String(e?.message ?? e)));
    return () => {
      gone = true;
      controls.current?.stop();
      controls.current = null;
    };
  }, [code]);

  useEffect(() => {
    // Senza audio, o mentre si rivede un filmato, un rumore fa sempre vibrare: altrimenti non avviserebbe più nulla.
    controls.current?.setMuted(silenced || reviewing || notify === 'buzz');
    controls.current?.setVibrate(silenced || reviewing || notify !== 'audio');
    controls.current?.setSensitivity(sensitivity);
  }, [notify, sensitivity, silenced, reviewing, !!view]);

  const confirmExit = () => {
    if (!view?.everLive) return onExit();
    Alert.alert(t('askStopListening'), undefined, [
      { text: t('keepOn'), style: 'cancel' },
      { text: t('quit'), style: 'destructive', onPress: onExit },
    ]);
  };
  useBack(() => (reviewing ? setReviewAt(null) : full ? setFull(false) : confirmExit()));

  const h = headline(view);
  const live = view?.state === 'live';
  // Il rosso solo se prima si sentiva: durante il primo collegamento non c'è allarme.
  const bad = !!h.bad && !!view?.everLive;
  const battery = view && view.battery >= 0 ? Math.round(view.battery * 100) : null;
  const vibrates = notify !== 'audio' || silenced;
  const threshold = vibrates ? THRESHOLD_DB[sensitivity] : undefined;
  const mute = notify !== 'buzz' && (
    <Button label={silenced ? t('unmute') : t('mute')} plain={!silenced} onPress={() => setSilenced(!silenced)} />
  );
  const showVideo = live && !!view.videoTrack && view.video !== 'off' && view.video !== 'paused';
  const log = view?.log;
  const onEvent = useCallback((e: NoiseEvent) => setReviewAt(Math.max(0, e.start - 5000)), []);
  const onPick = useCallback((at: number) => {
    picked.current = at;
  }, []);

  useEffect(() => {
    // Se il collegamento cade si torna da soli alla schermata rossa.
    if (bad) {
      setFull(false);
      setReviewAt(null);
    }
  }, [bad]);

  if (reviewing && log && !bad) {
    return (
      <Review
        title={t('timeline')}
        log={log}
        startAt={reviewAt}
        fetch={(x) => controls.current?.fetch(x) ?? Promise.resolve(false)}
        progress={view.download?.fraction}
        exitLabel={t('backToLive')}
        onExit={() => setReviewAt(null)}
      />
    );
  }

  if (full && showVideo) {
    return (
      <Screen fixed black>
        <Awake />
        <Zoomable>
          <Video track={view.videoTrack} state={view.video} full />
        </Zoomable>
        <View style={{ backgroundColor: '#000', padding: 24, gap: 20 }}>
          <LiveWave feed={feed} threshold={threshold} />
          <ZoomChoice value={view.zoom} onChange={(z) => controls.current?.setZoom(z)} />
          {mute}
          <Button label={t('shrink')} plain onPress={() => setFull(false)} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen alarm={bad}>
      {!view?.everLive && <Awake />}
      <View accessibilityLiveRegion="assertive" style={{ gap: 8 }}>
        <T v="title">{h.text}</T>
        <T>{h.detail}</T>
      </View>
      {error && <Notice>{error}</Notice>}

      {view?.alarm && <Button label={t('snooze')} onPress={() => controls.current?.snooze()} />}

      {view && !view.everLive && view.waitingMs > 12000 && (
        <Notice>{t('notFound')}</Notice>
      )}

      {showVideo && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('enlarge')}
          onPress={() => setFull(true)}
          style={{ aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden' }}
        >
          <Video track={view.videoTrack} state={view.video} />
        </Pressable>
      )}
      {live && view.video === 'paused' && (
        <Notice>{t('videoPaused')}</Notice>
      )}

      {view?.everLive && !bad && <LiveWave feed={feed} threshold={threshold} />}
      {live && mute && (
        <View style={{ gap: 12 }}>
          {mute}
          {silenced && <Notice>{t('mutedHint')}</Notice>}
        </View>
      )}
      {live && view.micSilent && (
        <Notice>{t('micSilent')}</Notice>
      )}
      {live && view.lowVolume && (
        <Notice>{t('lowVolume')}</Notice>
      )}
      {live && battery !== null && battery <= 15 && !view.charging && (
        <Notice>{t('lowBattery', { battery })}</Notice>
      )}
      {live && view.record === 'space' && (
        <Notice>{t('storageFullBaby')}</Notice>
      )}

      {log && log.levels.length > 2 && !bad && (
        <View style={{ gap: 12 }}>
          <Timeline log={log} follow onPick={onPick} onEvent={onEvent} />
          {log.segments.length > 0 && (
            <Button
              plain
              label={t('reviewFromHere')}
              onPress={() => {
                const last = log.segments[log.segments.length - 1]!;
                setReviewAt(picked.current ?? last.start);
              }}
            />
          )}
        </View>
      )}

      {!bad && (
        <>
          <Choice
            label={t('alertWith')}
            value={notify}
            onChange={(m) => {
              if (m === 'buzz') setSilenced(false);
              setSetting('notify', m);
            }}
            options={[
              { value: 'both', label: t('alertBoth') },
              { value: 'audio', label: t('alertAudio') },
              { value: 'buzz', label: t('alertBuzz') },
            ]}
          />
          <Choice
            label={vibrates ? t('buzzAndMark') : t('markNoises')}
            value={sensitivity}
            onChange={(v) => setSetting('sensitivity', v)}
            options={[
              { value: 'alta', label: t('noiseSoft') },
              { value: 'media', label: t('noiseMedium') },
              { value: 'bassa', label: t('noiseLoud') },
            ]}
          />
          {live && view.record === 'unable' && (
            <T v="soft">{t('cannotRecordBaby')}</T>
          )}
          {live && view.record !== 'space' && view.record !== 'unable' && (
            <Choice
              label={t('record')}
              hint={recordHint(view.record)}
              value={view.record}
              onChange={(m) => controls.current?.setRecord(m)}
              options={recordOptions()}
            />
          )}
        </>
      )}

      <View style={{ marginTop: 'auto', gap: 20 }}>
        {(battery !== null || view?.lastLoss) && (
          <View>
            {battery !== null && (
              <T v="soft">{t(view?.charging ? 'batteryCharging' : 'battery', { battery })}</T>
            )}
            {view?.lastLoss && (
              <T v="soft">
                {t('lastLoss', { time: clock(view.lastLoss.at), seconds: view.lastLoss.seconds })}
              </T>
            )}
          </View>
        )}
        <Button label={t('stopListening')} plain onPress={confirmExit} />
      </View>
    </Screen>
  );
}
