export type Sensitivity = 'bassa' | 'media' | 'alta';

export const THRESHOLD_DB: Record<Sensitivity, number> = { bassa: -18, media: -28, alta: -38 };

export const toDb = (level: number) => (level > 0 ? Math.max(-100, 20 * Math.log10(level)) : -100);

/** Avvisa se il rumore dura: 3 letture forti su 6 (circa 3 secondi), poi una pausa. */
export class NoiseDetector {
  private recent: boolean[] = [];
  private quietUntil = 0;

  constructor(
    public sensitivity: Sensitivity = 'media',
    private pauseMs = 15000,
  ) {}

  isLoud(level: number): boolean {
    return toDb(level) >= THRESHOLD_DB[this.sensitivity];
  }

  push(level: number, now: number): boolean {
    this.recent.push(this.isLoud(level));
    if (this.recent.length > 6) this.recent.shift();
    if (now < this.quietUntil || this.recent.filter(Boolean).length < 3) return false;
    this.quietUntil = now + this.pauseMs;
    this.recent = [];
    return true;
  }
}
