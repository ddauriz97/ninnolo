import { AppState, PermissionsAndroid, Platform } from 'react-native';
import guardia from '../modules/guardia';
import { LogData, Segment, awaitsClip } from './core/log';
import { NoiseDetector, Sensitivity } from './core/noise';
import { ParentSession, ParentState, VideoState } from './core/parent';
import { decodePairing } from './core/protocol';
import { RecordMode, RecordState } from './core/rtc';
import { LevelFeed } from './feed';
import { t } from './i18n';
import { cleanSessions, isLocal, saveSession, writeChunk } from './recordings';
import { getSettings, settingsReady } from './settings';
import { connectTcp, deviceId, rtc, savePairing } from './platform';

const SNOOZE_MS = 60000;
const LOW_BATTERY = 0.15;
/** Quante volte riprovare un filmato che non è arrivato. */
const COPY_TRIES = 3;
/** Alla fine dell'ascolto: quanto aspettare un filmato che non arriva o un collegamento caduto. */
const LAST_CLIP_MS = 30000;
const LAST_LINK_MS = 15000;
/** Il rumore è finito dopo questo silenzio: un pianto ha le sue pause. */
const NOISE_TAIL_MS = 5000;
const NEVER_MS = 24 * 3600 * 1000;

export interface ParentView {
  state: ParentState;
  everLive: boolean;
  waitingMs: number;
  battery: number;
  charging: boolean;
  micSilent: boolean;
  lowVolume: boolean;
  /** Volume dell'allarme, da 0 a 1. */
  alarmVolume: number;
  alarm: boolean;
  /** Quando suonerà l'allarme, se l'audio non torna. */
  alarmAt: number | null;
  /** L'allarme è stato zittito e suonerà di nuovo ad `alarmAt`. */
  snoozed: boolean;
  /** Ultimo istante in cui il bimbo si sentiva. */
  lostAt: number;
  lastLoss: { at: number; seconds: number } | null;
  /** Inizio del rumore in corso; zero se non c'è. */
  noiseSince: number;
  video: VideoState;
  videoTrack: any;
  record: RecordState;
  log: LogData | null;
  /** Filmato in arrivo, da 0 a 1. */
  download: { id: string; fraction: number } | null;
  /** 'copying': l'ascolto è finito e arrivano gli ultimi filmati. 'done': si può chiudere. */
  phase: 'listening' | 'copying' | 'done';
  /** Copia della registrazione completa, da 0 a 1; null se non è in corso. */
  wholeCopy: number | null;
}

export interface ParentControls {
  stop(): void;
  /** Smette di ascoltare, copia gli ultimi filmati e salva la notte. */
  finish(): void;
  /** Copia tutta la registrazione completa; falso se non ci riesce. */
  copyWhole(): Promise<boolean>;
  snooze(): void;
  setMuted(v: boolean): void;
  setVibrate(v: boolean): void;
  setSensitivity(s: Sensitivity): void;
  setRecord(mode: RecordMode): void;
  /** Porta un filmato su questo telefono; falso se non è più disponibile. */
  fetch(s: Segment): Promise<boolean>;
}

