import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Platform, Pressable, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { MediaStream, RTCView } from 'react-native-webrtc';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import guardia from '../../modules/guardia';
import { ParentControls, ParentView, startParent } from '../parentMonitor';
import { LogData } from '../core/log';
import { THRESHOLD_DB } from '../core/noise';
import { LevelFeed } from '../feed';
import { clock, t } from '../i18n';
import { isLocal } from '../recordings';
import { getSettings, setSetting, useSettings } from '../settings';
import { LiveWave } from './LiveWave';
import { Night, Whole } from './Night';
import { Review } from './Review';
import { LullabySheet, RoomTools, useReader } from './RoomTools';
import { recordHint, recordOptions } from './SettingsScreen';
import { Strip } from './Strip';
import { Zoomable } from './Zoomable';
import { Art, ArtName } from './art';
import { capital, countdown, length, liveTitle, noises } from './format';
import { Icon } from './icons';
import {
  Back,
  Bar,
  Bare,
  Button,
  Choice,
  Head,
  HoldButton,
  Link,
  List,
  Notice,
  Page,
  Progress,
  Row,
  Sheet,
  Stage,
  Status,
  T,
  useTheme,
  useWide,
} from './kit';
import { useBack } from './useBack';

/** A tutto schermo i comandi spariscono dopo questo tempo senza tocchi. */
const CONTROLS_MS = 3500;
/** Dopo questo tempo senza trovare l'altro telefono si spiega cosa controllare. */
const NOT_FOUND_MS = 12000;
/** Sotto questo volume l'allarme rischia di non svegliare. */
const LOW_ALARM = 0.5;

function Awake() {
  useKeepAwake();
  return null;
}

/** L'immagine si vede solo se è in diretta: mai un fotogramma vecchio. */
function Video({ track, state, onAspect }: { track: any; state: ParentView['video']; onAspect: (a: number) => void }) {
  const stream = useMemo(() => new MediaStream([track]), [track]);
  useEffect(() => () => stream.release(false), [stream]);
  return (
    <View pointerEvents="none" style={{ flex: 1, backgroundColor: '#000' }}>
      <RTCView
        streamURL={stream.toURL()}
        objectFit="contain"
        style={{ flex: 1 }}
        onDimensionsChange={({ nativeEvent: { width, height } }) => width && height && onAspect(width / height)}
      />
      {state !== 'live' && (
        // Coperta nera e non trasparenza: su Android il video ignora l'opacità.
        <View style={{ position: 'absolute', inset: 0, backgroundColor: '#000' }} />
      )}
    </View>
  );
}

const Picture = ({ art }: { art: ArtName }) => (
  <View style={{ height: 210, borderRadius: 22, overflow: 'hidden' }}>
    <Art name={art} />
  </View>
);

type Tone = 'plain' | 'accent' | 'outline';

/** Una frase sola che dice come va, con quello che serve sapere sotto. */
function heard(v: ParentView, muted: boolean): { tone: Tone; title: string; detail: string } {
  if (v.noiseSince) {
    const since = length(Math.max(1, (Date.now() - v.noiseSince) / 1000));
    return { tone: 'accent', title: t(v.cry ? 'cryNow' : 'noiseNow'), detail: muted ? t('noiseMuted') : t('noiseFor', { length: since }) };
  }
  if (v.moving) return { tone: 'outline', title: t('moving'), detail: t('movingHint') };
  if (muted) return { tone: 'outline', title: t('mutedTitle'), detail: t('mutedDetail') };
  const last = v.log?.events[v.log.events.length - 1];
  if (!last || !v.log) return { tone: 'plain', title: t('quiet'), detail: t('listeningHint') };
  const quiet = (Date.now() - v.log.startedAt - last.end) / 1000;
  return {
    tone: 'plain',
    title: t('quiet'),
    detail: `${t(quiet < 60 ? 'quietShort' : 'quietFor', { length: length(Math.floor(quiet / 60) * 60) })} ${t('listeningHint')}`,
  };
}

export function ParentScreen(p: { code: string; onExit: () => void; onRescan: () => void }) {
  const [attempt, setAttempt] = useState(0);
  // «Riprova» e «Riprendi l'ascolto» ricominciano da capo.
  return <Listening key={attempt} {...p} onRestart={() => setAttempt(attempt + 1)} />;
}

