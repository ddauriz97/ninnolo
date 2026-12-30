import { useEffect, useRef, useState, useMemo } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import * as Brightness from 'expo-brightness';
import { RTCView } from 'react-native-webrtc';
import { LevelFeed } from '../feed';
import { digitsLtr, t } from '../i18n';
import { setSetting, useSettings } from '../settings';
import { BabyControls, BabyView, startBaby } from '../babyMonitor';
import { Button, Choice, Notice, Screen, T } from './kit';
import { LiveWave } from './LiveWave';
import { QrCode } from './QrCode';
import { recordHint, recordOptions } from './SettingsScreen';
import { ZoomChoice } from './ZoomChoice';
import { useBack } from './useBack';

/** Con il video lo schermo deve restare acceso: dopo tanto così senza tocchi diventa nero. */
const DARK_AFTER_MS = 30000;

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
    // Fuori dall'app la luminosità deve tornare normale: su iPhone resterebbe a zero.
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && onWake());
    return () => {
      gone = true;
      clearTimeout(timer);
      sub.remove();
      restore();
    };
  }, []);
  return (
    <Screen fixed black>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('wakeScreen')}
        onPress={onWake}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        {hint && <T v="soft">{t('darkHint')}</T>}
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
  const [touches, setTouches] = useState(0);
  const [asking, setAsking] = useState(false);
  const controls = useRef<BabyControls | null>(null);
  const { width, height } = useWindowDimensions();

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
            ? t('needMic')
            : t('startError', { error: String(e?.message ?? e) }),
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
    // Con la domanda aperta lo schermo non si oscura: un tocco alla cieca potrebbe fermare tutto.
    setAsking(true);
    Alert.alert(t('askStopMonitor'), t('askStopMonitorHint'), [
      { text: t('keepListening'), style: 'cancel', onPress: () => setAsking(false) },
      { text: t('stop'), style: 'destructive', onPress: onExit },
    ]);
  };
  useEffect(() => {
    // La scelta può cambiare mentre si danno i permessi, o prima ancora.
    controls.current?.setVideo(video);
  }, [video, !!view]);
  useBack(() => (darkened ? setDarkened(false) : confirmExit()));

  const heard = connected.length > 0;
  const dims = heard && video && !darkened && !asking;
  useEffect(() => {
    if (!dims) return;
    const timer = setTimeout(() => setDarkened(true), DARK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [dims, touches]);

  if (error) {
    return (
      <Screen>
        <T v="title">{t('cannotStart')}</T>
        <T>{error}</T>
        <View style={{ marginTop: 'auto', gap: 12 }}>
          <Button label={t('openSettings')} onPress={() => Linking.openSettings()} />
          <Button label={t('back')} plain onPress={onExit} />
        </View>
      </Screen>
    );
  }

  if (darkened) return <Dark onWake={() => setDarkened(false)} />;

  const camera = view?.camera;
  return (
    <Screen onTouch={() => setTouches((n) => n + 1)}>
      {/* Finché nessuno ascolta lo schermo resta acceso, per mostrare il QR. */}
      {(!heard || video) && <Awake />}
      <View style={{ gap: 8 }}>
        <T v="title">
          {!heard
            ? t('scanMe')
            : connected.length === 1
              ? t('oneListening')
              : t('manyListening', { count: connected.length })}
        </T>
        {heard && (
          <T>{video ? t('babyVideoHint') : t('babyAudioHint')}</T>
        )}
      </View>

      {heard && video && camera?.url && (
        <View style={{ gap: 12 }}>
          <View style={{ aspectRatio: 4 / 3, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
            <RTCView streamURL={camera.url} objectFit="contain" mirror={camera.front} style={{ flex: 1 }} />
          </View>
          <ZoomChoice value={view?.zoom ?? 1} onChange={(z) => controls.current?.setZoom(z)} />
          <Button label={t('darken')} onPress={() => setDarkened(true)} />
          <Button
            label={camera.front ? t('useBackCamera') : t('useFrontCamera')}
            plain
            onPress={() => controls.current?.flip()}
          />
        </View>
      )}
      {video && camera?.state === 'denied' && (
        <View style={{ gap: 12 }}>
          <Notice>{t('cameraDenied')}</Notice>
          <Button label={t('openSettings')} plain onPress={() => Linking.openSettings()} />
        </View>
      )}
      {video && camera?.state === 'error' && (
        <Notice>{t('cameraError')}</Notice>
      )}
      {heard && !video && <LiveWave feed={feed} />}
      {view?.record === 'space' && (
        <Notice>{t('storageFull')}</Notice>
      )}
      {view && !view.micOk && (
        <Notice>{t('micBusy')}</Notice>
      )}

      {view?.code ? (
        <View style={{ alignItems: heard ? 'flex-start' : 'center', gap: 12 }}>
          {heard && <T v="heading">{t('addPhone')}</T>}
          {/* Su uno schermo basso il QR si stringe: le cifre sotto devono restare in vista. */}
          <QrCode value={view.code} size={heard ? 200 : Math.min(width - 48, 360, Math.max(240, height * 0.33))} />
          {view.digits && (
            <View
              accessible
              accessibilityLabel={t('codeSpoken', { code: digitsLtr(view.digits.split('').join(' ')) })}
              style={{ gap: 4 }}
            >
              <T v="soft" style={!heard && { textAlign: 'center' }}>
                {t('noCamera')}
              </T>
              <T v="title" style={[{ fontVariant: ['tabular-nums'], letterSpacing: 1 }, !heard && { textAlign: 'center' }]}>
                {digitsLtr(`${view.digits.slice(0, 4)} ${view.digits.slice(4)}`)}
              </T>
            </View>
          )}
        </View>
      ) : (
        view && (
          <Notice>{t('noWifi')}</Notice>
        )
      )}

      <Choice
        label={t('transmit')}
        value={video ? 'video' : 'audio'}
        onChange={(v) => setSetting('video', v === 'video')}
        options={[
          { value: 'video', label: t('transmitVideo') },
          { value: 'audio', label: t('transmitAudio') },
        ]}
      />
      {view?.record === 'unable' && (
        <T v="soft">{t('cannotRecord').replace('iPhone', Platform.OS === 'ios' && Platform.isPad ? 'iPad' : 'iPhone')}</T>
      )}
      {view && view.record !== 'space' && view.record !== 'unable' && (
        <Choice
          label={t('record')}
          hint={recordHint(view.record)}
          value={view.record}
          onChange={(m) => controls.current?.setRecord(m)}
          options={recordOptions()}
        />
      )}

      <View style={{ marginTop: 'auto', gap: 20 }}>
        <T v="soft">{t('doNotDisturb')}</T>
        <Button label={t('stop')} plain onPress={confirmExit} />
      </View>
    </Screen>
  );
}
