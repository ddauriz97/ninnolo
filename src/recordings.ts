/** Sessioni salvate su questo telefono: un diario e i suoi filmati per ciascuna. */
import { Directory, File, Paths } from 'expo-file-system';
import guardia from '../modules/guardia';
import { LogData, Segment } from './core/log';
import { videoAspect } from './core/mp4';

export interface Saved extends LogData {
  role: 'baby' | 'parent';
}

export interface Summary {
  saved: Saved;
  bytes: number;
}

const root = () => new Directory(Paths.document, 'sessioni');
const folder = (id: string) => new Directory(root(), id);

/** Il codice nativo vuole un percorso, non un indirizzo file://. */
export const nativePath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

export function openSession(id: string): string {
  const dir = folder(id);
  dir.create({ intermediates: true, idempotent: true });
  // I filmati non devono finire su iCloud con il backup del telefono.
  guardia.keepOutOfBackup(nativePath(root().uri));
  return nativePath(dir.uri).replace(/\/$/, '');
}

export const segmentFile = (session: string, segment: string) =>
  new File(folder(session), `${segment}.mp4`);

/** Larghezza ÷ altezza di un filmato copiato qui; null se non si riesce a leggere. */
export function shape(session: string, s: Segment): number | null {
  try {
    const f = segmentFile(session, s.id).open();
    try {
      return videoAspect((offset, length) => {
        f.offset = offset;
        return f.readBytesSync(length);
      }, s.bytes);
    } finally {
      f.close();
    }
  } catch {
    return null;
  }
}

/** Vero solo se il file è completo: a metà copia è più corto. */
export function isLocal(session: string, s: Segment): boolean {
  const f = segmentFile(session, s.id);
  return f.exists && f.size === s.bytes;
}

export function writeChunk(session: string, s: Segment, offset: number, data: string) {
  if (offset === 0) openSession(session);
  guardia.writeChunk(nativePath(segmentFile(session, s.id).uri), offset, data);
}

export function saveSession(role: Saved['role'], log: LogData) {
  openSession(log.id);
  const f = new File(folder(log.id), 'diario.json');
  // Prima una copia: se l'app si chiude a metà scrittura resta quella buona.
  const tmp = new File(folder(log.id), 'diario.tmp');
  if (tmp.exists) tmp.delete();
  tmp.create();
  tmp.writeSync(JSON.stringify({ role, ...log }));
  if (f.exists) f.delete();
  tmp.moveSync(f);
}

export async function listSessions(): Promise<Summary[]> {
  const dir = root();
  if (!dir.exists) return [];
  const out: Summary[] = [];
  for (const d of dir.list()) {
    if (!(d instanceof Directory)) continue;
    try {
      const saved = JSON.parse(await new File(d, 'diario.json').text()) as Saved;
      // Sul telefono del genitore i filmati non copiati restano in elenco: sono su quello del bimbo.
      const here = saved.segments.filter((s) => isLocal(saved.id, s));
      out.push({ saved, bytes: here.reduce((n, s) => n + s.bytes, 0) });
    } catch {
      // Cartella senza diario: sessione interrotta prima del primo salvataggio.
    }
  }
  return out.sort((a, b) => b.saved.startedAt - a.saved.startedAt);
}

export function deleteSession(id: string) {
  const d = folder(id);
  if (d.exists) d.delete();
}

/** Elimina le sessioni più vecchie di `days` giorni. */
export async function cleanSessions(days: number) {
  const limit = Date.now() - days * 24 * 3600 * 1000;
  for (const { saved } of await listSessions()) {
    if (saved.startedAt + saved.levels.length * 1000 < limit) deleteSession(saved.id);
  }
}
