import { AppState, PermissionsAndroid, Platform } from 'react-native';
import guardia from '../modules/guardia';
import { LogData, Segment } from './core/log';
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

export interface ParentView {
  state: ParentState;
  everLive: boolean;
  waitingMs: number;
  battery: number;
  charging: boolean;
  micSilent: boolean;
  lowVolume: boolean;
  alarm: boolean;
  lastLoss: { at: number; seconds: number } | null;
  noiseAt: number;
  video: VideoState;
  videoTrack: any;
  zoom: number;
  record: RecordState;
  log: LogData | null;
  /** Filmato in arrivo, da 0 a 1. */
  download: { id: string; fraction: number } | null;
}

export interface ParentControls {
  stop(): void;
  snooze(): void;
  setMuted(v: boolean): void;
  setVibrate(v: boolean): void;
  setSensitivity(s: Sensitivity): void;
  setZoom(factor: number): void;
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
  cleanSessions(Number(getSettings().keepDays)).catch(() => {});

  const startedAt = Date.now();
  const noise = new NoiseDetector(getSettings().sensitivity);
  let vibrate = getSettings().notify !== 'audio';
  let muted = getSettings().notify === 'buzz';
  let download: ParentView['download'] = null;
  const asked = new Set<string>();
  let alarm = false;
  let batteryWarned = false;
  let volume = 1;
  let ticks = 0;
  let lastLive = 0;
  let noiseAt = 0;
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
    },
    onLog: () => {
      const log = session.log.data!;
      if (!getSettings().copyClips) return;
      for (const s of log.segments) {
        if (s.kind !== 'clip' || asked.has(s.id)) continue;
        asked.add(s.id);
        if (isLocal(log.id, s)) continue;
        session.downloads.get(s, false).then((ok) => {
          if (ok) saveSession('parent', session.log.data!);
          else download = null;
        });
      }
    },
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
        alarm,
        lastLoss,
        noiseAt,
        video: session.video,
        videoTrack: session.videoTrack,
        zoom: hb?.zoom ?? 1,
        record: hb?.record ?? 'no',
        log: session.log.data,
        download,
      });
    },
  });

  let sentSensitivity = false;
  const onTick = () => {
    session.tick();
    const now = Date.now();
    if (ticks++ % 4 === 0) volume = guardia.getVolume();
    if (!session.healthy()) {
      sentSensitivity = false;
      return;
    }
    if (!sentSensitivity) {
      sentSensitivity = true;
      session.command({ t: 'sens', v: noise.sensitivity });
    }

    if (!lastLive) {
      // L'allarme si arma solo dopo il primo collegamento riuscito.
      guardia.arm(Number(getSettings().alarmAfter) * 1000);
      savePairing(code);
    } else if (now - lastLive > 3000) {
      lastLoss = { at: lastLive, seconds: Math.round((now - lastLive) / 1000) };
    }
    lastLive = now;
    guardia.beat();

    const hb = session.heartbeat!;
    if (noise.push(hb.level, now)) {
      noiseAt = now;
      if (vibrate) guardia.buzz();
    }
    const low = hb.battery >= 0 && hb.battery <= LOW_BATTERY && !hb.charging;
    if (low && !batteryWarned) guardia.buzz();
    batteryWarned = low;
  };

  guardia.start('parent', t('parentActive'), t('parentActiveHint'));
  session.setMuted(muted);
  // A schermo spento il video si ferma da solo: risparmia batteria su entrambi.
  session.setWatching(AppState.currentState === 'active');
  const subs = [
    AppState.addEventListener('change', (s) => session.setWatching(s === 'active')),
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
      const log = session.log.data;
      if (log && log.segments.some((s) => isLocal(log.id, s))) saveSession('parent', log);
    },
    snooze: () => guardia.snooze(SNOOZE_MS),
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
    setZoom: (v) => session.command({ t: 'zoom', v }),
    setRecord: (v) => session.command({ t: 'rec', v }),
    async fetch(s) {
      const log = session.log.data;
      if (!log) return false;
      if (isLocal(log.id, s)) return true;
      const ok = await session.downloads.get(s, true);
      download = null;
      if (ok) saveSession('parent', session.log.data!);
      return ok;
    },
  };
}
