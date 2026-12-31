"""Google Play vuole librerie native adatte alle pagine di memoria da 16 KB: controlla quelle a 64 bit."""
import struct
import sys
import zipfile

bad = []
with zipfile.ZipFile(sys.argv[1]) as z:
    libs = [n for n in z.namelist() if n.endswith(".so") and ("arm64-v8a" in n or "x86_64" in n)]
    for name in sorted(libs):
        b = z.read(name)
        table, = struct.unpack_from("<Q", b, 32)
        size, count = struct.unpack_from("<HH", b, 54)
        heads = [table + i * size for i in range(count)]
        align = min(struct.unpack_from("<Q", b, h + 48)[0] for h in heads if struct.unpack_from("<I", b, h)[0] == 1)
        print(f"{align // 1024:>4} KB  {name}")
        if align < 16384:
            bad.append(name)
print(f"{len(libs)} librerie, {len(bad)} da aggiornare")
sys.exit(bool(bad))
