import { AppState, PermissionsAndroid, Platform } from 'react-native';
import guardia from '../modules/guardia';
import { LogData, Segment, awaitsClip, endAt } from './core/log';
import { NoiseDetector, Sensitivity, THRESHOLD_DB, toDb } from './core/noise';
import { ParentSession, ParentState, VideoState } from './core/parent';
import { neighbours } from './core/code';
import { decodePairing, isPrivateIPv4 } from './core/protocol';
import { MAX_VOICE, MotionDetector, Song } from './core/room';
import { CRY, RecordMode, RecordState } from './core/rtc';
import { LevelFeed } from './feed';
import { clock, t } from './i18n';
import { cleanSessions, isLocal, saveSession, writeChunk } from './recordings';
import { getSettings, setSetting, settingsReady } from './settings';
import { readVoice, voiceSize, writeVoice } from './sounds';
import { connectTcp, deviceId, rtc, savePairing } from './platform';

const SNOOZE_MS = 60000;
const LOW_BATTERY = 0.15;
/** Dopo tanto così senza collegamento si cerca il telefono del bimbo anche ad altri indirizzi, e poi ogni tanto. */
const SEARCH_AFTER_MS = 12000;
/** Quanti indirizzi alla volta. */
const GROUP = 64;
/** Quante volte riprovare un filmato che non è arrivato. */
const COPY_TRIES = 3;
/** Alla fine dell'ascolto: quanto aspettare un filmato che non arriva o un collegamento caduto. */
const LAST_CLIP_MS = 12000;
const LAST_LINK_MS = 15000;
/** Un filmato che non avanza da tanto così non si aspetta più. */
const STUCK_MS = 20000;
/** Il rumore è finito dopo questo silenzio: un pianto ha le sue pause. */
const NOISE_TAIL_MS = 5000;
/** Un pianto ha le sue pause: per tanto così lo si considera ancora in corso. */
const CRY_TAIL_MS = 6000;
const now = () => Date.now();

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
  /** Il rumore in corso sembra pianto; null se la stanza non lo sa riconoscere. */
  cry: boolean | null;
  /** Il bimbo si muove senza far rumore (solo se lo si è chiesto). */
  moving: boolean;
  /** Falso se l'app nella stanza è vecchia: niente voce, ninna nanna e luce. */
  tools: boolean;
  lull: Song | null;
  light: boolean | null;
  /** La registrazione della voce sta andando nella stanza. */
  voiceSending: boolean;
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
  setLight(on: boolean): void;
  sing(): void;
  hush(): void;
  /** Le scelte sulla ninna nanna sono cambiate. */
  syncSong(): void;
  /** Parla nella stanza finché non si richiama con false. Falso se il microfono non si può usare. */
  talk(on: boolean): Promise<boolean>;
  /** Registra la propria voce per la ninna nanna. */
  recordVoice(on: boolean): Promise<boolean>;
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
  /** Ultimo istante in cui è arrivato un pezzo di filmato. */
  let movedAt = 0;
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
  const motion = new MotionDetector();
  /** Ultimo istante in cui il rumore sembrava pianto. */
  let cryAt = 0;
  /** Un rumore che per ora non merita un avviso: si decide mentre dura. */
  let pending = false;
  let talking = false;
  /** Pezzi della registrazione in corso; null se non si registra. */
  let voiceBytes: number | null = null;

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
      movedAt = now();
      download = fraction < 1 ? { id: s.id, fraction } : null;
      following?.(s.id, fraction);
    },
    onLog: () => copyClips(),
    readVoice,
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
        cry: !hb || hb.cry < 0 ? null : now() - cryAt < CRY_TAIL_MS,
        moving: getSettings().onMove && !noiseSince && now() - motion.lastAt < 5000,
        tools: hb?.tools ?? false,
        lull: hb?.lull ?? null,
        light: hb?.light ?? null,
        voiceSending: session.voice.busy,
        video: session.video,
        videoTrack: session.videoTrack,
        record: hb?.record ?? 'no',
        log: diary(),
        download,
        phase,
        wholeCopy,
      });
    },
  });

  /** Finito l'ascolto conta solo quello che è successo fino a lì. */
  function diary() {
    const log = session.log.data;
    return log && finishAt ? endAt(log, finishAt) : log;
  }

  const save = () => {
    const log = diary();
    if (log && log.levels.length > 5) saveSession('parent', log);
  };

  const copyClips = () => {
    const log = diary();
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
    const log = diary();
    if (session.healthy()) lastLive = now;
    const late = now - finishAt;
    const waiting =
      !!log &&
      getSettings().copyClips &&
      now - lastLive < LAST_LINK_MS &&
      ((coming.size > 0 && now - Math.max(movedAt, finishAt) < STUCK_MS) ||
        late < 2500 ||
        (late < LAST_CLIP_MS &&
          ['clip', 'full'].includes(session.heartbeat?.record ?? 'no') &&
          log.events.some((e) => awaitsClip(log, e))));
    if (waiting) return;
    phase = 'done';
    save();
  };

  /** Avvisa secondo le scelte: vibrazione, e notifica se l'app non è davanti. */
  const warn = (title: 'noticeCry' | 'noticeTitle' | 'noticeMove') => {
    // Un movimento non si sente: vibra anche per chi ha scelto solo l'audio.
    if (vibrate || title === 'noticeMove') guardia.buzz();
    if (getSettings().notice && AppState.currentState !== 'active')
      guardia.notice(t('noticeSetting'), t(title), t('noticeBody', { time: clock(now()) }));
  };
  const syncSong = () => {
    const { song, songMin, autoSong } = getSettings();
    session.command({ t: 'auto', v: autoSong ? song : null, min: Number(songMin) });
    sendVoice();
  };
  /** La stanza deve avere la registrazione prima che serva. */
  const sendVoice = () => {
    const { song, voiceId } = getSettings();
    const hb = session.heartbeat;
    if (song !== 'voice' || !voiceId || !hb?.tools || hb.voice === voiceId) return;
    const size = voiceSize('mia');
    if (size) session.voice.start(voiceId, Math.min(size, MAX_VOICE));
  };
  /** Mentre si parla non si ascolta: la propria voce tornerebbe indietro. */
  const applyMuted = () => session.setMuted(muted || talking || voiceBytes !== null);
  const microphone = async (): Promise<boolean> => {
    if (Platform.OS === 'android') {
      const ok = await PermissionsAndroid.request('android.permission.RECORD_AUDIO').catch(() => 'denied');
      if (ok !== 'granted') return false;
    } else {
      const { requestMicrophonePermissionsAsync } = await import('expo-camera').then((m) => m.Camera);
      if (!(await requestMicrophonePermissionsAsync().catch(() => ({ granted: false }))).granted) return false;
    }
    return true;
  };

  let searchedAt = 0;
  /** Tornando sulla Wi-Fi il telefono del bimbo può avere un altro indirizzo: si cerca chi risponde sulla sua porta. */
  const search = async () => {
    searchedAt = Infinity;
    try {
      const own = guardia.getAddresses().filter(isPrivateIPv4);
      const hosts = neighbours(own).filter((h) => !pairing.addresses.includes(h));
      const found: string[] = [];
      for (let i = 0; i < hosts.length && !session.healthy() && phase === 'listening'; i += GROUP)
        found.push(...(await guardia.findOpen(hosts.slice(i, i + GROUP), pairing.port, 1500)));
      if (found.length) session.extra = found.slice(0, 4);
    } catch {
    } finally {
      searchedAt = Date.now();
    }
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
      if (session.state !== 'stopped' && now - Math.max(lastLive, searchedAt) > SEARCH_AFTER_MS) search();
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
      syncSong();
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
    if (hb.cry >= CRY) cryAt = now;
    if (noise.push(hb.level, now)) {
      noiseSince ||= now;
      pending = true;
    }
    if (noise.isLoud(hb.level)) noiseUntil = now + NOISE_TAIL_MS;
    if (now > noiseUntil) {
      noiseSince = 0;
      pending = false;
    }
    const cry = now - cryAt < CRY_TAIL_MS;
    // Il riconoscimento può sbagliare: un rumore forte avvisa sempre, e senza riconoscimento avvisa ogni rumore.
    if (pending && (getSettings().notCry === 'always' || hb.cry < 0 || cry || toDb(hb.level) >= THRESHOLD_DB.bassa)) {
      pending = false;
      warn(cry ? 'noticeCry' : 'noticeTitle');
    }
    if (motion.push(hb.move, now) && getSettings().onMove && !noiseSince) warn('noticeMove');
    if (ticks % 4 === 0) sendVoice();
    const low = hb.battery >= 0 && hb.battery <= LOW_BATTERY && !hb.charging;
    if (low && !batteryWarned) guardia.buzz();
    batteryWarned = low;
  };

  guardia.start('parent', t('parentActive'), t('parentActiveHint'));
  applyMuted();
  // A schermo spento il video si ferma da solo: risparmia batteria su entrambi.
  session.setWatching(AppState.currentState === 'active');
  const stopMic = () => {
    guardia.capture(false);
    // Meno di un secondo è un tocco per sbaglio, non una registrazione.
    if (voiceBytes !== null) setSetting('voiceId', voiceBytes > 32000 ? `v${now()}` : '');
    talking = false;
    voiceBytes = null;
    applyMuted();
    sendVoice();
  };
  /** Il pulsante si può lasciare prima che il microfono sia pronto. */
  let wanted = 0;
  const startMic = async (what: 'talk' | 'voice') => {
    const mine = ++wanted;
    if (!(await microphone())) return false;
    if (mine !== wanted) return true;
    if (what === 'voice') {
      session.voice.cancel();
      setSetting('voiceId', '');
    }
    talking = what === 'talk';
    voiceBytes = what === 'voice' ? 0 : null;
    applyMuted();
    if (guardia.capture(true)) return true;
    stopMic();
    return false;
  };
  const subs = [
    AppState.addEventListener('change', (s) => {
      session.setWatching(phase === 'listening' && s === 'active');
      if (s === 'active') guardia.clearNotice();
      // Bloccando il telefono mentre si parla, il pulsante non si rilascia più da solo.
      else if (talking || voiceBytes !== null) stopMic();
    }),
    guardia.addListener('onCapture', (e) => {
      if (talking) session.say(e.pcm);
      else if (voiceBytes !== null) {
        if (voiceBytes + 3200 > MAX_VOICE) return stopMic();
        writeVoice('mia', voiceBytes, e.pcm);
        voiceBytes += (e.pcm.length / 4) * 3 - (e.pcm.endsWith('==') ? 2 : e.pcm.endsWith('=') ? 1 : 0);
      }
    }),
    guardia.addListener('onTick', onTick),
    guardia.addListener('onAlarm', (e) => {
      alarm = e.active;
    }),
  ];

  return {
    stop() {
      wanted++;
      guardia.capture(false);
      guardia.clearNotice();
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
      guardia.disarm();
      session.setMuted(true);
      session.setWatching(false);
      session.command({ t: 'cut' });
      save();
    },
    async copyWhole() {
      const log = diary();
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
      applyMuted();
    },
    setVibrate: (v) => {
      vibrate = v;
    },
    setSensitivity: (s) => {
      noise.sensitivity = s;
      sentSensitivity = false;
    },
    setRecord: (v) => session.command({ t: 'rec', v }),
    setLight: (on) => session.command({ t: 'light', on }),
    sing() {
      const { song, songMin } = getSettings();
      session.command({ t: 'lull', v: song, min: Number(songMin) });
    },
    hush: () => session.command({ t: 'hush' }),
    syncSong,
    async talk(on) {
      if (on) return startMic('talk');
      wanted++;
      if (talking) stopMic();
      return true;
    },
    async recordVoice(on) {
      if (on) return startMic('voice');
      wanted++;
      if (voiceBytes !== null) stopMic();
      return true;
    },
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