function Listening({
  code,
  onExit,
  onRescan,
  onRestart,
}: {
  code: string;
  onExit: () => void;
  onRescan: () => void;
  onRestart: () => void;
}) {
  const [view, setView] = useState<ParentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [night, setNight] = useState(false);
  const [sheet, setSheet] = useState<'tune' | 'volume' | 'lullaby' | null>(null);
  const [silenced, setSilenced] = useState(false);
  const [reviewAt, setReviewAt] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [aspect, setAspect] = useState(16 / 9);
  const [asked, setAsked] = useState(false);
  const { notify, sensitivity, notCry, onMove } = useSettings();
  const feed = useMemo(() => new LevelFeed(), []);
  const controls = useRef<ParentControls | null>(null);
  const reviewing = reviewAt !== null;
  const wide = useWide();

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

  const muted = silenced || notify === 'buzz';
  useEffect(() => {
    // Senza audio, o mentre si rivede un filmato, un rumore fa sempre vibrare: altrimenti non avviserebbe più nulla.
    controls.current?.setMuted(muted || reviewing);
    controls.current?.setVibrate(muted || reviewing || notify !== 'audio');
    controls.current?.setSensitivity(sensitivity);
  }, [notify, sensitivity, muted, reviewing, !!view]);

  const finish = () => {
    setFull(false);
    setNight(false);
    setReviewAt(null);
    setSheet(null);
    // Senza un ascolto cominciato non c'è niente da salvare.
    if (view?.everLive && view.log) controls.current?.finish();
    else onExit();
  };
  const confirmStop = () =>
    Alert.alert(t('askStopListening'), undefined, [
      { text: t('keepOn'), style: 'cancel' },
      { text: t('quit'), style: 'destructive', onPress: finish },
    ]);

  const live = view?.state === 'live';
  const phase = view?.phase ?? 'listening';
  const gone = !!view?.everLive && !live && phase === 'listening';
  const alarming = !!view?.alarm || !!view?.snoozed;
  /** Fermato di proposito: si può tornare con calma, e il rosso arriva solo quando suona l'allarme. */
  const stopped = gone && view.state === 'stopped' && !alarming;
  const canShow = live && !!view.videoTrack && view.video !== 'off' && view.video !== 'paused';

  useBack(() => {
    if (full) setFull(false);
    else if (phase !== 'listening') onExit();
    else if (view?.everLive) confirmStop();
    else onExit();
  });
  useEffect(() => {
    // Se il collegamento cade si torna da soli alla schermata che lo dice.
    if (!gone) return;
    setFull(false);
    setNight(false);
    setReviewAt(null);
    setSheet(null);
  }, [gone]);
  useEffect(() => {
    // Di traverso il video occupa tutto lo schermo; rimettendo il telefono dritto torna piccolo.
    setFull(wide && canShow);
  }, [wide, canShow]);
  useEffect(() => {
    if (!live || asked) return;
    setAsked(true);
    if (guardia.getAlarmVolume() < LOW_ALARM) setSheet('volume');
  }, [live]);

  const log = view?.log ?? null;
  if (phase !== 'listening' && view) {
    return (
      <End view={view} controls={controls.current} onExit={onExit} onResume={onRestart} />
    );
  }

  if (gone) {
    const mic = view.state === 'micDead';
    const time = clock(view.lostAt);
    const battery = Math.round(view.battery * 100);
    if (stopped) {
      return (
        <Page
          left={
            <>
              <Head title={t('stoppedTitle')}>{t('stoppedDetail', { time })}</Head>
              {view.alarmAt && (
                <Status tone="outline" title={t('ifNothing')} detail={t('alarmIn')} side={countdown(view.alarmAt)} />
              )}
            </>
          }
          right={<T v="soft">{t('stoppedNote')}</T>}
          footer={
            <>
              <Button label={t('stopListening')} onPress={finish} />
              <Button plain label={t('scanNew')} onPress={onRescan} />
            </>
          }
        />
      );
    }
    return (
      <Page
        alarm
        left={
          <>
            <View accessibilityLiveRegion="assertive">
              <Head title={t(mic ? 'micDeadTitle' : view.state === 'stopped' ? 'stoppedTitle' : 'lostTitle')}>
                {mic
                  ? t('micDeadDetail', { time })
                  : view.state === 'stopped'
                    ? t('stoppedDetail', { time })
                    : t('lostDetail', { time, length: length((Date.now() - view.lostAt) / 1000) })}
              </Head>
            </View>
            {view.alarm ? (
              <View style={{ gap: 12 }}>
                <Ringing />
                <Button label={t('snooze')} onPress={() => controls.current?.snooze()} />
              </View>
            ) : (
              view.alarmAt && (
                <Status
                  title={view.snoozed ? t('snoozed') : capital(t('alarmIn'))}
                  detail={view.snoozed ? t('alarmIn') : undefined}
                  side={countdown(view.alarmAt)}
                />
              )
            )}
          </>
        }
        right={
          <>
            {!mic && view.state !== 'stopped' && (
              <View>
                <T v="heading">{t('inTheRoom')}</T>
                <List>
                  <Row label={t('checkOn')} />
                  <Row label={t('checkWifi')} />
                  <Row label={t('checkOpen')} />
                </List>
              </View>
            )}
            {view.battery >= 0 && (
              <T>{t(view.charging ? 'batteryWasCharging' : 'batteryWas', { battery })}</T>
            )}
          </>
        }
        footer={
          <View style={{ flexDirection: 'row' }}>
            <HoldButton label={t('stopListening')} onHold={finish} onTap={confirmStop} />
          </View>
        }
      />
    );
  }

  if (!live || !view) {
    const none = view?.state === 'full';
    const lost = !!view && view.waitingMs > NOT_FOUND_MS;
    if (error || none || lost) {
      return (
        <Page
          top={
            <Bar>
              <Back onPress={onExit} />
            </Bar>
          }
          left={
            <>
              <Awake />
              <Head title={t(none ? 'full' : 'notFoundTitle')}>{t(none ? 'fullHint' : 'notFoundHint')}</Head>
              {error && <Notice>{error}</Notice>}
            </>
          }
          right={
            none ? (
              <Picture art="me" />
            ) : (
              <View>
                <T v="heading">{t('ifItIsOn')}</T>
                <List>
                  <Row label={t('checkSameWifi')} />
                  <Row label={t('checkGuest')} />
                  {Platform.OS === 'ios' && <Row label={t('checkLocal')} />}
                </List>
              </View>
            )
          }
          footer={
            <>
              {!none && <Button label={t('scanNew')} onPress={onRescan} />}
              <Button plain={!none} label={t('retry')} onPress={onRestart} />
            </>
          }
        />
      );
    }
    return (
      <Page
        top={
          <Bar>
            <Back label={t('cancel')} onPress={onExit} />
          </Bar>
        }
        left={
          <>
            <Awake />
            <Head title={t('connecting')}>{t('connectingHint')}</Head>
          </>
        }
        right={<Picture art="link" />}
      />
    );
  }

  if (reviewing && log) {
    return (
      <Review
        log={log}
        startAt={reviewAt}
        fetch={(x) => controls.current?.fetch(x) ?? Promise.resolve(false)}
        progress={view.download?.fraction}
        exitLabel={t('back')}
        onExit={() => setReviewAt(null)}
      />
    );
  }
  if (night && log) {
    return <Night live log={log} backLabel={t('listening')} onExit={() => setNight(false)} onPlay={setReviewAt} />;
  }

  const now = heard(view, muted);
  const threshold = THRESHOLD_DB[sensitivity];
  const battery = view.battery >= 0 ? Math.round(view.battery * 100) : null;
  const lowBattery = battery !== null && battery <= 15 && !view.charging;
  const roomBattery = battery === null ? '' : t(view.charging ? 'roomCharging' : 'room', { battery });
  const buttons = (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1.6 }}>
        <Button
          plain={!muted}
          icon={muted ? 'soundOff' : 'sound'}
          label={t(muted ? 'unmute' : 'mute')}
          onPress={() => {
            if (notify === 'buzz') setSetting('notify', 'both');
            setSilenced(!muted);
          }}
        />
      </View>
      <HoldButton label={t('quit')} onHold={finish} onTap={confirmStop} />
    </View>
  );

  const tools = <RoomTools view={view} controls={controls.current} onLullaby={() => setSheet('lullaby')} />;
  const lullaby = sheet === 'lullaby' && (
    <LullabySheet view={view} controls={controls.current} onClose={() => setSheet(null)} />
  );

  if (full && canShow) {
    return (
      <FullVideo
        view={view}
        status={now}
        room={roomBattery}
        feed={feed}
        threshold={threshold}
        aspect={aspect}
        onAspect={setAspect}
        onSmall={() => setFull(false)}
        tools={tools}
        buttons={buttons}
        sheet={lullaby}
      />
    );
  }

  const top = (
    <Bar>
      <T v={lowBattery ? 'heading' : 'soft'} style={{ flexShrink: 1 }}>
        {roomBattery}
      </T>
      <Link icon="tune" label={t('tune')} onPress={() => setSheet('tune')} />
    </Bar>
  );
  const status = <Status big tone={now.tone} title={now.title} detail={now.detail} />;
  const picture = canShow ? (
    <Stage>
      <Zoomable aspect={aspect} onTap={() => setFull(true)} onZoom={setZoomed}>
        <Video track={view.videoTrack} state={view.video} onAspect={setAspect} />
      </Zoomable>
      {view.video !== 'live' && <Waiting state={view.video} />}
      <View pointerEvents="none" style={{ position: 'absolute', start: 14, end: 74, bottom: 14 }}>
        <LiveWave feed={feed} threshold={threshold} height={44} overVideo />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('enlarge')}
        onPress={() => setFull(true)}
        style={({ pressed }) => ({
          position: 'absolute',
          end: 12,
          bottom: 12,
          width: 48,
          height: 48,
          borderRadius: 24,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#000000CC',
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Icon name="expand" color="#FFFFFF" />
      </Pressable>
    </Stage>
  ) : (
    <View style={{ flexGrow: 1, justifyContent: 'center', gap: 12, paddingVertical: 10 }}>
      <LiveWave feed={feed} threshold={threshold} height={150} />
      <T v="soft" style={{ textAlign: 'center' }}>
        {t(view.video === 'paused' ? 'videoPaused' : 'audioOnlyFrom')}
      </T>
    </View>
  );
  const notices = (
    <>
      {view.micSilent && <Notice>{t('micSilent')}</Notice>}
      {!muted && view.lowVolume && <Notice>{t('lowVolume')}</Notice>}
      {lowBattery && <Notice>{t('lowBattery', { battery })}</Notice>}
      {view.record === 'space' && <Notice>{t('storageFullBaby')}</Notice>}
    </>
  );
  const soFar = log && log.levels.length > 2 && <SoFar log={log} onPress={() => setNight(true)} />;
  const loss = view.lastLoss && (
    <T v="soft">{t('lastLoss', { time: clock(view.lastLoss.at), seconds: view.lastLoss.seconds })}</T>
  );
  const sheets = (
    <>
      {sheet === 'tune' && (
        <Sheet title={t('tune')} onClose={() => setSheet(null)}>
          <Choice
            label={t('alertWith')}
            value={notify}
            onChange={(m) => {
              setSilenced(false);
              setSetting('notify', m);
            }}
            options={[
              { value: 'both', label: t('alertBoth') },
              { value: 'audio', label: t('alertAudio') },
              { value: 'buzz', label: t('alertBuzz') },
            ]}
          />
          <Choice
            label={t('whichNoises')}
            value={sensitivity}
            onChange={(v) => setSetting('sensitivity', v)}
            options={[
              { value: 'alta', label: t('noiseSoft') },
              { value: 'media', label: t('noiseMedium') },
              { value: 'bassa', label: t('noiseLoud') },
            ]}
          />
          {/* Un iPhone nella stanza non sa riconoscere il pianto: la scelta non avrebbe effetto. */}
          {view.cry !== null && (
            <Choice
              label={t('ifNotCry')}
              hint={t('ifNotCryHint')}
              value={notCry}
              onChange={(v) => setSetting('notCry', v)}
              options={[
                { value: 'always', label: t('alertAlways') },
                { value: 'loud', label: t('alertIfLoud') },
              ]}
            />
          )}
          {view.tools && (
            <Choice
              label={t('ifMoves')}
              hint={t('ifMovesHint')}
              value={onMove ? 'si' : 'no'}
              onChange={(v) => setSetting('onMove', v === 'si')}
              options={[
                { value: 'no', label: t('no') },
                { value: 'si', label: t('alertMe') },
              ]}
            />
          )}
          {view.record === 'unable' && <T v="soft">{t('cannotRecordBaby')}</T>}
          {view.record !== 'space' && view.record !== 'unable' && (
            <Choice
              label={t('record')}
              hint={recordHint(view.record)}
              value={view.record}
              onChange={(m) => controls.current?.setRecord(m)}
              options={recordOptions()}
            />
          )}
        </Sheet>
      )}
      {lullaby}
      {sheet === 'volume' && <VolumeSheet volume={view.alarmVolume} onClose={() => setSheet(null)} />}
    </>
  );
  return wide ? (
    <Page
      scroll={!zoomed}
      left={picture}
      right={
        <>
          {top}
          {status}
          {tools}
          {notices}
          {soFar}
          {loss}
          {sheets}
        </>
      }
      footer={buttons}
    />
  ) : (
    <Page
      scroll={!zoomed}
      top={top}
      left={
        <>
          {status}
          {picture}
          {tools}
          {notices}
          {soFar}
          {loss}
          {sheets}
        </>
      }
      footer={buttons}
    />
  );
}

function Waiting({ state }: { state: ParentView['video'] }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0, padding: 20, alignItems: 'center', justifyContent: 'center' }}>
      <T style={{ color: '#FFFFFF', textAlign: 'center' }}>{t(state === 'frozen' ? 'videoFrozen' : 'videoComing')}</T>
    </View>
  );
}

