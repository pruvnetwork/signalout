# Synthesises the music bed and sound effects for the SignalOut film (no samples, no licences).
# Timings follow the voice-over (public/vo.mp3, starts at OFF seconds into the film).
import numpy as np, wave, os, sys
SR = 48000
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "sfx")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(11)
TOTAL = float(sys.argv[1]) if len(sys.argv) > 1 else 132.0
OFF = 0.6

def save(name, x, gain=0.8):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1: x = np.stack([x, x], 1)
    x = x / (np.max(np.abs(x)) + 1e-9) * gain
    with wave.open(os.path.join(OUT, name), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())

def t(d): return np.arange(int(SR * d)) / SR
def lp(x, fc):  # one-pole low-pass via FFT convolution
    a = 1 - np.exp(-2 * np.pi * fc / SR)
    n = min(len(x), int(SR * 0.5))
    h = a * (1 - a) ** np.arange(n)
    L = 1 << int(np.ceil(np.log2(len(x) + n)))
    return np.fft.irfft(np.fft.rfft(x, L) * np.fft.rfft(h, L), L)[: len(x)]
def hp(x, fc): return x - lp(x, fc)
def hz(m): return 440 * 2 ** ((m - 69) / 12)

# ---------------- sound effects
tt = t(0.06); save("click.wav", np.sin(2 * np.pi * 1800 * tt) * np.exp(-tt * 90) + 0.3 * rng.standard_normal(len(tt)) * np.exp(-tt * 200), 0.35)
tt = t(0.035); save("tick.wav", rng.standard_normal(len(tt)) * np.exp(-tt * 260), 0.2)
tt = t(0.7); n = rng.standard_normal(len(tt)); save("whoosh.wav", lp(n, 900 + 2500 * np.sin(np.pi * tt / 0.7)[0]) * np.sin(np.pi * tt / 0.7) ** 2, 0.45)
tt = t(0.55); f = np.where(tt < 0.11, hz(76), hz(83)); save("yes.wav", (np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(4 * np.pi * f * tt)) * np.exp(-tt * 5.5) * (1 - np.exp(-tt * 300)), 0.5)
tt = t(0.5); save("no.wav", (np.sin(2 * np.pi * (110 - 45 * tt) * tt) + 0.3 * np.sign(np.sin(2 * np.pi * 116 * tt))) * np.exp(-tt * 8), 0.55)
tt = t(0.9); n = rng.standard_normal(len(tt))
glitch = (np.sign(np.sin(2 * np.pi * 7 * tt)) > 0) * n * np.exp(-tt * 3) + np.sin(2 * np.pi * (900 * np.exp(-tt * 4)) * tt) * np.exp(-tt * 4)
save("signal-lost.wav", glitch, 0.4)
tt = t(1.4); n = rng.standard_normal(len(tt))
stamp = np.sin(2 * np.pi * (60 + 80 * np.exp(-tt * 25)) * tt) * np.exp(-tt * 4) + 0.6 * lp(n, 2500) * np.exp(-tt * 12)
save("stamp.wav", stamp, 0.9)
tt = t(2.0); n = rng.standard_normal(len(tt)); r = (tt / 2.0) ** 2
save("riser.wav", lp(n, 4000) * r + 0.4 * np.sin(2 * np.pi * (180 + 500 * tt) * tt) * r ** 1.5, 0.45)
tt = t(0.8); save("coin.wav", sum(np.sin(2 * np.pi * hz(m) * tt) * np.exp(-tt * (5 + i * 2)) for i, m in enumerate([88, 95, 100])), 0.35)
tt = t(1.6); save("hit.wav", np.sin(2 * np.pi * (45 + 60 * np.exp(-tt * 18)) * tt) * np.exp(-tt * 2.5) + 0.25 * lp(rng.standard_normal(len(tt)), 1200) * np.exp(-tt * 6), 0.8)

