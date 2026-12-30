import { NativeModule, requireNativeModule } from 'expo';

export type Role = 'baby' | 'parent';

type Events = {
  onTick: () => void;
  onAlarm: (e: { active: boolean }) => void;
};

declare class Guardia extends NativeModule<Events> {
  /** Tiene l'app attiva a schermo spento e avvia onTick due volte al secondo. */
  start(role: Role, title: string, text: string): void;
  stop(): void;
  /** Da qui in poi l'allarme suona se beat() non arriva per `ms` millisecondi. */
  arm(ms: number): void;
  beat(): void;
  /** Zittisce l'allarme; se il problema resta, risuona dopo `ms`. */
  snooze(ms: number): void;
  testAlarm(): void;
  buzz(): void;
  getAddresses(): string[];
  getBattery(): { level: number; charging: boolean };
  getVolume(): number;
}

export default requireNativeModule<Guardia>('Guardia');
