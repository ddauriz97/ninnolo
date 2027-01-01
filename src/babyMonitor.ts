import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { mediaDevices } from 'react-native-webrtc';
import guardia from '../modules/guardia';
import { Camera, CameraView } from './camera';
import { BabySession } from './core/baby';
import { CODE_PORT, CodeHost } from './core/code';
import { SessionLog } from './core/log';
import { encodePairing, isPrivateIPv4, newKey, randomId } from './core/protocol';
import { EchoGuard, Song, VoiceReceiver } from './core/room';
import { CRY, RecordMode, RecordState } from './core/rtc';
import { LevelFeed } from './feed';
import { t } from './i18n';
import { cleanSessions, nativePath, openSession, saveSession, segmentFile } from './recordings';
import { getSettings, setSetting, settingsReady } from './settings';
import { songPath, writeVoice } from './sounds';
import { openDoor, openMainDoor, rtc } from './platform';

/** Quanto si registra prima e dopo un rumore. */
const BEFORE_MS = 10000;
const AFTER_MS = 15000;
/** Sotto questo spazio libero si smette di registrare. */
const MIN_FREE = 500 * 1024 * 1024;
/** Tempo perché il genitore chieda un filmato appena chiuso; se non lo chiede, non lo vuole. */
const HANDOVER_IDLE_MS = 6000;
const HANDOVER_MAX_MS = 90000;
/** Volume della ninna nanna; si abbassa da solo se coprirebbe la stanza. */
const SONG_VOLUME = 0.5;
/** Dopo una ninna nanna partita da sola se ne aspetta almeno così tanto per un'altra. */
const AUTO_PAUSE_MS = 60000;
/** Voce del genitore: per quanto si mostra dopo l'ultima parola. */
const TALK_MS = 800;

export interface BabyView {
  /** Null finché il telefono non è su una rete locale. */
  code: string | null;
  /** Le 8 cifre per chi non può inquadrare il QR; null se non si possono usare. */
  digits: string | null;
  record: RecordState;
  battery: number;
  charging: boolean;
  /** Consegna degli ultimi filmati prima di fermarsi, da 0 a 1; null se non è in corso. */
  handover: number | null;
  /** Cosa suona adesso. */
  lull: Song | null;
  light: boolean;
  /** Il genitore sta parlando. */
  talking: boolean;
  micOk: boolean;
  camera: CameraView;
  listeners: { id: string; name: string; connected: boolean }[];
}

