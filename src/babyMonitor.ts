import { PermissionsAndroid, Platform } from 'react-native';
import { mediaDevices } from 'react-native-webrtc';
import guardia from '../modules/guardia';
import { Camera, CameraView } from './camera';
import { BabySession } from './core/baby';
import { CODE_PORT, CodeHost } from './core/code';
import { SessionLog } from './core/log';
import { Sensitivity } from './core/noise';
import { encodePairing, isPrivateIPv4, newKey, randomId } from './core/protocol';
import { RecordMode, RecordState } from './core/rtc';
import { LevelFeed } from './feed';
import { t } from './i18n';
import { cleanSessions, nativePath, openSession, saveSession, segmentFile } from './recordings';
import { getSettings, setSetting, settingsReady } from './settings';
import { listenOn, listenTcp, rtc } from './platform';

/** Quanto si registra prima e dopo un rumore. */
const BEFORE_MS = 10000;
const AFTER_MS = 15000;
/** Sotto questo spazio libero si smette di registrare. */
const MIN_FREE = 500 * 1024 * 1024;

export interface BabyView {
  /** Null finché il telefono non è su una rete locale. */
  code: string | null;
  /** Le 8 cifre per chi non può inquadrare il QR; null se non si possono usare. */
  digits: string | null;
  zoom: number;
  record: RecordState;
  micOk: boolean;
  camera: CameraView;
  listeners: { id: string; name: string; connected: boolean }[];
}

export interface BabyControls {
  stop(): void;
  setVideo(on: boolean): void;
  flip(): void;
  setZoom(factor: number): void;
  setRecord(mode: RecordMode): void;
}

export async function startBaby(
  feed: LevelFeed,
  onView: (v: BabyView) => void,
): Promise<BabyControls> {
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS').catch(() => {});
  }
  await settingsReady;
  // I filtri da telefonata cancellerebbero i rumori lievi (su iPhone decide iOS).
  const stream = await mediaDevices.getUserMedia({
    audio: {
      googEchoCancellation: false,
      googNoiseSuppression: false,
      googHighpassFilter: false,
      googAutoGainControl: true,
    } as any,
  });

  const undo: (() => void)[] = [() => stream.getTracks().forEach((track) => track.stop())];
  const stop = () => undo.splice(0).reverse().forEach((f) => f());
  try {
    guardia.start('baby', t('babyActive'), t('babyActiveHint'));
    undo.push(() => guardia.stop());

    const key = newKey();
    let port = 0;
    let code: string | null = null;
    let ticks = 0;
    const refreshCode = () => {
      const addresses = guardia.getAddresses().filter(isPrivateIPv4).slice(0, 8);
      code = port && addresses.length ? encodePairing({ key, port, addresses }) : null;
    };

    const codes = new CodeHost({ now: Date.now, pairing: () => code });
    let codesOpen = false;
    const log = new SessionLog(`s${randomId(9)}`, Date.now(), getSettings().sensitivity);
    const folder = openSession(log.id);
    let zoom = 1;
    let full = false;
    let saved = 0;
    const canRecord = guardia.canRecord();
    const recordState = (): RecordState => {
      if (!canRecord) return 'unable';
      return full && getSettings().record !== 'no' ? 'space' : getSettings().record;
    };
    const applyRecord = () =>
      guardia.record(folder, full ? 'no' : getSettings().record, BEFORE_MS, AFTER_MS);
    const setRecord = (mode: RecordMode) => {
      setSetting('record', mode);
      applyRecord();
    };
    const setZoom = (factor: number) => {
      zoom = factor;
      guardia.setZoom(factor);
    };
    const checkSpace = () => {
      const now = guardia.freeSpace() < MIN_FREE;
      if (now === full) return;
      full = now;
      applyRecord();
    };
    setZoom(1);
    guardia.takeLevels();
    cleanSessions(Number(getSettings().keepDays)).catch(() => {});

    const segments = guardia.addListener('onSegment', (e) => {
      log.addSegment({
        id: e.path.replace(/^.*\//, '').replace(/\.mp4$/, ''),
        kind: e.kind,
        start: Math.max(0, e.start - log.startedAt),
        end: Math.max(0, e.end - log.startedAt),
        bytes: e.bytes,
        video: e.video,
      });
      saveSession('baby', log.toData());
    });
    checkSpace();
    applyRecord();
    // Si esegue per ultima: la chiusura dei file aggiunge gli ultimi filmati al diario.
    undo.push(() => {
      guardia
        .recordEnd()
        .catch(() => {})
        .then(() => {
          segments.remove();
          if (log.levels.length > 5) saveSession('baby', log.toData());
        });
    });

    const session = new BabySession({
      log,
      read: (id, offset, length) => guardia.readChunk(nativePath(segmentFile(log.id, id).uri), offset, length),
      fineLevels: () => guardia.takeLevels(),
      status: () => ({ zoom, record: recordState() }),
      onCommand: (c) => {
        if (c.t === 'zoom') setZoom(c.v);
        else if (c.t === 'rec') setRecord(c.v);
        else log.sensitivity = c.v as Sensitivity;
      },
      onLevel: (noisy) => {
        if (noisy) guardia.mark();
        feed.push([session.level, session.level]);
      },
      rtc,
      key,
      stream,
      now: Date.now,
      battery: () => guardia.getBattery(),
      zeroMeansDead: Platform.OS === 'android',
      onChange: () =>
        onView({
          code,
          digits: code && codesOpen ? codes.digits : null,
          zoom,
          record: recordState(),
          camera: camera.view,
          micOk: session.mic !== 'dead',
          listeners: session.listeners,
        }),
    });
    const camera = new Camera((track, paused) => session.setCamera(track, paused));
    undo.push(
      () => session.stop(),
      () => camera.close(),
    );
    await session.start();
    camera.set(getSettings().video);

    const server = await listenTcp((s) => session.accept(s));
    undo.push(() => server.close());
    port = server.port;
    refreshCode();
    // Il genitore cerca solo su questa porta: se è occupata resta il QR.
    await listenOn(CODE_PORT, (s) => codes.accept(s)).then(
      (s) => {
        codesOpen = true;
        undo.push(
          () => codes.stop(),
          () => s.close(),
        );
      },
      () => {},
    );

    const sub = guardia.addListener('onTick', () => {
      if (++ticks % 6 === 0) refreshCode();
      session.tick();
      codes.tick();
      if (ticks % 60 === 0) {
        checkSpace();
        if (ticks - saved >= 60) saveSession('baby', log.toData());
        saved = ticks;
      }
    });
    undo.push(() => sub.remove());
    return { stop, setVideo: (on) => camera.set(on), flip: () => camera.flip(), setZoom, setRecord };
  } catch (e) {
    stop();
    throw e;
  }
}
