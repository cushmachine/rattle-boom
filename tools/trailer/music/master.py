# python3 master.py → music.wav (48 kHz stereo 24-bit), loudness-targeted, true-peak limited
# Zero-latency lookahead limiter: gain is computed from future peaks and applied in place,
# so every hit stays on the sample the score put it on.
import numpy as np, subprocess, re, wave, sys
SR = 48000
TARGET, CEIL = -14.0, -1.8
x = np.fromfile('mix_raw.f32', dtype=np.float32).reshape(-1, 2).astype(np.float64)
n = len(x)

# Linear-phase tilt EQ (zero-phase FFT, smooth curve → short, symmetric impulse response,
# so no hit moves): a little less sub, a broad presence lift so it reads on phone speakers.
def eq_curve(f):
    lf = np.log2(np.maximum(f, 1.0))
    shelf = -2.5 / (1 + np.exp((lf - np.log2(110)) / 0.35))          # low shelf, -2.5 dB under ~110 Hz
    bell = 4.5 * np.exp(-0.5 * ((lf - np.log2(2200)) / 1.15) ** 2)   # +4.5 dB, ~1.15 octave sigma at 2.2 kHz
    air = 2.0 / (1 + np.exp(-(lf - np.log2(9000)) / 0.4))            # +2 dB above ~9 kHz
    return 10 ** ((shelf + bell + air) / 20)
EQ = '--no-eq' not in sys.argv
if EQ:  # zero-padded, so a hit on the first sample can't wrap round onto the last
    m = n + SR // 10
    X = np.fft.rfft(x, m, axis=0); fr = np.fft.rfftfreq(m, 1 / SR)
    x = np.fft.irfft(X * eq_curve(fr)[:, None], m, axis=0)[:n]

def tp_env(y, os=4):
    Y = np.fft.rfft(y, axis=0)
    Z = np.zeros((n * os // 2 + 1, 2), complex); Z[:Y.shape[0]] = Y
    u = np.fft.irfft(Z, n * os, axis=0) * os
    return np.abs(u).max(axis=1).reshape(n, os).max(axis=1)

def sliding_min_fwd(g, L):  # min of g[i .. i+L-1]
    out = g.copy()
    pad = np.concatenate([g, np.ones(L)])
    for k in range(1, L): out = np.minimum(out, pad[k:k + n])
    return out

def limiter(y, ceil_db, look=0.003, rel=0.09):
    c = 10 ** (ceil_db / 20)
    g = np.minimum(1.0, c / np.maximum(tp_env(y), 1e-12))
    L = int(look * SR)
    gm = sliding_min_fwd(g, L)
    # moving average over gm[i-L+1 .. i] (ones before the start)
    padded = np.concatenate([np.ones(L - 1), gm])
    c2 = np.concatenate([[0.0], np.cumsum(padded)])
    ga = (c2[L:] - c2[:-L]) / L
    a = np.exp(-1.0 / (rel * SR))
    out = np.empty(n); prev = 1.0
    for i in range(n):  # release smoothing; attack already shaped by the lookahead
        v = ga[i]
        prev = v if v < prev else prev + (v - prev) * (1 - a)
        out[i] = prev
    return y * out[:, None], out

def measure(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                       capture_output=True, text=True).stderr
    summ = r[r.rfind('Summary:'):]
    I = float(re.search(r'I:\s+(-?[\d.]+) LUFS', summ).group(1))
    LRA = float(re.search(r'LRA:\s+(-?[\d.]+) LU', summ).group(1))
    TP = float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', summ).group(1))
    return I, TP, LRA

def write24(path, y):
    a = np.clip(np.round(y * 8388607), -8388608, 8388607).astype('<i4')
    b = a.reshape(-1).view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
    w = wave.open(path, 'wb'); w.setnchannels(2); w.setsampwidth(3); w.setframerate(SR); w.writeframes(b); w.close()

gain_db = -8.0
for it in range(6):
    y, gr = limiter(x * 10 ** (gain_db / 20), CEIL)
    write24('music.wav', y)
    I, TP, LRA = measure('music.wav')
    print(f'iter {it}: gain {gain_db:+.2f} dB → I {I:.2f} LUFS, TP {TP:.2f} dBTP, LRA {LRA:.1f}, max GR {-20*np.log10(gr.min()):.1f} dB')
    if abs(I - TARGET) < 0.1 and TP <= -1.0: break
    gain_db += TARGET - I
grdb = -20 * np.log10(gr)
print('gain reduction > 3 dB on %.1f%% of samples, > 6 dB on %.1f%%' % (100 * (grdb > 3).mean(), 100 * (grdb > 6).mean()))
SECTIONS = {  # per cue, by length in seconds
    30.0: [(0, 5, 'intro'), (5, 10, 'build'), (12.5, 22.5, 'drop'), (22.5, 25, 'slomo'), (25, 27, 'boom')],  # v4
    37.5: [(0, 11.25, 'build'), (11.25, 15.0, 'lineup'), (15.0, 26.25, 'drop'), (26.25, 30.0, 'hero'), (30.0, 32.25, 'boom'), (32.25, 37.5, 'tail')],  # v5
}
for t0, t1, name in SECTIONS.get(round(n / SR, 3), []):
    s = slice(int(t0 * SR), int(t1 * SR)); print(f'  max GR {name:6s} {grdb[s].max():5.1f} dB')
