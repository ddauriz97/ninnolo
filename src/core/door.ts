/**
 * La porta su cui il telefono del bimbo aspetta gli altri.
 *
 * Quando la Wi-Fi cade e torna, Android la considera una rete nuova: una porta aperta prima
 * resta legata a quella vecchia e nessuno la trova più. Si riapre quindi a ogni cambio di rete,
 * con lo stesso numero, che l'altro telefono conosce già.
 */
export interface Listener {
  port: number;
  close(): void;
}

export class Door {
  private busy = false;
  private closed = false;

  private constructor(
    private listener: Listener,
    private network: string,
    private current: () => string,
    private reopen: (port: number) => Promise<Listener>,
  ) {}

  static async open(
    first: () => Promise<Listener>,
    reopen: (port: number) => Promise<Listener>,
    current: () => string,
  ): Promise<Door> {
    // Si legge prima di aprire: se la rete cambia nel frattempo, il giro dopo se ne accorge.
    const network = current();
    return new Door(await first(), network, current, reopen);
  }

  get port() {
    return this.listener.port;
  }

  /** Da chiamare spesso. Se la riapertura non riesce, ci riprova la volta dopo. */
  async follow() {
    const now = this.current();
    if (this.busy || this.closed || now === this.network) return;
    this.busy = true;
    try {
      this.listener.close();
      const fresh = await this.reopen(this.listener.port);
      if (this.closed) fresh.close();
      this.listener = fresh;
      this.network = now;
    } catch {
    } finally {
      this.busy = false;
    }
  }

  close() {
    this.closed = true;
    this.listener.close();
  }
}
