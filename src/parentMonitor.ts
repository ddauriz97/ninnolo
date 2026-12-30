import { AppState, PermissionsAndroid, Platform } from 'react-native';
import guardia from '../modules/guardia';
import { History, NoiseDetector, Sensitivity } from './core/noise';
import { ParentSession, ParentState, VideoState } from './core/parent';
import { decodePairing } from './core/protocol';
import { connectTcp, deviceId, rtc, savePairing } from './platform';

/** Secondi senza audio dopo i quali suona l'allarme. */
export const ALARM_MS = 10000;
const SNOOZE_MS = 60000;
const LOW_BATTERY = 0.15;

export interface ParentView {
  state: ParentState;
  everLive: boolean;
  waitingMs: number;
  levels: number[];
  battery: number;
  charging: boolean;
  micSilent: boolean;
  lowVolume: boolean;
  alarm: boolean;
  lastLoss: { at: number; seconds: number } | null;
  noiseAt: number;
  video: VideoState;
  videoTrack: any;
}

export interface ParentControls {
  stop(): void;
  snooze(): void;
  setMuted(v: boolean): void;
  setVibrate(v: boolean): void;
  setSensitivity(s: Sensitivity): void;
}

export async function startParent(
  code: string,
  onView: (v: ParentView) => void,
): Promise<ParentControls> {
  const pairing = decodePairing(code);
  if (!pairing) throw new Error('QR non valido');
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS').catch(() => {});
  }
  const id = await deviceId();

  const startedAt = Date.now();
  const noise = new NoiseDetector('media');
  const history = new History(48);
  let vibrate = true;
  let muted = false;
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
    onChange: () => {
      const hb = session.heartbeat;
      onView({
        state: session.state,
        everLive: session.everLive,
        waitingMs: Date.now() - startedAt,
        levels: history.levels,
        battery: hb?.battery ?? -1,
        charging: hb?.charging ?? false,
        micSilent: hb?.mic === 'silent',
        lowVolume: !muted && volume < 0.25,
        alarm,
        lastLoss,
        noiseAt,
        video: session.video,
        videoTrack: session.videoTrack,
      });
    },
  });

  const onTick = () => {
    session.tick();
    const now = Date.now();
    if (ticks++ % 4 === 0) volume = guardia.getVolume();
    history.push(session.healthy() ? (session.heartbeat?.level ?? 0) : 0);
    if (!session.healthy()) return;

    if (!lastLive) {
      // L'allarme si arma solo dopo il primo collegamento riuscito.
      guardia.arm(ALARM_MS);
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

  guardia.start('parent', 'Ninnolo è attiva', 'Stai ascoltando la stanza del bimbo.');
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
    },
  };
}
