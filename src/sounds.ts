/** I suoni per la stanza: quelli dell'app e la voce registrata dal genitore. */
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import guardia from '../modules/guardia';
import { Song } from './core/room';
import { nativePath } from './recordings';

const FILES = {
  brahms: require('../assets/sounds/brahms.wav'),
  noise: require('../assets/sounds/noise.wav'),
};

/** `mia`: registrata su questo telefono. `stanza`: arrivata dal telefono del genitore. */
export type Voice = 'mia' | 'stanza';
const folder = () => new Directory(Paths.document, 'voce');
const voiceFile = (v: Voice) => new File(folder(), `${v}.pcm`);
export const voicePath = (v: Voice) => nativePath(voiceFile(v).uri);
export const voiceSize = (v: Voice) => {
  const f = voiceFile(v);
  return f.exists ? (f.size ?? 0) : 0;
};
export function writeVoice(v: Voice, offset: number, data: string) {
  if (offset === 0) {
    folder().create({ intermediates: true, idempotent: true });
    // Come i filmati, non deve finire su iCloud con il backup del telefono.
    guardia.keepOutOfBackup(nativePath(folder().uri));
  }
  guardia.writeChunk(voicePath(v), offset, data);
}
export const readVoice = (offset: number, length: number) => guardia.readChunk(voicePath('mia'), offset, length);

/** Il percorso del suono, copiato fuori dall'app la prima volta; null se manca. */
export async function songPath(song: Song): Promise<string | null> {
  if (song === 'voice') return voiceSize('stanza') ? voicePath('stanza') : null;
  const asset = Asset.fromModule(FILES[song]);
  await asset.downloadAsync();
  return asset.localUri ? nativePath(asset.localUri) : null;
}
