import { useEffect, useRef, useState, useMemo } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import * as Brightness from 'expo-brightness';
import { RTCView } from 'react-native-webrtc';
import { LevelFeed } from '../feed';
import { setSetting, useSettings } from '../settings';
import { BabyControls, BabyView, startBaby } from '../babyMonitor';
import { Button, Choice, Notice, Screen, T } from './kit';
import { LiveWave } from './LiveWave';
import { QrCode } from './QrCode';
import { RECORD_HINT, RECORD_OPTIONS } from './SettingsScreen';
import { ZoomChoice } from './ZoomChoice';
import { useBack } from './useBack';

function Awake() {
  useKeepAwake();
  return null;
}

/** Schermo nero al minimo: il video continua senza illuminare la stanza. */
function Dark({ onWake }: { onWake: () => void }) {
  const [hint, setHint] = useState(true);
  useKeepAwake();
  useEffect(() => {
    let before: number | null = null;
    let gone = false;
    const restore = () => {
      if (Platform.OS === 'android') Brightness.restoreSystemBrightnessAsync().catch(() => {});
      else if (before !== null) Brightness.setBrightnessAsync(before).catch(() => {});
    };
    Brightness.getBrightnessAsync()
      .then((b) => {
        before = b;
        return gone ? undefined : Brightness.setBrightnessAsync(0);
      })
      .then(() => gone && restore())
      .catch(() => {});
    const timer = setTimeout(() => setHint(false), 5000);
    return () => {
      gone = true;
      clearTimeout(timer);
      restore();
    };
  }, []);
  return (
    <Screen fixed black>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Riaccendi lo schermo"
        onPress={onWake}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        {hint && <T v="soft">Il monitor continua. Tocca per riaccendere.</T>}
      </Pressable>
    </Screen>
  );
}