/** I rumori fin qui, in una riga: toccandola si vedono uno per uno. */
function SoFar({ log, onPress }: { log: LogData; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ gap: 6, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <T v="heading" style={{ flexGrow: 1, flexShrink: 1 }}>
          {liveTitle(log)}
        </T>
        <T v="soft">{noises(log.events.length)}</T>
        <Icon name="forward" color={theme.soft} />
      </View>
      <Strip log={log} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T v="soft">{clock(log.startedAt)}</T>
        <T v="soft">{t('now')}</T>
      </View>
    </Pressable>
  );
}

function Ringing() {
  const theme = useTheme();
  return (
    <View accessibilityLiveRegion="assertive" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Icon name="bell" color={theme.text} size={28} />
      <T v="heading">{t(Platform.OS === 'android' && getSettings().silent === 'buzz' ? 'alarmOn' : 'alarmRinging')}</T>
    </View>
  );
}

function FullVideo(p: {
  view: ParentView;
  status: { tone: Tone; title: string };
  room: string;
  feed: LevelFeed;
  threshold: number;
  aspect: number;
  onAspect: (a: number) => void;
  onSmall: () => void;
  tools: React.ReactNode;
  buttons: React.ReactNode;
  sheet: React.ReactNode;
}) {
  const edges = useSafeAreaInsets();
  const [shown, setShown] = useState(true);
  const [touches, setTouches] = useState(0);
  const reader = useReader();
  const wide = useWide();
  useEffect(() => {
    if (!shown || reader) return;
    const timer = setTimeout(() => setShown(false), CONTROLS_MS);
    return () => clearTimeout(timer);
  }, [shown, reader, touches]);
  const visible = shown || reader;
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(visible ? 1 : 0, { duration: 220 }) }), [visible]);
  const side = { left: edges.left + 22, right: edges.right + 22 };
  const loud = p.status.tone === 'accent';
  return (
    <Bare>
      <Awake />
      <Zoomable free aspect={p.aspect} onTap={() => setShown(!shown)} mapTop={edges.top + 64}>
        <Video track={p.view.videoTrack} state={p.view.video} onAspect={p.onAspect} />
      </Zoomable>
      {p.view.video !== 'live' && <Waiting state={p.view.video} />}
      <Animated.View
        pointerEvents={visible ? 'box-none' : 'none'}
        onTouchStart={() => setTouches((n) => n + 1)}
        style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, fade]}
      >
        <View style={{ paddingTop: edges.top + 4, paddingLeft: side.left, paddingRight: side.right, paddingBottom: 6, backgroundColor: '#00000099' }}>
          <Bar>
            <Back label={t('shrink')} onPress={p.onSmall} />
            <T v="soft" style={{ color: '#FFFFFF' }}>
              {p.room}
            </T>
          </Bar>
        </View>
      </Animated.View>
      <Animated.View
        pointerEvents={visible ? 'box-none' : 'none'}
        onTouchStart={() => setTouches((n) => n + 1)}
        style={[{ position: 'absolute', bottom: 0, left: 0, right: 0 }, fade]}
      >
        <View
          style={{
            paddingTop: 12,
            paddingLeft: side.left,
            paddingRight: side.right,
            paddingBottom: edges.bottom + 14,
            gap: 12,
            backgroundColor: '#00000099',
          }}
        >
          <LiveWave feed={p.feed} threshold={p.threshold} height={44} overVideo />
          {wide ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <View style={{ flex: 1 }}>{p.tools}</View>
              <View style={{ flex: 1 }}>{p.buttons}</View>
            </View>
          ) : (
            <>
              {p.tools}
              {p.buttons}
            </>
          )}
        </View>
      </Animated.View>
      {/* Il rumore si vede sempre, anche con i comandi nascosti. */}
      {(visible || loud) && (
        <View pointerEvents="none" style={{ position: 'absolute', top: edges.top + 66, left: side.left }}>
          <View style={{ borderRadius: 20, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: loud ? '#F6E27F' : '#000000AA' }}>
            <T v="place" style={{ color: loud ? '#000000' : '#FFFFFF' }}>
              {p.status.title}
            </T>
          </View>
        </View>
      )}
      {p.sheet}
    </Bare>
  );
}

