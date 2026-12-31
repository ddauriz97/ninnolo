/**
 * La forma di un filmato, letta dal file: il lettore video la dice tardi o non la dice,
 * e un filmato verticale resterebbe piccolo dentro un riquadro orizzontale.
 */
export type Read = (offset: number, length: number) => Uint8Array;

const INSIDE = ['moov', 'trak'];
const u32 = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;

/** Larghezza ÷ altezza del video, o null se il file non ne ha. */
export function videoAspect(read: Read, size: number): number | null {
  const search = (from: number, end: number): number | null => {
    for (let at = from; at + 8 <= end; ) {
      const h = read(at, 16);
      if (h.length < 8) return null;
      let length = u32(h, 0);
      if (length === 1 && h.length === 16) length = u32(h, 8) * 2 ** 32 + u32(h, 12);
      else if (length === 0) length = end - at;
      if (length < 8) return null;
      const name = String.fromCharCode(h[4]!, h[5]!, h[6]!, h[7]!);
      if (INSIDE.includes(name)) {
        const found = search(at + 8, Math.min(end, at + length));
        if (found) return found;
      } else if (name === 'tkhd' && length >= 92) {
        // In fondo: 36 byte di matrice, larghezza e altezza. La traccia audio le ha a zero.
        const b = read(at + length - 44, 44);
        if (b.length < 44) return null;
        const w = u32(b, 36);
        const hgt = u32(b, 40);
        // Con il primo numero della matrice a zero il filmato è girato di un quarto.
        if (w && hgt) return u32(b, 0) === 0 ? hgt / w : w / hgt;
      }
      at += length;
    }
    return null;
  };
  return search(0, size);
}