export interface BabyControls {
  stop(): void;
  setVideo(on: boolean): void;
  flip(): void;
  setRecord(mode: RecordMode): void;
  /** Chiude gli ultimi filmati e aspetta che il genitore li copi. Falso se si annulla. */
  handOver(): Promise<boolean>;
  setLight(on: boolean): void;
  /** Ferma la ninna nanna. */
  hush(): void;
  /** Annulla la consegna e continua a trasmettere. */
  keepGoing(): void;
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
    /** Vuota finché non si collega il primo genitore: prima si inquadra soltanto, e non si registra. */
    let folder = '';
    let zoom = 1;
    let light = false;
    let talkedAt = 0;
    let lull: { song: Song; until: number } | null = null;
    let lullVolume = SONG_VOLUME;
    let auto: { song: Song; min: number } | null = null;
    let autoAfter = 0;
    let score = -1;
    const echo = new EchoGuard();
    const voice = new VoiceReceiver({
      write: (offset, data) => {
        // Il file vecchio si sta riscrivendo: finché non è completo la voce non c'è.
        if (offset === 0) {
          if (lull?.song === 'voice') hush();
          setSetting('roomVoice', '');
        }
        writeVoice('stanza', offset, data);
      },
      done: (id) => setSetting('roomVoice', id),
    });
    const hush = () => {
      lull = null;
      autoAfter = Date.now() + AUTO_PAUSE_MS;
      guardia.hush();
    };
    const sing = (song: Song, min: number) => {
      const mine = (lull = { song, until: Date.now() + min * 60000 });
      songPath(song)
        .then((path) => {
          if (lull !== mine) return;
          if (!path) throw new Error('manca');
          echo.reset();
          lullVolume = SONG_VOLUME;
          guardia.play(path, lullVolume);
        })
        .catch(() => {
          if (lull === mine) lull = null;
        });
    };
    /** Due volte al secondo: fine della musica, volume, partenza da sola. */
    const followSong = (noisy: boolean) => {
      const now = Date.now();
      if (lull && now > lull.until) hush();
      if (lull && echo.tooLoud && lullVolume > 0.1) {
        lullVolume *= 0.7;
        guardia.setPlayVolume(lullVolume);
        echo.reset();
      }
      // Senza riconoscimento del pianto vale ogni rumore che dura.
      if (auto && !lull && noisy && now > autoAfter && (score < 0 || score >= CRY)) sing(auto.song, auto.min);
    };
    let full = false;
    let saved = 0;
    let power = guardia.getBattery();
    const canRecord = guardia.canRecord();
    const recordState = (): RecordState => {
      if (!canRecord) return 'unable';
      return full && getSettings().record !== 'no' ? 'space' : getSettings().record;
    };
    let handover: { since: number; bytes: number; done: (ok: boolean) => void } | null = null;
    let handoverAt = 0;
    const applyRecord = () =>
      guardia.record(folder, full || !folder ? 'no' : getSettings().record, BEFORE_MS, AFTER_MS);
    /** Diario e filmati cominciano qui, e da qui continuano anche se il collegamento cade. */
    const begin = () => {
      if (folder) return;
      log.restart(Date.now());
      folder = openSession(log.id);
      applyRecord();
    };
    const setRecord = (mode: RecordMode) => {
      setSetting('record', mode);
      applyRecord();
    };
    const setZoom = (factor: number) => {
      zoom = factor;
      guardia.setZoom(factor);
    };
    /** Chiude i file aperti, così si possono copiare subito, e riprende a registrare. */
    const cut = () => {
      if (!canRecord || handover) return;
      guardia.record(folder, 'no', BEFORE_MS, AFTER_MS);
      applyRecord();
    };
    const endHandover = (ok: boolean) => {
      const h = handover;
      handover = null;
      h?.done(ok);
    };
    const followHandover = () => {
      if (!handover) return;
      const now = Date.now();
      const { left, asked } = session.outgoing;
      handover.bytes = Math.max(handover.bytes, left);
      handoverAt = handover.bytes ? 1 - left / handover.bytes : 0;
      const idle = now - Math.max(handover.since, asked);
      if (
        !session.listeners.some((l) => l.connected) ||
        (!left && now - handover.since > 1500) ||
        idle > HANDOVER_IDLE_MS ||
        now - handover.since > HANDOVER_MAX_MS
      )
        endHandover(true);
    };
    const checkSpace = () => {
      const now = guardia.freeSpace() < MIN_FREE;
      if (now === full || handover) return;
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
    // Si esegue per ultima: la chiusura dei file aggiunge gli ultimi filmati al diario.
    undo.push(() => {
      guardia
        .recordEnd()
        .catch(() => {})
        .then(() => {
          segments.remove();
          if (folder && log.levels.length > 5) saveSession('baby', log.toData());
        });
    });

    const session = new BabySession({
      log,
      read: (id, offset, length) => guardia.readChunk(nativePath(segmentFile(log.id, id).uri), offset, length),
      fineLevels: () => guardia.takeLevels(),
      status: () => ({
        zoom,
        record: recordState(),
        tools: true,
        lull: lull?.song ?? null,
        voice: getSettings().roomVoice,
        // A schermo spento non si può illuminare niente.
        light: AppState.currentState === 'active' ? light : null,
        cry: Math.round(score * 100) / 100,
        move: Math.round(guardia.motion() * 1000) / 1000,
      }),
      clean: (level) => {
        score = guardia.cry();
        return echo.clean(level, guardia.playLevel());
      },
      crying: () => (score < 0 ? null : score >= CRY),
      onJoin: begin,
      onSay: (pcm) => {
        talkedAt = Date.now();
        guardia.say(pcm);
      },
      onVoice: (m) => voice.handle(m),
      onCommand: (c) => {
        if (c.t === 'zoom') setZoom(c.v);
        else if (c.t === 'rec') setRecord(c.v);
        else if (c.t === 'cut') cut();
        else if (c.t === 'light') light = c.on;
        else if (c.t === 'lull') sing(c.v, c.min);
        else if (c.t === 'hush') hush();
        else if (c.t === 'auto') auto = c.v && { song: c.v, min: c.min };
        else log.sensitivity = c.v;
      },
      onLevel: (noisy) => {
        if (noisy) guardia.mark();
        followSong(noisy);
        feed.push([session.level, session.level]);
      },
      rtc,
      key,
      stream,
      now: Date.now,
      battery: () => (power = guardia.getBattery()),
      zeroMeansDead: Platform.OS === 'android',
      onChange: () =>
        onView({
          code,
          digits: code && codesOpen ? codes.digits : null,
          battery: power.level,
          charging: power.charging,
          handover: handover ? handoverAt : null,
          lull: lull?.song ?? null,
          light,
          talking: Date.now() - talkedAt < TALK_MS,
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

    const doors = [await openMainDoor((s) => session.accept(s))];
    undo.push(() => doors.forEach((d) => d.close()));
    port = doors[0]!.port;
    refreshCode();
    // Il genitore cerca solo su questa porta: se è occupata resta il QR.
    await openDoor(CODE_PORT, (s) => codes.accept(s)).then(
      (d) => {
        codesOpen = true;
        doors.push(d);
        undo.push(() => codes.stop());
      },
      () => {},
    );

    const sub = guardia.addListener('onTick', () => {
      if (++ticks % 6 === 0) refreshCode();
      session.tick();
      codes.tick();
      doors.forEach((d) => d.follow());
      followHandover();
      if (ticks % 60 === 0) {
        checkSpace();
        if (folder && ticks - saved >= 60) saveSession('baby', log.toData());
        saved = ticks;
      }
    });
    undo.push(
      () => sub.remove(),
      () => endHandover(false),
    );
    return {
      stop,
      setVideo: (on) => camera.set(on),
      flip: () => camera.flip(),
      setRecord,
      setLight: (on) => {
        light = on;
      },
      hush,
      handOver: () =>
        new Promise((done) => {
          endHandover(false);
          handoverAt = 0;
          handover = { since: Date.now(), bytes: 0, done };
          if (canRecord) guardia.record(folder, 'no', BEFORE_MS, AFTER_MS);
        }),
      keepGoing() {
        if (!handover) return;
        endHandover(false);
        applyRecord();
      },
    };
  } catch (e) {
    stop();
    throw e;
  }
}
