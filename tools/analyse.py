"""
Pre-analyse Brandon's tracks for the visualiser.

The site streams the music from SoundCloud, whose player can't be listened to from the page, so
the real frequency analysis is done here, once, from his own audio files. For each track in
js/tracks.js this writes assets/beats/<slug>.json: four 0-1 curves at 60 frames a second

    kick  low-end hits (35-150 Hz): instant attack, fast decay
    mid   body of the mix (200-2500 Hz energy) plus snare/vocal hits
    high  hi-hats / shimmer hits (5-12 kHz), scaled by how much top end there is
    loud  overall loudness
    spec  a 16-band EQ spectrum, log-spaced 35 Hz - 14 kHz (sub-bass ... air), each band scaled
          to its own range across the song, with an analyser-style fast attack / quick release

plus the tempo. js/beat.js reads them at SoundCloud's live play position. The audio itself is
never published (music/ is git-ignored); only these small curves are.

Usage:  python tools/analyse.py            (needs: pip install av numpy)
        put the audio files in music/ named "5ume - <title>.<mp3|m4a|wav>"
"""
import base64, json, os, re, sys
import av
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MUSIC, OUT = os.path.join(ROOT, "music"), os.path.join(ROOT, "assets", "beats")
SR, HOP, NFFT = 24000, 400, 2048          # 24 kHz, hop 400 -> exactly 60 frames a second
FPS = SR / HOP
NB = 16                                   # spectrum bands


def tracks():
    src = open(os.path.join(ROOT, "js", "tracks.js"), encoding="utf8").read()
    return json.loads(src[src.index("["): src.rindex("]") + 1])


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


def decode(path):
    """Mono float32 at SR (ffmpeg via PyAV also trims MP3/AAC encoder padding)."""
    out = []
    with av.open(path) as f:
        rs = av.AudioResampler(format="flt", layout="mono", rate=SR)
        for frame in f.decode(audio=0):
            for r in rs.resample(frame):
                out.append(r.to_ndarray().reshape(-1))
        for r in rs.resample(None):
            out.append(r.to_ndarray().reshape(-1))
    return np.concatenate(out).astype(np.float32)