export function BabyScreen({ onExit }: { onExit: () => void }) {
  const [view, setView] = useState<BabyView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { video } = useSettings();
  const feed = useMemo(() => new LevelFeed(), []);
  const [darkened, setDarkened] = useState(false);
  const controls = useRef<BabyControls | null>(null);
  const { width } = useWindowDimensions();

  useEffect(() => {
    let gone = false;
    startBaby(feed, (v) => AppState.currentState === 'active' && !gone && setView(v))
      .then((c) => {
        if (gone) c.stop();
        else controls.current = c;
      })
      .catch((e) => {
        if (gone) return;
        setError(
          /permission|denied|NotAllowed|Security/i.test(`${e?.name} ${e?.message ?? e}`)
            ? 'Serve il permesso per il microfono. Attivalo nelle impostazioni del telefono, poi riprova.'
            : `Non riesco ad avviare il monitor (${e?.message ?? e}). Chiudi le app che usano il microfono e riprova.`,
        );
      });
    return () => {
      gone = true;
      controls.current?.stop();
      controls.current = null;
    };
  }, []);

  const connected = view?.listeners.filter((l) => l.connected) ?? [];
  const confirmExit = () => {
    if (error || connected.length === 0) return onExit();
    Alert.alert('Fermare il monitor?', 'Sul telefono del genitore suonerà l’allarme.', [
      { text: 'Continua ad ascoltare', style: 'cancel' },
      { text: 'Ferma', style: 'destructive', onPress: onExit },
    ]);
  };
  useEffect(() => {
    // La scelta può cambiare mentre si danno i permessi, o prima ancora.
    controls.current?.setVideo(video);
  }, [video, !!view]);
  useBack(() => (darkened ? setDarkened(false) : confirmExit()));

  if (error) {
    return (
      <Screen>
        <T v="title">Il monitor non parte</T>
        <T>{error}</T>
        <View style={{ marginTop: 'auto', gap: 12 }}>
          <Button label="Apri impostazioni" onPress={() => Linking.openSettings()} />
          <Button label="Indietro" plain onPress={onExit} />
        </View>
      </Screen>
    );
  }

  if (darkened) return <Dark onWake={() => setDarkened(false)} />;

  const heard = connected.length > 0;
  const camera = view?.camera;
  return (
    <Screen>
      {/* Finché nessuno ascolta lo schermo resta acceso, per mostrare il QR. */}
      {(!heard || video) && <Awake />}
      <View style={{ gap: 8 }}>
        <T v="title">
          {!heard
            ? 'Inquadra con l’altro telefono'
            : connected.length === 1
              ? 'Qualcuno ascolta'
              : `Ascoltano in ${connected.length}`}
        </T>
        {heard && (
          <T>
            {video
              ? 'Metti il telefono in carica e oscura lo schermo. Se lo blocchi si ferma il video, l’audio no.'
              : 'Ora puoi bloccare lo schermo. Lascia l’app aperta e, se puoi, il telefono in carica.'}
          </T>
        )}
      </View>

      {heard && video && camera?.url && (
        <View style={{ gap: 12 }}>
          <View style={{ aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
            <RTCView streamURL={camera.url} objectFit="contain" mirror={camera.front} style={{ flex: 1 }} />
          </View>
          <ZoomChoice value={view?.zoom ?? 1} onChange={(z) => controls.current?.setZoom(z)} />
          <Button label="Oscura lo schermo" onPress={() => setDarkened(true)} />
          <Button
            label={camera.front ? 'Usa la fotocamera dietro' : 'Usa la fotocamera davanti'}
            plain
            onPress={() => controls.current?.flip()}
          />
        </View>
      )}
      {video && camera?.state === 'denied' && (
        <View style={{ gap: 12 }}>
          <Notice>Per il video serve il permesso della fotocamera. L’audio funziona comunque.</Notice>
          <Button label="Apri impostazioni" plain onPress={() => Linking.openSettings()} />
        </View>
      )}
      {video && camera?.state === 'error' && (
        <Notice>La fotocamera non parte. Chiudi le altre app che la usano. L’audio funziona comunque.</Notice>
      )}
      {heard && !video && <LiveWave feed={feed} />}
      {view?.record === 'space' && (
        <Notice>Memoria quasi piena: la registrazione è ferma. L’ascolto continua.</Notice>
      )}
      {view && !view.micOk && (
        <Notice>Il microfono non risponde. Chiudi le chiamate e le altre app che lo usano.</Notice>
      )}

      {view?.code ? (
        <View style={{ alignItems: heard ? 'flex-start' : 'center', gap: 12 }}>
          {heard && <T v="heading">Aggiungi un altro telefono</T>}
          <QrCode value={view.code} size={Math.min(width - 48, heard ? 200 : 360)} />
        </View>
      ) : (
        view && (
          <Notice>
            Questo telefono non è su una Wi-Fi. Collegalo, oppure attiva l’hotspot su uno dei due telefoni e collega
            l’altro.
          </Notice>
        )
      )}

      <Choice
        label="Trasmetti"
        value={video ? 'video' : 'audio'}
        onChange={(v) => setSetting('video', v === 'video')}
        options={[
          { value: 'video', label: 'Video e audio' },
          { value: 'audio', label: 'Solo audio' },
        ]}
      />
      {view?.record === 'unable' && (
        <T v="soft">Per ora la registrazione funziona solo se questo telefono è Android.</T>
      )}
      {view && view.record !== 'space' && view.record !== 'unable' && (
        <Choice
          label="Registra"
          hint={RECORD_HINT[view.record]}
          value={view.record}
          onChange={(m) => controls.current?.setRecord(m)}
          options={RECORD_OPTIONS}
        />
      )}

      <View style={{ marginTop: 'auto', gap: 20 }}>
        <T v="soft">
          Attiva Non disturbare: una telefonata ferma il microfono e fa suonare l’allarme del genitore.
        </T>
        <Button label="Ferma" plain onPress={confirmExit} />
      </View>
    </Screen>
  );
}
