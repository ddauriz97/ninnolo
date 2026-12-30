import guardia from '../modules/guardia';
import { CODE_PORT, askPairing, neighbours } from './core/code';
import { isPrivateIPv4 } from './core/protocol';
import { connectTcp } from './platform';

const SEARCH_MS = 30000;
const CONNECT_MS = 1500;
/** Dal secondo giro si aspetta di più: un telefono con la Wi-Fi a riposo risponde tardi. */
const PATIENT_MS = 3000;
/** Quanti indirizzi alla volta: gli stessi che il codice nativo prova insieme. */
const GROUP = 64;

export type Found = { pairing: string } | 'wrong' | 'nobody' | 'offline';

/**
 * Cerca il telefono del bimbo sulla rete e gli chiede l'abbinamento con le 8 cifre.
 * Riprova per un po': al primo uso iOS chiede il permesso per la rete locale, e intanto
 * nessun telefono risulta raggiungibile.
 */
export async function findBaby(digits: string, cancelled: () => boolean): Promise<Found> {
  const own = guardia.getAddresses().filter(isPrivateIPv4);
  if (!own.length) return 'offline';
  const hosts = neighbours(own);
  const end = Date.now() + SEARCH_MS;
  let refused = false;
  let wait = CONNECT_MS;
  while (!refused && Date.now() < end) {
    for (let i = 0; i < hosts.length; i += GROUP) {
      const open = await guardia.findOpen(hosts.slice(i, i + GROUP), CODE_PORT, wait);
      if (cancelled()) return 'nobody';
      // Possono rispondere più telefoni con Ninnolo: vale quello che riconosce le cifre.
      const answers = await Promise.all(open.map((h) => askPairing(digits, connectTcp(h, CODE_PORT))));
      const pairing = answers.find((a) => a !== null);
      if (pairing) return { pairing };
      if (open.length) refused = true;
    }
    wait = PATIENT_MS;
  }
  return refused ? 'wrong' : 'nobody';
}
