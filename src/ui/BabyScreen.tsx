import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import * as Brightness from 'expo-brightness';
import { RTCView } from 'react-native-webrtc';
import { LevelFeed } from '../feed';
import { digitsLtr, t } from '../i18n';
import { setSetting, useSettings } from '../settings';
import { BabyControls, BabyView, startBaby } from '../babyMonitor';
import { LiveWave } from './LiveWave';
import { QrCode } from './QrCode';
import { recordHint, recordOptions } from './SettingsScreen';
import { Art } from './art';
import { Icon } from './icons';
import {
  Back,
  Bar,
  Bare,
  Button,
  Choice,
  Head,
  HoldButton,
  List,
  Notice,
  Options,
  Page,
  Progress,
  Row,
  Sheet,
  Stage,
  Status,
  T,
  useWide,
} from './kit';
import { useBack } from './useBack';

/** Con il video lo schermo deve restare acceso: dopo tanto così senza tocchi diventa nero. */
const DARK_AFTER_MS = 30000;
const LOW_BATTERY = 0.15;

function Awake() {
  useKeepAwake();
  return null;
}

/** La luce notturna è calda: disturba meno il sonno. */
const LIGHT = '#F2A25C';

/** Schermo nero al minimo: il video continua senza illuminare la stanza. Con `lit` fa da luce notturna. */
function Dark({ lit, onWake }: { lit: boolean; onWake: () => void }) {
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
        return gone ? undefined : Brightness.setBrightnessAsync(lit ? 0.8 : 0);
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
    <Bare>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('wakeScreen')}
        onPress={onWake}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: lit ? LIGHT : undefined }}
      >
        {hint && (
          <T v="soft" style={{ textAlign: 'center', ...(lit && { color: '#3A1C05' }) }}>
            {t(lit ? 'darkLight' : 'darkHint')}
          </T>
        )}
      </Pressable>
    </Bare>
  );
}

/** `place`: si inquadra la culla. `code`: l'altro telefono si collega. `room`: si trasmette. */
type Step = 'place' | 'code' | 'room';

