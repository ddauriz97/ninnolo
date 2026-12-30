import { AppState } from 'react-native';
import { MediaStream, mediaDevices } from 'react-native-webrtc';

export interface CameraView {
  state: 'off' | 'starting' | 'on' | 'denied' | 'error';
  url: string | null;
  front: boolean;
}

/**
 * Fotocamera del telefono del bimbo. Android e iOS la tolgono alle app in background,
 * quindi si spegne quando lo schermo si blocca e si riaccende al ritorno.
 */
export class Camera {
  view: CameraView = { state: 'off', url: null, front: false };
  private wanted = false;
  private stream: MediaStream | null = null;
  private work: Promise<void> = Promise.resolve();
  private background = false;
  private sub = AppState.addEventListener('change', (s) => {
    const hidden = s === 'background' ? true : s === 'active' ? false : this.background;
    // Una tendina o un avviso di sistema non toglie la fotocamera: niente riavvio.
    if (hidden === this.background) return;
    this.background = hidden;
    this.sync(true);
  });

  constructor(private onTrack: (track: any | null, paused: boolean) => Promise<void>) {}

  set(on: boolean) {
    this.wanted = on;
    this.sync(false);
  }

  flip() {
    this.view = { ...this.view, front: !this.view.front };
    this.sync(true);
  }

  close() {
    this.wanted = false;
    this.sub.remove();
    this.sync(false);
  }

  /** Un'operazione alla volta: la stessa fotocamera non si può aprire due volte. */
  private sync(restart: boolean) {
    this.work = this.work.then(() => this.apply(restart)).catch(() => {});
  }

  private async apply(restart: boolean) {
    const on = this.wanted && !this.background;
    if (this.stream && (!on || restart)) {
      const old = this.stream;
      this.stream = null;
      this.view = { ...this.view, state: 'off', url: null };
      await this.onTrack(null, this.wanted);
      old.getTracks().forEach((t) => t.stop());
      old.release();
    }
    if (!on) {
      this.view = { ...this.view, state: 'off', url: null };
      await this.onTrack(null, this.wanted);
      return;
    }
    if (this.stream) return;
    this.view = { ...this.view, state: 'starting' };
    try {
      this.stream = await mediaDevices.getUserMedia({
        video: {
          facingMode: this.view.front ? 'user' : 'environment',
          // Più grande di quanto si trasmette: lo zoom ritaglia da qui, senza sgranare.
          width: 1920,
          height: 1080,
          frameRate: 15,
        },
      });
      const track = this.stream.getVideoTracks()[0] ?? null;
      // Zoom e registrazione, nel codice nativo.
      track?._setVideoEffects(['obiettivo']);
      this.view = { ...this.view, state: 'on', url: this.stream.toURL() };
      await this.onTrack(track, false);
    } catch (e: any) {
      const denied = /permission|denied|NotAllowed|Security/i.test(`${e?.name} ${e?.message ?? e}`);
      this.view = { ...this.view, state: denied ? 'denied' : 'error', url: null };
    }
  }
}
