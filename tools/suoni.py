"""Genera i suoni della stanza: la ninna nanna di Brahms (1868, libera da diritti) e un fruscio.

Serve solo per cambiarli: python3 tools/suoni.py (con numpy). Audio a 16 kHz, mono, 16 bit.
"""
import wave
import numpy as np

RATE = 16000
rng = np.random.default_rng(1)


def save(name, x, peak):
    x = x / np.abs(x).max() * peak
    with wave.open(f"assets/sounds/{name}.wav", "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((x * 32767).astype("<i2").tobytes())


NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
hz = lambda n: 440 * 2 ** ((NOTE[n[0]] + 12 * (int(n[1]) + 1) - 69) / 12)

# (nota, durata in quarti)
MELODY = """E4 .5 E4 .5 G4 1.5 E4 .5 E4 1 G4 2 E4 .5 G4 .5 C5 1 B4 1.5 A4 .5 A4 1 G4 1 D4 .5 E4 .5 F4 1 D4 1 D4 .5 E4 .5 F4 2
D4 .5 F4 .5 B4 .5 A4 .5 G4 1 B4 1 C5 2 C4 .5 C4 .5 C5 2 A4 .5 F4 .5 G4 2 E4 .5 C4 .5 F4 1 G4 1 A4 1 G4 2 C4 .5 C4 .5
C5 2 A4 .5 F4 .5 G4 2 E4 .5 C4 .5 F4 1 E4 1 D4 1 C4 2""".split()
# Un accordo per battuta, dopo l'attacco di un quarto.
CHORDS = "C C C C G G G C F C G C F C G C".split()
CHORD = {"C": ["C3", "G3", "E4"], "G": ["G2", "F3", "B3"], "F": ["F2", "C4", "A4"]}
BEAT = 0.86


def bell(f, seconds, volume):
    t = np.arange(int(seconds * RATE)) / RATE
    wave_ = np.sin(2 * np.pi * f * t) + 0.25 * np.exp(-5 * t) * np.sin(4 * np.pi * f * t)
    return wave_ * np.minimum(1, t / 0.012) * np.exp(-2.2 * t / seconds * 1.6) * np.minimum(1, (seconds - t) / 0.05) * volume


beats = sum(float(d) for d in MELODY[1::2])
out = np.zeros(int((beats * BEAT + 3.2) * RATE))


def put(at, x):
    i = int(at * RATE)
    x = x[: len(out) - i]
    out[i : i + len(x)] += x


at = 0.0
for n, d in zip(MELODY[::2], MELODY[1::2]):
    put(at * BEAT, bell(hz(n), max(1.6, float(d) * BEAT * 1.5), 1.0))
    at += float(d)
for bar, c in enumerate(CHORDS):
    for i, n in enumerate(CHORD[c]):
        put((1 + bar * 3 + i) * BEAT, bell(hz(n), 2.2, 0.32))
save("brahms", out, 0.5)

# Fruscio morbido, come la pioggia: rumore rosa senza le frequenze più alte e più basse.
n = 14 * RATE
f = np.fft.rfftfreq(n, 1 / RATE)
shape = np.where(f > 60, 1 / np.sqrt(np.maximum(f, 60)), 0) / (1 + (f / 2500) ** 2)
x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * shape, n)
# Generato così è già periodico: l'inizio continua la fine, senza scatti.
save("noise", x, 0.5)
print("battute", (beats - 1) / 3, "secondi", len(out) / RATE)