export async function startParent(
  code: string,
  feed: LevelFeed,
  onView: (v: ParentView) => void,
): Promise<ParentControls> {
  const pairing = decodePairing(code);
  if (!pairing) throw new Error(t('notNinnolo'));
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS').catch(() => {});
  }
  const id = await deviceId();
  await settingsReady;
  guardia.setSound(getSettings().sound);
  guardia.setFollowRinger(getSettings().silent === 'buzz');
  cleanSessions(Number(getSettings().keepDays)).catch(() => {});

  const startedAt = Date.now();
  const noise = new NoiseDetector(getSettings().sensitivity);
  let vibrate = getSettings().notify !== 'audio';
  let muted = getSettings().notify === 'buzz';
  let download: ParentView['download'] = null;
  /** Tentativi per ogni filmato; quelli in viaggio stanno anche in `coming`. */
  const tries = new Map<string, number>();
  const coming = new Set<string>();
  let phase: ParentView['phase'] = 'listening';
  let finishAt = 0;
  let wholeCopy: number | null = null;
  let following: ((id: string, fraction: number) => void) | null = null;
  let alarm = false;
  let alarmAt: number | null = null;
  let snoozed = false;
  /** L'attesa lunga di quando il monitor è stato fermato di proposito è già partita. */
  let stopArmed = false;
  let batteryWarned = false;
  let volume = 1;
  let alarmVolume = 1;
  let ticks = 0;
  let lastLive = 0;
  let noiseSince = 0;
  let noiseUntil = 0;
  let lastLoss: ParentView['lastLoss'] = null;

  const session = new ParentSession({
    rtc,
    pairing,
    id,
    name: Platform.OS === 'ios' ? 'iPhone' : 'Android',
    now: Date.now,
    connect: connectTcp,
    onHeartbeat: (h) => feed.push(h.fine.length ? h.fine : [h.level, h.level]),
    write: (s, offset, data) => writeChunk(session.log.data!.id, s, offset, data),
    onProgress: (s, fraction) => {
      download = fraction < 1 ? { id: s.id, fraction } : null;
      following?.(s.id, fraction);
    },
    onLog: () => copyClips(),
    onChange: () => {
      const hb = session.heartbeat;
      onView({
        state: session.state,
        everLive: session.everLive,
        waitingMs: Date.now() - startedAt,
        battery: hb?.battery ?? -1,
        charging: hb?.charging ?? false,
        micSilent: hb?.mic === 'silent',
        lowVolume: !muted && volume < 0.25,
        alarmVolume,
        alarm,
        alarmAt: alarm ? null : alarmAt,
        snoozed,
        lostAt: lastLive,
        lastLoss,
        noiseSince,
        video: session.video,
        videoTrack: session.videoTrack,
        record: hb?.record ?? 'no',
        log: session.log.data,
        download,
        phase,
        wholeCopy,
      });
    },
  });

  const save = () => {
    const log = session.log.data;
    if (log && log.levels.length > 5) saveSession('parent', log);
  };

  const copyClips = () => {
    const log = session.log.data;
    if (!log || !getSettings().copyClips) return;
    for (const s of log.segments) {
      if (s.kind !== 'clip' || coming.has(s.id) || (tries.get(s.id) ?? 0) >= COPY_TRIES) continue;
      if (isLocal(log.id, s)) continue;
      coming.add(s.id);
      tries.set(s.id, (tries.get(s.id) ?? 0) + 1);
      session.downloads.get(s, false).then((ok) => {
        coming.delete(s.id);
        if (ok) save();
        else download = null;
      });
    }
  };

  /** Finito l'ascolto si aspettano solo i filmati che possono ancora arrivare. */
  const followFinish = (now: number) => {
    const log = session.log.data;
    if (session.healthy()) lastLive = now;
    const late = now - finishAt;
    const waiting =
      !!log &&
      getSettings().copyClips &&
      now - lastLive < LAST_LINK_MS &&
      (coming.size > 0 ||
        late < 2500 ||
        (late < LAST_CLIP_MS &&
          ['clip', 'full'].includes(session.heartbeat?.record ?? 'no') &&
          log.events.some((e) => awaitsClip(log, e))));
    if (waiting) return;
    phase = 'done';
    save();
  };

  let sentSensitivity = false;
  const onTick = () => {
    session.tick();
    const now = Date.now();
    if (ticks % 4 === 0) {
      volume = guardia.getVolume();
      alarmVolume = guardia.getAlarmVolume();
    }
    // Ogni mezzo minuto: se il telefono si spegne, la notte fin qui non si perde.
    if (++ticks % 60 === 0) save();
    if (phase !== 'listening') {
      if (phase === 'copying') followFinish(now);
      return;
    }
    const after = Number(getSettings().alarmAfter) * 1000;
    if (!session.healthy()) {
      sentSensitivity = false;
      noiseSince = 0;
      if (!lastLive) return;
      alarmAt ??= lastLive + after;
      const wait = Number(getSettings().stopAfter) * 1000;
      if (session.state === 'stopped' && !stopArmed && wait) {
        // L'ha fermato qualcuno: c'è il tempo di tornare qui prima che suoni.
        stopArmed = true;
        alarmAt = now + wait;
        guardia.arm(wait);
        guardia.buzz();
      }
      return;
    }
    alarmAt = null;
    snoozed = false;
    if (!sentSensitivity) {
      sentSensitivity = true;
      session.command({ t: 'sens', v: noise.sensitivity });
    }

    if (!lastLive) {
      // L'allarme si arma solo dopo il primo collegamento riuscito.
      guardia.arm(after);
      savePairing(code);
    } else if (stopArmed) {
      stopArmed = false;
      guardia.arm(after);
    } else if (now - lastLive > 3000) {
      lastLoss = { at: lastLive, seconds: Math.round((now - lastLive) / 1000) };
    }
    lastLive = now;
    guardia.beat();

    const hb = session.heartbeat!;
    if (noise.push(hb.level, now)) {
      noiseSince ||= now;
      if (vibrate) guardia.buzz();
    }
    if (noise.isLoud(hb.level)) noiseUntil = now + NOISE_TAIL_MS;
    if (now > noiseUntil) noiseSince = 0;
    const low = hb.battery >= 0 && hb.battery <= LOW_BATTERY && !hb.charging;
    if (low && !batteryWarned) guardia.buzz();
    batteryWarned = low;
  };

  guardia.start('parent', t('parentActive'), t('parentActiveHint'));
  session.setMuted(muted);
  // A schermo spento il video si ferma da solo: risparmia batteria su entrambi.
  session.setWatching(AppState.currentState === 'active');
  const subs = [
    AppState.addEventListener('change', (s) => session.setWatching(phase === 'listening' && s === 'active')),
    guardia.addListener('onTick', onTick),
    guardia.addListener('onAlarm', (e) => {
      alarm = e.active;
    }),
  ];

  return {
    stop() {
      subs.forEach((s) => s.remove());
      session.stop();
      guardia.stop();
      save();
    },
    finish() {
      if (phase !== 'listening') return;
      phase = 'copying';
      finishAt = Date.now();
      // Da qui il silenzio è voluto: l'allarme non deve più suonare.
      guardia.arm(NEVER_MS);
      guardia.beat();
      session.setMuted(true);
      session.setWatching(false);
      session.command({ t: 'cut' });
      save();
    },
    async copyWhole() {
      const log = session.log.data;
      if (!log || wholeCopy !== null) return false;
      const parts = log.segments.filter((s) => s.kind === 'full' && !isLocal(log.id, s));
      const total = parts.reduce((n, s) => n + s.bytes, 0);
      let before = 0;
      let all = parts.length > 0;
      wholeCopy = 0;
      for (const s of parts) {
        following = (id, fraction) => {
          if (id === s.id) wholeCopy = (before + s.bytes * fraction) / total;
        };
        if (!(await session.downloads.get(s, false))) all = false;
        before += s.bytes;
      }
      following = null;
      wholeCopy = null;
      save();
      return all;
    },
    snooze() {
      guardia.snooze(SNOOZE_MS);
      alarmAt = Date.now() + SNOOZE_MS;
      snoozed = true;
    },
    setMuted(v) {
      muted = v;
      session.setMuted(v);
    },
    setVibrate: (v) => {
      vibrate = v;
    },
    setSensitivity: (s) => {
      noise.sensitivity = s;
      sentSensitivity = false;
    },
    setRecord: (v) => session.command({ t: 'rec', v }),
    async fetch(s) {
      const log = session.log.data;
      if (!log) return false;
      if (isLocal(log.id, s)) return true;
      const ok = await session.downloads.get(s, true);
      download = null;
      if (ok) save();
      return ok;
    },
  };
}
