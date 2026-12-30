import { PermissionsAndroid, Platform } from 'react-native';
import { mediaDevices } from 'react-native-webrtc';
import guardia from '../modules/guardia';
import { Camera, CameraView } from './camera';
import { BabySession } from './core/baby';
import { History } from './core/noise';
import { encodePairing, isPrivateIPv4, newKey } from './core/protocol';
import { listenTcp, rtc } from './platform';

export interface BabyView {
  /** Null finché il telefono non è su una rete locale. */
  code: string | null;
  levels: number[];
  micOk: boolean;
  camera: CameraView;
  listeners: { id: string; name: string; connected: boolean }[];
}

export interface BabyControls {
  stop(): void;
  setVideo(on: boolean): void;
  flip(): void;
}

export async function startBaby(
  video: boolean,
  onView: (v: BabyView) => void,
): Promise<BabyControls> {
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS').catch(() => {});
  }
  // I filtri da telefonata cancellerebbero i rumori lievi (su iPhone decide iOS).
  const stream = await mediaDevices.getUserMedia({
    audio: {
      googEchoCancellation: false,
      googNoiseSuppression: false,
      googHighpassFilter: false,
      googAutoGainControl: true,
    } as any,
  });

  const undo: (() => void)[] = [() => stream.getTracks().forEach((t) => t.stop())];
  const stop = () => undo.splice(0).reverse().forEach((f) => f());
  try {
    guardia.start('baby', 'Ninnolo è in ascolto', 'Questo telefono trasmette la stanza del bimbo.');
    undo.push(() => guardia.stop());

    const key = newKey();
    let port = 0;
    let code: string | null = null;
    let ticks = 0;
    const history = new History(48);
    const refreshCode = () => {
      const addresses = guardia.getAddresses().filter(isPrivateIPv4).slice(0, 8);
      code = port && addresses.length ? encodePairing({ key, port, addresses }) : null;
    };

    const session = new BabySession({
      rtc,
      key,
      stream,
      now: Date.now,
      battery: () => guardia.getBattery(),
      zeroMeansDead: Platform.OS === 'android',
      onChange: () =>
        onView({
          code,
          levels: history.levels,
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
    camera.set(video);

    const server = await listenTcp((s) => session.accept(s));
    undo.push(() => server.close());
    port = server.port;
    refreshCode();

    const sub = guardia.addListener('onTick', () => {
      if (++ticks % 6 === 0) refreshCode();
      history.push(session.level);
      session.tick();
    });
    undo.push(() => sub.remove());
    return { stop, setVideo: (on) => camera.set(on), flip: () => camera.flip() };
  } catch (e) {
    stop();
    throw e;
  }
}
