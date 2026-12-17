// ─────────────────────────────────────────────────────────────
// Shared music reactivity for the whole page: window.Beat.
//   Beat.bands()  → { live, kick, mid, high }  (0–1, at the live play position)
//   Beat.spectrum() → Float32Array(16): the EQ, sub-bass … air, 0–1 (zeros when nothing plays)
//   Beat.palette  → 4 vivid [r, g, b] sRGB colours (0–1) from the playing track's artwork
//   "beat:palette" window event when the palette changes
// Used by the 3D music stage (js/vinyl3d.js) and the site-wide liquid light (js/liquid.js).
//
// The audio plays inside SoundCloud's cross-origin iframe, so it can't be analysed live. Instead:
//
// 1. MEASURED (preferred): tools/analyse.py ran a real frequency analysis of Brandon's own audio
//    files offline and saved assets/beats/<slug>.json — kick (35–150 Hz hits), mid (200–2500 Hz
//    body + snare/vocal hits), high (5–12 kHz hat hits) and loudness at 60 frames a second. They
//    are read here at SoundCloud's live play position, so the visuals follow the actual drums.
//
// 2. ESTIMATED (fallback, for a track with no analysis file): main.js sends the track's SoundCloud
//    loudness waveform (player:waveform, ~10 values a second) and the bands are inferred from it:
//   kick – the song's beat grid (tempo + phase found by comb-filtering the loudness rises),
//          pulsing on each beat as strongly as the rise measured there
//   mid  – the loudness itself, mixed with local (±1.5 s) contrast so beats show inside loud passages
//   high – fast pulses on the beat subdivisions, scaled by how busy the passage is
// `cw` (0–1) is how clearly the song has a beat; low-confidence songs fall back to raw rises.
// ─────────────────────────────────────────────────────────────
(() => {
  const T = window.TRACKS || [];
  const sec = () => performance.now() / 1000;
  let wave = null, real = null, cur = -1, durMs = 0, f = 0, posAt = 0, playing = false;
  // seconds to read ahead of SoundCloud's reported position (output latency); tune if visuals lag
  const LEAD = 0.03;
  // a smooth play clock: it runs in real time and is gently pulled toward each position SoundCloud
  // reports (those arrive every ~0.1–0.25 s with jitter; snapping to each one makes visuals stutter)
  let clk = 0, clkAt = 0;
  const clock = () => clk + (playing ? Math.min(1, sec() - clkAt) : 0);

  addEventListener("player:state", (e) => { clk = clock(); clkAt = sec(); playing = e.detail.playing; });
  addEventListener("player:progress", (e) => {
    f = e.detail.f; posAt = sec(); if (e.detail.dur) durMs = e.detail.dur;
    const rep = f * (durMs / 1000), est = clock(), err = rep - est;
    clk = !playing || Math.abs(err) > 0.3 ? rep : est + err * 0.2; clkAt = sec();
  });
  addEventListener("player:track", (e) => { cur = e.detail.index; wave = null; real = null; f = 0; posAt = clkAt = sec(); clk = 0; loadMeasured(cur); setPalette(cur); });

  // the measured analysis for a track, if there is one
  async function loadMeasured(i) {
    const t = T[i];
    if (!t || !t.slug) return;
    try {
      const d = await fetch(`assets/beats/${t.slug}.json`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
      if (i !== cur) return; // the track changed while loading
      const dec = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
      real = { fps: d.fps, dur: d.dur, kick: dec(d.kick), mid: dec(d.mid), high: dec(d.high), loud: dec(d.loud), nb: d.nb || 0, spec: d.spec ? dec(d.spec) : null };
      const stage = document.getElementById("stage");
      if (stage) stage.dataset.beat = `${d.bpm} bpm, measured`;
    } catch { /* no file: the waveform estimate takes over */ }
  }
  const atReal = (arr, t) => {
    const x = t * real.fps; if (x < 0 || x >= arr.length - 1) return 0;
    const i = Math.floor(x), fr = x - i; return (arr[i] * (1 - fr) + arr[i + 1] * fr) / 255;
  };
  addEventListener("player:waveform", (e) => {
    const { samples, dur } = e.detail;
    if (dur) durMs = dur;
    const n = samples.length, sorted = Float32Array.from(samples).sort();
    const lo = sorted[Math.floor(n * 0.05)], hi = sorted[Math.floor(n * 0.995)] || 1;
    const w = Math.max(3, Math.round((1500 / (durMs || 180000)) * n)), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let mn = 1, mx = 0;
      for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) { const v = samples[j]; if (v < mn) mn = v; if (v > mx) mx = v; }
      const g = Math.min(1, Math.max(0, (samples[i] - lo) / Math.max(0.05, hi - lo)));
      const l = (samples[i] - mn) / Math.max(0.04, mx - mn);
      out[i] = g * (0.3 + 0.7 * l);
    }
    wave = { s: out, ...beatMap(samples, durMs / 1000) };
    const stage = document.getElementById("stage");
    if (stage && !real) stage.dataset.beat = `${wave.bpm.toFixed(2)} bpm, estimated, confidence ${wave.cw.toFixed(2)}`; // handy when tuning
  });

  function beatMap(samples, dur) {
    const n = samples.length, sr = n / dur;
    const rise = new Float32Array(n);
    for (let i = 1; i < n; i++) rise[i] = Math.max(0, samples[i] - samples[i - 1]);
    const at = (t) => { const x = t * sr; if (x < 0 || x >= n - 1) return 0; const i = Math.floor(x), fr = x - i; return rise[i] * (1 - fr) + rise[i + 1] * fr; };
    // tempo + phase: the grid whose beats catch the most rises (and whose off-beats catch the fewest)
    let best = { score: -1, bpm: 120, ph: 0 };
    const perBpm = [];
    for (let bpm = 70; bpm <= 180; bpm += 0.25) {
      const P = 60 / bpm;
      let bb = -1, bph = 0;
      for (let ph = 0; ph < P; ph += 0.02) {
        let on = 0, off = 0, k = 0;
        for (let t = ph; t < dur; t += P) { on += at(t); off += at(t + P / 2); k++; }
        const score = ((on - 0.5 * off) / k) * (1 - 0.15 * Math.abs(Math.log2(bpm / 120)));
        if (score > bb) { bb = score; bph = ph; }
      }
      perBpm.push(bb);
      if (bb > best.score) best = { score: bb, bpm, ph: bph };
    }
    const med = Float32Array.from(perBpm).sort()[perBpm.length >> 1];
    const cw = Math.min(1, Math.max(0, (best.score / Math.max(1e-6, med) - 1.6) / 1.2));
    // rises normalised so a typical strong hit ≈ 1
    const ref = Float32Array.from(rise).sort()[Math.floor(n * 0.92)] || 1e-3;
    const on = Float32Array.from(rise, (v) => Math.min(1.5, v / ref));
    // kick strength for every beat of the grid: the strongest rise within ±0.12 s of it
    const P = 60 / best.bpm, beats = new Float32Array(Math.ceil(dur / P) + 2);
    for (let k = 0; k < beats.length; k++) {
      const t = best.ph + k * P;
      let m = 0;
      for (let i = Math.max(0, Math.floor((t - 0.12) * sr)); i <= Math.min(n - 1, Math.ceil((t + 0.12) * sr)); i++) m = Math.max(m, on[i]);
      beats[k] = Math.min(1, m);
    }
    // how busy each moment is: average sample-to-sample change over ±1 s
    const w = Math.max(2, Math.round(sr)), busyRaw = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      let sum = 0, c = 0;
      for (let j = Math.max(1, i - w); j <= Math.min(n - 1, i + w); j++) { sum += Math.abs(samples[j] - samples[j - 1]); c++; }
      busyRaw[i] = sum / c;
    }
    const bref = Float32Array.from(busyRaw).sort()[Math.floor(n * 0.9)] || 1e-3;
    const busy = Float32Array.from(busyRaw, (v) => Math.min(1, v / bref));
    return { bpm: best.bpm, ph: best.ph, cw, on, beats, busy, sr };
  }
  const atS = (arr, t) => { const x = t * wave.sr; if (x < 0 || x >= arr.length - 1) return 0; const i = Math.floor(x), fr = x - i; return arr[i] * (1 - fr) + arr[i + 1] * fr; };
  // loudness 0–1 at time t (seconds)
  const loud = (t) => {
    if (!wave || !durMs || t < 0) return 0;
    const n = wave.s.length, x = Math.min(n - 1.001, (t * 1000 / durMs) * n);
    const i = Math.floor(x), fr = x - i;
    return wave.s[i] * (1 - fr) + wave.s[i + 1] * fr;
  };

  const OFF = { live: false, kick: 0, mid: 0, high: 0 };
  function bands() {
    if (!playing) return OFF;
    if (real) {
      const now = clock() + LEAD;
      return { live: true, kick: atReal(real.kick, now), mid: atReal(real.mid, now), high: atReal(real.high, now) };
    }
    if (!wave || !durMs) return OFF;
    const now = f * durMs / 1000 + Math.min(0.6, sec() - posAt); // extrapolated between progress events
    const mid = loud(now);
    const P = 60 / wave.bpm, k = Math.floor((now - wave.ph) / P), since = now - (wave.ph + k * P);
    const grid = k >= 0 ? (wave.beats[k] || 0) * Math.exp(-since / 0.13) : 0;
    const kick = Math.min(1, wave.cw * grid + (1 - 0.5 * wave.cw) * 0.9 * atS(wave.on, now));
    const div = wave.bpm > 120 ? 2 : 4, Ps = P / div; // 8ths at fast tempos, 16ths at slow ones
    const sub = Math.floor((now - wave.ph) / Ps), sinceS = now - (wave.ph + sub * Ps);
    const high = Math.min(1, atS(wave.busy, now) * (wave.cw * 0.8 * Math.exp(-sinceS / 0.05) + 0.3) * (0.6 + 0.4 * mid));
    return { live: true, kick, mid, high };
  }

  // the EQ at the live play position: measured if there's an analysis file, else spread from the bands
  const NB = 16, spec = new Float32Array(NB);
  function spectrum() {
    if (!playing) return spec.fill(0);
    if (real && real.spec) {
      const x = (clock() + LEAD) * real.fps, i = Math.floor(x), fr = x - i, nb = real.nb, S = real.spec;
      if (x < 0 || (i + 1) * nb >= S.length) return spec.fill(0);
      for (let b = 0; b < NB; b++) {
        const k = Math.min(nb - 1, Math.round((b * (nb - 1)) / (NB - 1)));
        spec[b] = (S[i * nb + k] * (1 - fr) + S[(i + 1) * nb + k] * fr) / 255;
      }
      return spec;
    }
    const B = bands();
    for (let b = 0; b < NB; b++) {
      const u = b / (NB - 1);
      spec[b] = B.kick * Math.max(0, 1 - u * 3.5) + B.mid * Math.max(0, 1 - Math.abs(u - 0.45) * 2.5) + B.high * Math.max(0, (u - 0.6) * 2.5);
    }
    return spec;
  }

  // ── palette: 4 vivid, distinct colours from the artwork ──
  const rgb2hsl = (r, g, b) => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h / 6, s, l };
  };
  const hsl2rgb = (h, s, l) => {
    const k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
    const c = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [c(0), c(8), c(4)];
  };
  function paletteFrom(img, seed) {
    const N = 40, cv = document.createElement("canvas"); cv.width = cv.height = N;
    const g = cv.getContext("2d"); g.drawImage(img, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data, px = [];
    for (let i = 0; i < d.length; i += 4) {
      const h = rgb2hsl(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
      if (h.s > 0.2 && h.l > 0.12 && h.l < 0.9) px.push(h);
    }
    const score = (h) => h.s * (1 - Math.abs(h.l - 0.5) * 1.4);
    px.sort((a, b) => score(b) - score(a));
    const gap = (a, b) => { const x = Math.abs(a - b); return Math.min(x, 1 - x); };
    const picks = [];
    for (const h of px) { if (picks.every((q) => gap(q.h, h.h) > 0.08)) picks.push(h); if (picks.length === 4) break; }
    for (let k = picks.length; k < 4; k++) picks.push({ h: ((picks[0] ? picks[0].h : seed * 0.618) + k * 0.23) % 1, s: 0.8 });
    return picks.map((h) => hsl2rgb(h.h, Math.max(0.7, h.s), 0.52));
  }
  let palette = [[0.42, 0.17, 1], [1, 0.24, 0.6], [0.1, 0.83, 1], [1, 0.69, 0.24]]; // before any track: violet, pink, cyan, amber
  function setPalette(i) {
    if (!T[i]) return;
    const img = new Image();
    img.onload = () => { palette = paletteFrom(img, i); dispatchEvent(new CustomEvent("beat:palette", { detail: { palette, index: i } })); };
    img.src = T[i].art;
  }

  window.Beat = { bands, spectrum, loud, get palette() { return palette; } };
})();
