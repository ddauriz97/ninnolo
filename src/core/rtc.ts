/** Il minimo di WebRTC che usiamo, uguale su telefono e nei test. */
export interface Rtc {
  createPeer(): any;
  description(type: 'offer' | 'answer', sdp: string): any;
  candidate(c: any): any;
}

export const on = (target: any, event: string, cb: (e: any) => void) =>
  target.addEventListener(event, cb);

/** Mette in coda i candidati ICE arrivati prima della descrizione remota. */
export class IceQueue {
  private queue: any[] = [];
  private ready = false;
  constructor(private pc: any, private rtc: Rtc) {}
  add(c: any) {
    if (this.ready) this.apply(c);
    else if (this.queue.length < 100) this.queue.push(c);
  }
  flush() {
    this.ready = true;
    this.queue.splice(0).forEach((c) => this.apply(c));
  }
  private apply(c: any) {
    // Un candidato non valido si ignora: ne arrivano altri.
    Promise.resolve()
      .then(() => this.pc.addIceCandidate(this.rtc.candidate(c)))
      .catch(() => {});
  }
}

export async function findStat(pc: any, match: (r: any) => boolean): Promise<any | null> {
  const report = await pc.getStats();
  let found: any = null;
  report.forEach((r: any) => {
    if (!found && match(r)) found = r;
  });
  return found;
}

/** Dati che il telefono del bimbo manda due volte al secondo. */
export interface Heartbeat {
  level: number;
  mic: 'ok' | 'silent' | 'dead';
  battery: number;
  charging: boolean;
}

export function parseHeartbeat(data: unknown): Heartbeat | 'bye' | null {
  if (typeof data !== 'string' || data.length > 500) return null;
  try {
    const m = JSON.parse(data);
    if (m.t === 'bye') return 'bye';
    if (m.t !== 'hb') return null;
    return {
      level: typeof m.level === 'number' ? Math.min(1, Math.max(0, m.level)) : 0,
      mic: m.mic === 'ok' || m.mic === 'silent' ? m.mic : 'dead',
      battery: typeof m.battery === 'number' ? m.battery : -1,
      charging: m.charging === true,
    };
  } catch {
    return null;
  }
}