export function BabyScreen({ onExit }: { onExit: () => void }) {
  const [view, setView] = useState<BabyView | null>(null);
  const [error, setError] = useState<{ mic: boolean; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { video } = useSettings();
  const feed = useMemo(() => new LevelFeed(), []);
  const [step, setStep] = useState<Step>('place');
  const [sheet, setSheet] = useState<'record' | 'transmit' | null>(null);
  const [darkened, setDarkened] = useState(false);
  const [touches, setTouches] = useState(0);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const controls = useRef<BabyControls | null>(null);
  const { width, height } = useWindowDimensions();
  const wide = useWide();

  useEffect(() => {
    let gone = false;
    startBaby(feed, (v) => AppState.currentState === 'active' && !gone && setView(v))
      .then((c) => {
        if (gone) c.stop();
        else controls.current = c;
      })
      .catch((e) => {
        if (gone) return;
        const mic = /permission|denied|NotAllowed|Security/i.test(`${e?.name} ${e?.message ?? e}`);
        setError({ mic, text: mic ? t('needMicHint') : t('startError', { error: String(e?.message ?? e) }) });
      });
    return () => {
      gone = true;
      controls.current?.stop();
      controls.current = null;
    };
  }, [attempt]);

  const listeners = view?.listeners ?? [];
  const connected = listeners.filter((l) => l.connected).length;
  const heard = connected > 0;
  useEffect(() => {
    // Appena un telefono si collega si passa alla stanza, anche se se ne stava aggiungendo un altro.
    if (heard) setStep('room');
  }, [connected]);

  const leave = () => {
    const c = controls.current;
    if (!c || !heard || view?.record === 'no' || view?.record === 'unable') return onExit();
    // Si chiudono gli ultimi filmati e si aspetta che arrivino all'altro telefono.
    setDarkened(false);
    setLeaving(true);
    c.handOver().then((ok) => (ok ? onExit() : setLeaving(false)));
  };
  const confirmExit = () => {
    if (error || !heard) return onExit();
    // Con la domanda aperta lo schermo non si oscura: un tocco alla cieca potrebbe fermare tutto.
    setAsking(true);
    Alert.alert(t('askStopMonitor'), t('stopMonitorHint'), [
      { text: t('keepListening'), style: 'cancel', onPress: () => setAsking(false) },
      {
        text: t('stop'),
        style: 'destructive',
        onPress: () => {
          setAsking(false);
          leave();
        },
      },
    ], { onDismiss: () => setAsking(false) });
  };
  useEffect(() => {
    // La scelta può cambiare mentre si danno i permessi, o prima ancora.
    controls.current?.setVideo(video);
  }, [video, !!view]);
  useBack(() => {
    if (darkened) setDarkened(false);
    else if (leaving) controls.current?.keepGoing();
    else if (step === 'code') setStep(heard ? 'room' : 'place');
    else confirmExit();
  });

  const lit = !!view?.light;
  useEffect(() => {
    // Accesa da lontano: il telefono deve illuminare subito, senza che nessuno lo tocchi.
    if (lit && !asking && !leaving) setDarkened(true);
  }, [lit]);

  const dims = step === 'room' && heard && (video || lit) && !darkened && !asking && !leaving && !sheet;
  useEffect(() => {
    if (!dims) return;
    const timer = setTimeout(() => setDarkened(true), DARK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [dims, touches]);

  if (error) {
    return (
      <Page
        top={
          <Bar>
            <Back onPress={onExit} />
          </Bar>
        }
        left={<Head title={t(error.mic ? 'needMicTitle' : 'cannotStart')}>{error.text}</Head>}
        right={
          <View style={{ height: 210, borderRadius: 22, overflow: 'hidden' }}>
            <Art name="baby" />
          </View>
        }
        footer={
          <>
            {error.mic && <Button label={t('openSettings')} onPress={() => Linking.openSettings()} />}
            <Button
              label={t('retry')}
              plain={error.mic}
              onPress={() => {
                setError(null);
                setAttempt(attempt + 1);
              }}
            />
          </>
        }
      />
    );
  }

  if (darkened) return <Dark key={String(lit)} lit={lit} onWake={() => setDarkened(false)} />;

  const camera = view?.camera;
  const picture = video ? (
    <Stage>
      {camera?.url && (
        <RTCView streamURL={camera.url} objectFit="contain" mirror={camera.front} style={{ flex: 1 }} />
      )}
      {camera?.url && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={camera.front ? t('useBackCamera') : t('useFrontCamera')}
          onPress={() => controls.current?.flip()}
          style={({ pressed }) => ({
            position: 'absolute',
            end: 12,
            bottom: 12,
            minHeight: 48,
            paddingHorizontal: 14,
            gap: 8,
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: 24,
            backgroundColor: '#000000CC',
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Icon name="flip" color="#FFFFFF" />
          <T v="heading" style={{ color: '#FFFFFF' }}>
            {t('flip')}
          </T>
        </Pressable>
      )}
    </Stage>
  ) : (
    <View style={{ flexGrow: 1, justifyContent: 'center', gap: 12, paddingVertical: 12 }}>
      <LiveWave feed={feed} height={150} />
      <T v="soft" style={{ textAlign: 'center' }}>
        {t('micHears')}
      </T>
    </View>
  );
  const problems = (
    <>
      {video && camera?.state === 'denied' && (
        <View style={{ gap: 12 }}>
          <Notice>{t('cameraDenied')}</Notice>
          <Button label={t('openSettings')} plain onPress={() => Linking.openSettings()} />
        </View>
      )}
      {video && camera?.state === 'error' && <Notice>{t('cameraError')}</Notice>}
      {view?.record === 'space' && <Notice>{t('storageFull')}</Notice>}
      {view && !view.micOk && <Notice>{t('micBusy')}</Notice>}
    </>
  );
  const transmit = {
    value: video ? 'video' : 'audio',
    onChange: (v: string) => setSetting('video', v === 'video'),
    options: [
      { value: 'video', label: t('transmitVideo') },
      { value: 'audio', label: t('transmitAudio') },
    ],
  };

  if (leaving) {
    return (
      <Page
        left={
          <>
            <Awake />
            <Head title={t('handover')}>{t('handoverHint')}</Head>
            <Status title={t('lastFilms')} side={`${Math.round((view?.handover ?? 0) * 100)}%`}>
              <Progress value={view?.handover ?? 0} />
            </Status>
          </>
        }
        footer={
          <>
            <Button label={t('keepSending')} onPress={() => controls.current?.keepGoing()} />
            <Button plain label={t('stopNow')} onPress={onExit} />
          </>
        }
      />
    );
  }

  if (step === 'place') {
    return (
      <Page
        top={
          <Bar>
            <Back onPress={confirmExit} />
            <T v="soft">{t('step', { step: 1, total: 2 })}</T>
          </Bar>
        }
        left={
          <>
            <Awake />
            <Head title={t(video ? 'frameCrib' : 'placePhone')}>{t(video ? 'frameCribHint' : 'placePhoneHint')}</Head>
            <Choice label={t('transmit')} {...transmit} />
            {problems}
          </>
        }
        right={picture}
        footer={<Button label={t('connectOther')} onPress={() => setStep('code')} />}
      />
    );
  }

  if (step === 'code') {
    // Su uno schermo basso il QR si stringe: le cifre devono restare in vista.
    const side = wide ? Math.min(width / 2 - 60, height - 60, 320) : Math.min(width - 44, 340, Math.max(220, height * 0.4));
    const digits = view?.digits && (
      <View
        accessible
        accessibilityLabel={t('codeSpoken', { code: digitsLtr(view.digits.split('').join(' ')) })}
        style={{ gap: 2, alignItems: 'center' }}
      >
        <T v="soft" style={{ textAlign: 'center' }}>
          {t('noCamera')}
        </T>
        <T style={{ fontSize: 36, lineHeight: 44, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: 1 }}>
          {digitsLtr(`${view.digits.slice(0, 4)} ${view.digits.slice(4)}`)}
        </T>
      </View>
    );
    const missing = !!view && !view.code;
    return (
      <Page
        top={
          <Bar>
            <Back onPress={() => setStep(heard ? 'room' : 'place')} />
            {!heard && <T v="soft">{t('step', { step: 2, total: 2 })}</T>}
          </Bar>
        }
        left={
          <>
            {/* Finché nessuno ascolta lo schermo resta acceso, per mostrare il codice. */}
            <Awake />
            <Head title={t(missing ? 'noWifiTitle' : 'scanMe')}>{t(missing ? 'noWifiHint' : 'scanMeHint')}</Head>
            {problems}
            {wide && digits}
            {wide && !missing && <T v="soft">{t('codeNote')}</T>}
          </>
        }
        right={
          missing ? (
            <View style={{ height: 190, borderRadius: 22, overflow: 'hidden' }}>
              <Art name="link" />
            </View>
          ) : (
            <>
              <View style={{ alignItems: 'center' }}>{view?.code && <QrCode value={view.code} size={side} />}</View>
              {!wide && digits}
              {!wide && <T v="soft">{t('codeNote')}</T>}
            </>
          )
        }
        footer={missing && <Button label={t('openSettings')} onPress={() => Linking.openSettings()} />}
      />
    );
  }

  const battery = view && view.battery >= 0 ? Math.round(view.battery * 100) : null;
  return (
    <Page
      onTouch={() => setTouches((n) => n + 1)}
      top={
        <Bar>
          <T v="soft">{battery !== null && t(view!.charging ? 'batteryHereCharging' : 'batteryHere', { battery })}</T>
        </Bar>
      }
      left={
        <>
          {(!heard || video || lit) && <Awake />}
          <Head
            title={!heard ? t('nobodyListening') : connected === 1 ? t('onePhoneListening') : t('phonesListening', { count: connected })}
          >
            {!heard ? t('nobodyListeningHint') : video ? t('roomVideoHint') : t('roomAudioHint')}
          </Head>
          {battery !== null && view!.battery <= LOW_BATTERY && !view!.charging && (
            <Status tone="outline" title={t('batteryLow', { battery })} detail={t('plugIn')} />
          )}
          {view?.talking && <Status title={t('voiceOn')} detail={t('fromOther')} />}
          {view?.lull && (
            <Status title={t('lullaby')} detail={t('fromOther')}>
              <View style={{ marginTop: 12 }}>
                <Button plain label={t('lullStop')} onPress={() => controls.current?.hush()} />
              </View>
            </Status>
          )}
          {problems}
        </>
      }
      right={
        <>
          {picture}
          <List>
            {listeners.map((l) => (
              <Row
                key={l.id}
                label={l.name === 'iPhone' ? 'iPhone' : t('otherPhone')}
                value={t(l.connected ? 'isListening' : 'isNotListening')}
              />
            ))}
            <Row label={t('addPhone')} onPress={() => setStep('code')} />
            {view && view.record !== 'unable' && view.record !== 'space' && (
              <Row
                label={t('record')}
                value={recordOptions().find((o) => o.value === view.record)?.label}
                onPress={() => setSheet('record')}
              />
            )}
            <Row
              label={t('lightOn')}
              value={t(lit ? 'yes' : 'no')}
              onPress={() => controls.current?.setLight(!lit)}
            />
            <Row label={t('transmit')} value={t(video ? 'transmitVideo' : 'transmitAudio')} onPress={() => setSheet('transmit')} />
          </List>
          {view?.record === 'unable' && (
            <T v="soft">
              {t('cannotRecord').replace('iPhone', Platform.OS === 'ios' && Platform.isPad ? 'iPad' : 'iPhone')}
            </T>
          )}
          <T v="soft">{t('doNotDisturb')}</T>
          {sheet === 'record' && view && view.record !== 'unable' && view.record !== 'space' && (
            <Sheet title={t('record')} onClose={() => setSheet(null)}>
              <Options
                label={t('record')}
                value={view.record}
                options={recordOptions()}
                onChange={(m) => controls.current?.setRecord(m)}
              />
              <T v="soft">{recordHint(view.record)}</T>
            </Sheet>
          )}
          {sheet === 'transmit' && (
            <Sheet title={t('transmit')} onClose={() => setSheet(null)}>
              <Options label={t('transmit')} {...transmit} />
              <T v="soft">{t('audioOnlyHint')}</T>
            </Sheet>
          )}
        </>
      }
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {video && (
            <View style={{ flex: 1.7 }}>
              <Button icon="moon" label={t('darken')} onPress={() => setDarkened(true)} />
            </View>
          )}
          <HoldButton label={t('stop')} onHold={leave} onTap={confirmExit} />
        </View>
      }
    />
  );
}
