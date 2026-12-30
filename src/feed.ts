/** Livelli sonori per l'onda, separati dal resto della schermata per non ridisegnarla. */
export class LevelFeed {
  private listeners = new Set<(levels: number[]) => void>();
  push(levels: number[]) {
    this.listeners.forEach((f) => f(levels));
  }
  subscribe(f: (levels: number[]) => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
}
