import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Pressable, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { MediaStream, RTCView } from 'react-native-webrtc';
import { ParentControls, ParentView, startParent } from '../parentMonitor';
import { NoiseEvent } from '../core/log';
import { THRESHOLD_DB } from '../core/noise';
import { LevelFeed } from '../feed';
import { setSetting, useSettings } from '../settings';
import { LiveWave } from './LiveWave';
import { Review } from './Review';
import { RECORD_HINT, RECORD_OPTIONS } from './SettingsScreen';
import { Timeline, clock } from './Timeline';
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
            {state === 'frozen' ? 'Video fermo. L’audio continua.' : 'Il video sta arrivando…'}
          </T>
        </View>
      )}
    </View>
  );
}

function headline(v: ParentView | null): { text: string; detail: string; bad?: boolean } {
  switch (v?.state) {
    case 'live':
      return { text: 'In ascolto', detail: 'Puoi bloccare lo schermo.' };
    case 'lost':
      return {
        text: 'Collegamento perso',
        detail: 'Mi sto ricollegando. Intanto vai a controllare il bimbo.',
        bad: true,
      };
    case 'micDead':
      return {
        text: 'Microfono fermo',
        detail: 'Il telefono del bimbo risponde, ma il suo microfono no. Controlla se c’è una chiamata in corso.',
        bad: true,
      };
    case 'stopped':
      return {
        text: 'Monitor fermato',
        detail: 'Qualcuno ha fermato l’app sul telefono del bimbo.',
        bad: true,
      };
    case 'full':
      return {
        text: 'Posti esauriti',
        detail: 'Ci sono già 4 telefoni in ascolto. Fermane uno.'
      };
    default:
      return { text: 'Mi collego…', detail: 'Non sei ancora in ascolto.' };
  }
}

export function ParentScreen({ code, onExit }: { code: string; onExit: () => void }) {
  const [view, setView] = useState<ParentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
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
    // Mentre si rivede un filmato la diretta tace, ma un rumore fa sempre vibrare.
    controls.current?.setMuted(reviewing || notify === 'buzz');
    controls.current?.setVibrate(reviewing || notify !== 'audio');
    controls.current?.setSensitivity(sensitivity);
  }, [notify, sensitivity, reviewing, !!view]);

  const confirmExit = () => {
    if (!view?.everLive) return onExit();
    Alert.alert('Smettere di ascoltare?', undefined, [
      { text: 'Continua', style: 'cancel' },
      { text: 'Smetti', style: 'destructive', onPress: onExit },
    ]);
  };
  useBack(() => (reviewing ? setReviewAt(null) : full ? setFull(false) : confirmExit()));

  const h = headline(view);
  const live = view?.state === 'live';
  // Il rosso solo se prima si sentiva: durante il primo collegamento non c'è allarme.
  const bad = !!h.bad && !!view?.everLive;
  const battery = view && view.battery >= 0 ? Math.round(view.battery * 100) : null;
  const threshold = notify === 'audio' ? undefined : THRESHOLD_DB[sensitivity];
  const showVideo = live && !!view.videoTrack && view.video !== 'off' && view.video !== 'paused';
  const log = view?.log;
  const onEvent = useCallback((e: NoiseEvent) => setReviewAt(Math.max(0, e.start - 5000)), []);
  const onPick = useCallback((t: number) => {
    picked.current = t;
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
        title="Cronologia"
        log={log}
        startAt={reviewAt}
        fetch={(x) => controls.current?.fetch(x) ?? Promise.resolve(false)}
        progress={view.download?.fraction}
        exitLabel="Torna alla diretta"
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
          <Button label="Riduci" plain onPress={() => setFull(false)} />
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

      {view?.alarm && <Button label="Zittisci per 1 minuto" onPress={() => controls.current?.snooze()} />}

      {view && !view.everLive && view.waitingMs > 12000 && (
        <Notice>
          I telefoni non si trovano. Controlla che siano sulla stessa Wi-Fi. Se è una rete per ospiti può bloccarli:
          attiva l’hotspot su uno, collega l’altro e inquadra di nuovo il codice. Su iPhone, Ninnolo deve avere il
          permesso Rete locale.
        </Notice>
      )}

      {showVideo && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ingrandisci il video"
          onPress={() => setFull(true)}
          style={{ aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden' }}
        >
          <Video track={view.videoTrack} state={view.video} />
        </Pressable>
      )}
      {live && view.video === 'paused' && (
        <Notice>Video in pausa: il telefono del bimbo ha lo schermo bloccato. L’audio continua.</Notice>
      )}

      {view?.everLive && !bad && <LiveWave feed={feed} threshold={threshold} />}
      {live && view.micSilent && (
        <Notice>Il microfono del bimbo non capta nulla da un po’. Controlla che non sia coperto.</Notice>
      )}
      {live && view.lowVolume && (
        <Notice>Il volume di questo telefono è basso. Alzalo per sentire.</Notice>
      )}
      {live && battery !== null && battery <= 15 && !view.charging && (
        <Notice>{`Il telefono del bimbo è al ${battery}%. Mettilo in carica.`}</Notice>
      )}
      {live && view.record === 'space' && (
        <Notice>Memoria quasi piena sul telefono del bimbo: non registra più. L’ascolto continua.</Notice>
      )}

      {log && log.levels.length > 2 && !bad && (
        <View style={{ gap: 12 }}>
          <Timeline log={log} follow onPick={onPick} onEvent={onEvent} />
          {log.segments.length > 0 && (
            <Button
              plain
              label="Rivedi da qui"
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
            label="Avvisami con"
            value={notify}
            onChange={(m) => setSetting('notify', m)}
            options={[
              { value: 'both', label: 'Entrambi' },
              { value: 'audio', label: 'Audio' },
              { value: 'buzz', label: 'Vibrazione' },
            ]}
          />
          <Choice
            label={notify === 'audio' ? 'Segna i rumori' : 'Vibra e segna i rumori'}
            value={sensitivity}
            onChange={(v) => setSetting('sensitivity', v)}
            options={[
              { value: 'alta', label: 'Lievi' },
              { value: 'media', label: 'Medi' },
              { value: 'bassa', label: 'Forti' },
            ]}
          />
          {live && view.record === 'unable' && (
            <T v="soft">Il telefono del bimbo è un iPhone: per ora non può registrare.</T>
          )}
          {live && view.record !== 'space' && view.record !== 'unable' && (
            <Choice
              label="Registra"
              hint={RECORD_HINT[view.record]}
              value={view.record}
              onChange={(m) => controls.current?.setRecord(m)}
              options={RECORD_OPTIONS}
            />
          )}
        </>
      )}

      <View style={{ marginTop: 'auto', gap: 20 }}>
        {(battery !== null || view?.lastLoss) && (
          <View>
            {battery !== null && (
              <T v="soft">{`Telefono del bimbo: batteria ${battery}%${view?.charging ? ', in carica' : ''}`}</T>
            )}
            {view?.lastLoss && (
              <T v="soft">
                {`Ultima interruzione alle ${clock(view.lastLoss.at)}, per ${view.lastLoss.seconds} secondi`}
              </T>
            )}
          </View>
        )}
        <Button label="Smetti di ascoltare" plain onPress={confirmExit} />
      </View>
    </Screen>
  );
}
