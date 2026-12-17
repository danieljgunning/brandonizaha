// ─────────────────────────────────────────────────────────────
// Shared music reactivity for the whole page: window.Beat.
//   Beat.bands()    → { live, kick, mid, high }  (0–1, right now)
//   Beat.spectrum() → Float32Array(16): the EQ, sub-bass … air, 0–1 (zeros when nothing plays)
//   Beat.palette    → 4 vivid [r, g, b] sRGB colours (0–1) from the playing track's artwork
//   "beat:palette" window event when the palette changes
// Used by the 3D music stage (js/vinyl3d.js) and the site-wide liquid light (js/liquid.js).
//
// LIVE: the site plays Brandon's own audio files (js/main.js), so the sound is analysed as it
// plays: the <audio> element is routed through a Web Audio AnalyserNode and read every frame.
//   spectrum – 16 log-spaced bands, 35 Hz – 14 kHz. Each band has its own automatic gain (it
//              learns that band's floor and peaks), so every part of the EQ uses its full range,
//              then the overall loudness scales it so drops hit harder than quiet passages.
//              Fast attack, smooth release (longer for the lows) – an analyser that moves, not flickers.
//   kick     – onsets in the low end (40–130 Hz): the energy jumping above its recent average,
//              rendered as an instant hit that decays; re-arms only after the hit has passed
//   mid      – the body of the mix (≈200 Hz – 2.5 kHz bands)
//   high     – the top bands (hi-hats, shimmer)
// ─────────────────────────────────────────────────────────────
(() => {
  const T = window.TRACKS || [];
  const NB = 16, spec = new Float32Array(NB);
  let ctx = null, an = null, freq = null, bins = [], lowBins = [0, 1];
  let playing = false, lastT = 0, warm = 0;
  const floor = new Float32Array(NB).fill(NaN), peak = new Float32Array(NB), raw = new Float32Array(NB), sm = new Float32Array(NB);
  let loudFloor = NaN, loudPeak = 0, loudN = 0;
  let kFast = NaN, kSlow = 0, kArmed = true, kLast = 0, kEnv = 0, kAvg = 1;
  let mid = 0, high = 0;

  addEventListener("player:state", (e) => (playing = e.detail.playing));
  addEventListener("player:track", (e) => setPalette(e.detail.index));
  addEventListener("player:gesture", start);

  // inside the click that starts playback (browsers only allow audio to start from a gesture)
  function start() {
    if (ctx) { if (ctx.state !== "running") ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    const el = window.Player && Player.audio;
    if (!AC || !el) return;
    try {
      ctx = new AC({ latencyHint: "interactive" });
      const src = ctx.createMediaElementSource(el);
      an = ctx.createAnalyser();
      an.fftSize = 2048;             // ~43 ms window: tight timing, ~23 Hz resolution
      an.smoothingTimeConstant = 0;  // smoothing is done per band below
      an.minDecibels = -110; an.maxDecibels = -10;
      // the analyser hears the sound a moment before the speakers do: its ~43 ms window and the
      // frame it takes to draw would otherwise put every reaction just behind the beat
      const delay = ctx.createDelay(0.2);
      delay.delayTime.value = Math.max(0, Math.min(0.06, 0.07 - (ctx.outputLatency || 0.015) - (ctx.baseLatency || 0.005)));
      src.connect(an); src.connect(delay); delay.connect(ctx.destination);
      freq = new Float32Array(an.frequencyBinCount);
      const hz = ctx.sampleRate / an.fftSize, top = freq.length - 1;
      const bin = (f) => Math.min(top, Math.max(1, Math.round(f / hz)));
      for (let b = 0; b < NB; b++) {
        const lo = 35 * Math.pow(14000 / 35, b / NB), hi = 35 * Math.pow(14000 / 35, (b + 1) / NB);
        const a = bin(lo), z = Math.max(a, bin(hi) - 1);
        bins.push([a, z]);
      }
      lowBins = [bin(40), Math.max(bin(40), bin(130))];
      if (ctx.state !== "running") ctx.resume();
    } catch (e) { console.warn("live analysis off:", e); ctx = an = null; }
  }

  const dbOf = (a, z) => {
    let p = 0;
    for (let k = a; k <= z; k++) p += Math.pow(10, freq[k] / 10);
    return 10 * Math.log10(p / (z - a + 1) + 1e-12);
  };
  const ease = (v, target, dt, up, down) => v + (target - v) * (1 - Math.exp(-dt / (target > v ? up : down)));

  // one analysis per animation frame, however many visuals ask for it
  function update() {
    const now = performance.now();
    if (now - lastT < 4) return;
    const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016); lastT = now;
    const live = playing && an && ctx.state === "running";
    if (!live) {
      for (let b = 0; b < NB; b++) spec[b] = sm[b] = ease(spec[b], 0, dt, 0.02, 0.25);
      kEnv *= Math.exp(-dt / 0.13); mid = ease(mid, 0, dt, 0.02, 0.3); high = ease(high, 0, dt, 0.02, 0.2);
      warm = 0;
      return;
    }
    an.getFloatFrequencyData(freq);
    warm = Math.min(1, warm + dt / 0.5); // eases in over the first moments of a track

    // overall loudness, normalised by its own slow gain (so quiet passages stay calm)
    let sum = 0;
    for (let b = 0; b < NB; b++) { raw[b] = dbOf(bins[b][0], bins[b][1]); sum += raw[b]; }
    const L = sum / NB;
    if (L > -95) {
      if (Number.isNaN(loudFloor)) { loudFloor = L - 15; loudPeak = L; }
      loudPeak = L > loudPeak ? L : ease(loudPeak, L, dt, 1, 4);
      loudFloor = ease(loudFloor, L, dt, 6, 0.3);
    }
    loudN = Number.isNaN(loudFloor) ? 0 : Math.min(1, Math.max(0, (L - loudFloor) / Math.max(18, loudPeak - loudFloor)));

    // the EQ: each band's own automatic gain (floor follows its dips, peak its hits) → gated and
    // shaped → fast attack, smooth release; tuned offline on all 12 songs
    for (let b = 0; b < NB; b++) {
      const d = raw[b];
      let x = 0;
      if (d > -100) {
        if (Number.isNaN(floor[b])) { floor[b] = d - 12; peak[b] = d; }
        peak[b] = d > peak[b] ? d : ease(peak[b], d, dt, 1, 4);
        floor[b] = ease(floor[b], d, dt, 6, 0.3);
        x = Math.min(1, Math.max(0, (d - floor[b]) / Math.max(12, peak[b] - floor[b])));
      }
      x = Math.pow(Math.max(0, (x - 0.12) / 0.88), 1.4) * (0.4 + 0.6 * loudN) * warm;
      sm[b] = ease(sm[b], x, dt, 0.015, 0.22 - 0.09 * (b / (NB - 1)));
    }
    // neighbouring bands move together, like a real analyser, instead of jittering apart
    for (let b = 0; b < NB; b++) spec[b] = 0.25 * sm[Math.max(0, b - 1)] + 0.5 * sm[b] + 0.25 * sm[Math.min(NB - 1, b + 1)];

    // kick: low-end (40–130 Hz) energy jumping above its recent average
    const e = dbOf(lowBins[0], lowBins[1]);
    if (Number.isNaN(kFast)) kFast = kSlow = e;
    kFast = ease(kFast, e, dt, 0.006, 0.03);
    kSlow = ease(kSlow, e, dt, 0.15, 0.15);
    const nov = kFast - kSlow;
    kAvg = ease(kAvg, Math.max(0, nov), dt, 1.5, 1.5);
    const thr = Math.max(1.5, kAvg * 1.2 + 1);
    const t = now / 1000;
    if (kArmed && nov > thr && t - kLast > 0.1) {
      kEnv = Math.max(kEnv, Math.min(1, 0.62 + (nov - thr) / 10) * (0.55 + 0.45 * loudN) * warm);
      kLast = t; kArmed = false;
    }
    if (nov < thr * 0.5) kArmed = true;
    kEnv *= Math.exp(-dt / 0.13);

    let m = 0; for (let b = 5; b <= 10; b++) m += spec[b];
    mid = ease(mid, Math.min(1, (m / 6) * 1.2), dt, 0.03, 0.18);
    high = Math.pow(Math.max(spec[12], spec[13], spec[14], spec[15]), 1.3);
  }

  const OFF = { live: false, kick: 0, mid: 0, high: 0 };
  function bands() {
    update();
    if (!playing || !an) return OFF;
    return { live: true, kick: kEnv, mid, high };
  }
  function spectrum() { update(); return spec; }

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

  window.Beat = { bands, spectrum, loud: () => loudN, get palette() { return palette; } };
})();