# ---------------- music bed: 112 bpm, A minor (Am F C G), sections follow the story
BPM = 112; beat = 60 / BPM; bar = 4 * beat
N = int(SR * TOTAL); T = np.arange(N) / SR
prog = [(57, [57, 60, 64, 67]), (53, [53, 57, 60, 64]), (48, [55, 60, 64, 67]), (55, [55, 59, 62, 67])]
def chord_at(x): return prog[int(x // bar) % 4]
S = lambda s: s + OFF  # voice-over time → film time
INTRO, GROOVE, OFFLINE, CHEAT, DROP, OUTRO = 0, S(8.6), S(49.1), S(71.5), S(89.8), S(123.0)

def sec_env(a, b, fade=0.4):
    e = np.clip((T - a) / fade, 0, 1) * np.clip((b - T) / fade, 0, 1)
    return e

pad = np.zeros(N); bass = np.zeros(N); arp = np.zeros(N); kick = np.zeros(N); hat = np.zeros(N); pulse = np.zeros(N)
nbars = int(TOTAL / bar) + 1
for b in range(nbars):
    t0 = b * bar; root, notes = prog[b % 4]
    i0, i1 = int(t0 * SR), min(N, int((t0 + bar) * SR))
    if i0 >= N: break
    tl = T[i0:i1] - t0
    env = np.minimum(1, tl / 0.4) * np.minimum(1, (bar - tl) / 0.4)
    for m in notes:
        for d in (-0.08, 0.08):
            pad[i0:i1] += np.sin(2 * np.pi * hz(m + 12) * (1 + d / 100) * tl + np.sin(2 * np.pi * 0.3 * tl)) * env * 0.12
    for k in range(8):  # bass eighths
        s = t0 + k * beat / 2; j0 = int(s * SR); j1 = min(N, j0 + int(beat / 2 * SR))
        if j0 >= N: break
        tk = T[j0:j1] - s
        bass[j0:j1] += np.tanh(2 * np.sin(2 * np.pi * hz(root - 12) * tk)) * np.exp(-tk * 7)
    for k in range(16):  # arpeggio sixteenths
        s = t0 + k * beat / 4; j0 = int(s * SR); j1 = min(N, j0 + int(0.25 * SR))
        if j0 >= N: break
        tk = T[j0:j1] - s; m = notes[[0, 2, 1, 3, 2, 0, 3, 1][k % 8]] + 12
        arp[j0:j1] += (np.sin(2 * np.pi * hz(m) * tk) + 0.25 * np.sin(6 * np.pi * hz(m) * tk)) * np.exp(-tk * 16) * (0.8 if k % 2 else 1)
    for k in range(4):
        s = t0 + k * beat; j0 = int(s * SR); j1 = min(N, j0 + int(0.4 * SR))
        if j0 >= N: break
        tk = T[j0:j1] - s
        kick[j0:j1] += np.sin(2 * np.pi * (46 + 90 * np.exp(-tk * 32)) * tk) * np.exp(-tk * 8)
        s2 = s + beat / 2; h0 = int(s2 * SR); h1 = min(N, h0 + int(0.06 * SR))
        if h0 < N: hat[h0:h1] += rng.standard_normal(h1 - h0) * np.exp(-(T[h0:h1] - s2) * 70)
    for k in range(16):  # tension pulse for the cheat
        s = t0 + k * beat / 4; j0 = int(s * SR); j1 = min(N, j0 + int(beat / 4 * SR))
        if j0 >= N: break
        tk = T[j0:j1] - s
        pulse[j0:j1] += np.sign(np.sin(2 * np.pi * hz(root - 12) * tk)) * np.exp(-tk * 18)

hat = hp(hat, 6000)
arp_dark = lp(arp, 700); bass_dark = lp(bass, 300)
on = lambda a, b, f=0.6: sec_env(a, b, f)
# arrangement
mix = pad * (0.55 + 0.45 * on(GROOVE, OUTRO + 3))
mix += bass * 0.30 * (on(GROOVE, OFFLINE, 0.3) + on(DROP, OUTRO, 0.05))
mix += bass_dark * 0.28 * on(OFFLINE, DROP, 0.3)
mix += arp * 0.16 * (on(S(17.2), OFFLINE, 0.5) + on(DROP, OUTRO, 0.05))
mix += arp_dark * 0.20 * on(OFFLINE, CHEAT, 0.3)
mix += kick * 0.55 * (on(GROOVE, OFFLINE, 0.1) + on(DROP, OUTRO, 0.02))
mix += kick * 0.25 * on(CHEAT, DROP - 1.2, 0.1)
mix += hat * 0.10 * (on(S(17.2), OFFLINE, 0.3) + on(DROP, OUTRO, 0.02))
mix += lp(pulse, 1200) * 0.10 * on(CHEAT, DROP - 0.05, 2.5) * np.clip((T - CHEAT) / (DROP - CHEAT), 0.2, 1)
mix += np.sin(2 * np.pi * hz(33) * T) * 0.18 * on(INTRO, GROOVE, 1.5)  # low drone under the hook
# final chord ring-out after the logo
tail = T >= OUTRO
fade = np.clip((TOTAL - T) / 4.0, 0, 1)
mix *= np.where(tail, 1, 1) * fade
mix *= np.clip(T / 1.2, 0, 1)
L = mix + 0.02 * np.roll(arp, 900); R = mix + 0.02 * np.roll(arp, -900)
save("music.wav", np.stack([L, R], 1), 0.7)
print("ok", TOTAL)