/** Prima di fidarsi dell'allarme bisogna sapere se si sentirebbe. */
function VolumeSheet({ volume, onClose }: { volume: number; onClose: () => void }) {
  const [now, setNow] = useState(volume);
  useEffect(() => setNow(volume), [volume]);
  const low = now < LOW_ALARM;
  const percent = Math.round(now * 100);
  const android = Platform.OS === 'android';
  return (
    <Sheet title={t(low ? 'alarmTooLow' : 'alarmLoudEnough')} close={t(low ? 'leaveSo' : 'done')} onClose={onClose}>
      <T>{t(!low ? 'tryFromBed' : android ? 'alarmTooLowHint' : 'alarmTooLowKeys', { percent })}</T>
      <Progress value={now} />
      {low && android && <Button label={t('raiseVolume')} onPress={() => setNow(guardia.raiseAlarmVolume())} />}
      <Button accent icon="bell" label={t('testAlarm')} onPress={() => guardia.testAlarm()} />
    </Sheet>
  );
}

/** Finito l'ascolto: si copiano gli ultimi filmati, poi si dice cosa è rimasto dove. */
function End(p: { view: ParentView; controls: ParentControls | null; onExit: () => void; onResume: () => void }) {
  const { view, controls } = p;
  const [look, setLook] = useState(false);
  const [playAt, setPlayAt] = useState<number | null>(null);
  const { log } = view;
  const copying = view.phase === 'copying';
  const { copyClips } = getSettings();
  const clips = log?.segments.filter((s) => s.kind === 'clip') ?? [];
  const left = log ? clips.filter((s) => !isLocal(log.id, s)).length : 0;
  const wholeLeft = !!log?.segments.some((s) => s.kind === 'full' && !isLocal(log.id, s));
  const idle = !copying && view.wholeCopy === null;

  useEffect(() => {
    // Copiato tutto ci si scollega: il telefono del bimbo deve sapere che nessuno ascolta più.
    if (idle && !wholeLeft) controls?.stop();
  }, [idle, wholeLeft]);
  useEffect(() => {
    if (!idle) return;
    const sub = AppState.addEventListener('change', (s) => s === 'background' && controls?.stop());
    return () => sub.remove();
  }, [idle]);

  if (!log) return null;
  if (playAt !== null) return <Review log={log} startAt={playAt} exitLabel={t('back')} onExit={() => setPlayAt(null)} />;
  if (look) return <Night log={log} backLabel={t('back')} onExit={() => setLook(false)} onPlay={setPlayAt} />;

  if (copying) {
    return (
      <Page
        left={
          <>
            <Awake />
            <Head title={t('ended')}>{t('endedCopying')}</Head>
          </>
        }
        right={
          <Status title={t('lastFilms')} side={clips.length ? `${clips.length - left}/${clips.length}` : undefined}>
            <Progress value={clips.length ? (clips.length - left + (view.download?.fraction ?? 0)) / clips.length : 0} />
          </Status>
        }
        footer={
          <>
            <Button label={t('resume')} onPress={p.onResume} />
            <Button plain label={t('closeNow')} onPress={p.onExit} />
          </>
        }
      />
    );
  }
  const kept = !clips.length ? t('timesKept') : left ? t(copyClips ? 'filmsMissing' : 'filmsOnBaby') : t('filmsKept');
  return (
    <Page
      left={
        <>
          <Head title={t(left ? 'ended' : 'allSaved')}>
            {`${t('nightSummary', { noises: capital(noises(log.events.length)), length: length(log.levels.length) })} ${kept}`}
          </Head>
          <View style={{ height: 170, borderRadius: 22, overflow: 'hidden' }}>
            <Art name="morning" />
          </View>
        </>
      }
      right={<Whole log={log} copying={view.wholeCopy} onCopy={() => controls?.copyWhole()} onPlay={setPlayAt} />}
      footer={
        <>
          {log.events.length > 0 && <Button label={t('lookBack')} onPress={() => setLook(true)} />}
          <Button plain={log.events.length > 0} label={t('close')} onPress={p.onExit} />
        </>
      }
    />
  );
}