def stft(x):
    pad = np.concatenate([np.zeros(NFFT // 2, np.float32), x, np.zeros(NFFT, np.float32)])
    n = 1 + (len(x) // HOP)
    idx = np.arange(NFFT)[None, :] + HOP * np.arange(n)[:, None]
    return np.abs(np.fft.rfft(pad[idx] * np.hanning(NFFT).astype(np.float32), axis=1))


def band(S, lo, hi):
    k = np.fft.rfftfreq(NFFT, 1 / SR)
    return S[:, (k >= lo) & (k < hi)]


def flux(B):
    """Onset strength: summed rise of log-compressed magnitude (lag 2 for robustness)."""
    L = np.log1p(100 * B)
    d = np.zeros(len(L), np.float32)
    d[2:] = np.maximum(0, L[2:] - L[:-2]).mean(axis=1)
    return d


def running(x, win, fn):
    h = win // 2
    p = np.pad(x, h, mode="edge")
    v = np.lib.stride_tricks.sliding_window_view(p, win)
    return fn(v, axis=1)[: len(x)]


def hits(o, tau, win_s=0.5, gap_s=0.07):
    """Peak-pick an onset curve against its running median, then render each hit as an
    envelope: instant attack, exponential decay `tau` seconds. Strength ~1 for a typical hit."""
    med = running(o, int(win_s * FPS) | 1, np.median)
    above = np.maximum(0, o - med)
    gap = max(1, int(gap_s * FPS))
    loc = running(above, 2 * gap + 1, np.max)
    peaks = np.where((above > 0) & (above >= loc) & (above > np.percentile(above, 60)))[0]
    if len(peaks) == 0:
        return np.zeros_like(o)
    ref = np.percentile(above[peaks], 85) or 1e-6
    env = np.zeros_like(o)
    decay = np.exp(-1 / (tau * FPS))
    strength = np.zeros_like(o)
    strength[peaks] = np.clip(above[peaks] / ref, 0, 1.25)
    level = 0.0
    for i in range(len(o)):
        level = max(level * decay, strength[i])
        env[i] = level
    return np.clip(env, 0, 1)


def level(B, lo_p=8, hi_p=99.5, attack=0.02, release=0.25):
    """Band energy in dB mapped to 0-1 across the song, with attack/release smoothing."""
    db = 10 * np.log10(np.mean(B ** 2, axis=1) + 1e-10)
    lo, hi = np.percentile(db, lo_p), np.percentile(db, hi_p)
    x = np.clip((db - lo) / max(1e-6, hi - lo), 0, 1)
    a, r = np.exp(-1 / (attack * FPS)), np.exp(-1 / (release * FPS))
    y = np.zeros_like(x)
    v = 0.0
    for i, s in enumerate(x):
        v = a * v + (1 - a) * s if s > v else r * v + (1 - r) * s
        y[i] = v
    return y


def spectrum(S):
    """16 log-spaced bands, each normalised across the song, dynamics expanded so quiet moments
    sit near 0 and hits pop, plus an onset punch; frame-major uint8 (frame * NB + band)."""
    k = np.fft.rfftfreq(NFFT, 1 / SR)
    edges = np.geomspace(35, 14000, NB + 1)
    out = np.zeros((len(S), NB), np.float32)
    for b in range(NB):
        sel = (k >= edges[b]) & (k < edges[b + 1])
        if not sel.any():
            sel = np.argmin(np.abs(k - np.sqrt(edges[b] * edges[b + 1])))
        B = S[:, sel].reshape(len(S), -1)
        db = 10 * np.log10(np.mean(B ** 2, axis=1) + 1e-12)
        lo, hi = np.percentile(db, 20), np.percentile(db, 99.5)
        x = np.clip((db - lo) / max(1e-6, hi - lo), 0, 1) ** 1.5
        x = np.clip(x + 0.35 * hits(flux(B), tau=0.06 + 0.06 * (1 - b / NB), gap_s=0.05), 0, 1)
        rel = np.exp(-1 / ((0.16 - 0.08 * b / (NB - 1)) * FPS))   # lows linger a little, highs snap
        v = 0.0
        for i, s_ in enumerate(x):
            v = s_ if s_ > v else rel * v + (1 - rel) * s_
            out[i, b] = v
    return out.reshape(-1)


def tempo(o):
    o = o - o.mean()
    ac = np.correlate(o, o, mode="full")[len(o) - 1:]
    lags = np.arange(len(ac))
    bpm = 60 * FPS / np.maximum(lags, 1)
    ok = (bpm >= 70) & (bpm <= 180)
    w = np.exp(-0.5 * (np.log2(bpm / 120) / 0.9) ** 2)   # mild preference for ~120
    best = lags[ok][np.argmax((ac * w)[ok])]
    return round(float(60 * FPS / best), 2)


def b64(x):
    return base64.b64encode(np.round(np.clip(x, 0, 1) * 255).astype(np.uint8).tobytes()).decode()


def analyse(path):
    x = decode(path)
    S = stft(x)
    low, mid, high = band(S, 35, 150), band(S, 200, 2500), band(S, 5000, 12000)
    kick = hits(flux(low), tau=0.14)
    snare = hits(flux(mid), tau=0.11)
    hats = hits(flux(high), tau=0.07, gap_s=0.05)
    mid_lv, high_lv, loud = level(mid), level(high, attack=0.01, release=0.15), level(S, attack=0.03, release=0.35)
    return {
        "fps": FPS,
        "dur": round(len(x) / SR, 3),
        "bpm": tempo(flux(low) + 0.5 * flux(mid)),
        "kick": b64(kick * (0.55 + 0.45 * level(low, release=0.1))),
        "mid": b64(np.clip(0.7 * mid_lv + 0.45 * snare * mid_lv, 0, 1)),
        "high": b64(hats * (0.35 + 0.65 * high_lv)),
        "loud": b64(loud),
        "nb": NB,
        "spec": b64(spectrum(S)),
    }


def main():
    os.makedirs(OUT, exist_ok=True)
    files = {norm(re.sub(r"^5ume\s*-\s*", "", os.path.splitext(f)[0])): f for f in os.listdir(MUSIC)
             if f.lower().endswith((".mp3", ".m4a", ".wav", ".flac", ".aac", ".ogg"))}
    done = 0
    for t in tracks():
        key = norm(t["title"])
        f = files.get(key) or next((v for k, v in files.items() if k and (key.startswith(k) or k.startswith(key))), None)
        if not f:
            print(f"  no audio for: {t['title']}")
            continue
        data = analyse(os.path.join(MUSIC, f))
        with open(os.path.join(OUT, t["slug"] + ".json"), "w", encoding="utf8") as fh:
            json.dump(data, fh, separators=(",", ":"))
        print(f"  {t['slug']}: {data['dur']:.1f}s, {data['bpm']} bpm  <- {f}")
        done += 1
    print(f"{done} of {len(tracks())} tracks analysed -> assets/beats/")


if __name__ == "__main__":
    sys.exit(main())
