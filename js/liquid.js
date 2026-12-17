// ─────────────────────────────────────────────────────────────
// Site-wide "liquid light". Two parts:
//
// 1. Chrome glows (always on). Liquid *chrome*, not colour: grey metal with bright reflections
//    sliding through it (the client wants the page outside the turntable to stay silver/chrome).
//      [data-liquid="orb"]   soft cloud behind the element (hero name; data-liquid-core darkens
//                            the middle so the chrome logo stands out against it)
//      [data-liquid="line"]  glowing hairline along the element's top edge (section dividers, footer)
//      gallery hover         a halo that blooms behind the hovered photo
//    Options per element: data-liquid-k (strength), data-liquid-pad (glow size in CSS px),
//    data-liquid-pad-y (vertical glow size, to keep an orb clear of nearby content).
//    Each region gets its own small 2D canvas placed *inside* the page (so it scrolls with the
//    content on the compositor, with no lag). One hidden WebGL2 canvas renders each visible region
//    in turn and the result is copied in. Every glow reaches zero inside its own canvas.
//
// 2. The turntable's colour, page-wide (only while music plays). The music stage's colourful
//    liquid light, in the playing track's artwork colours, fills the whole window behind all the
//    content: a fixed canvas, brightest around the deck, with kick ripples spreading out from it
//    and sparkles on busy passages. It fades in on play and out on pause (the stage's own aura in
//    js/vinyl3d.js steps aside meanwhile, so the two never double up).
//
// Music data comes from window.Beat (js/beat.js). One still frame for reduced motion; off if
// WebGL fails.
// ─────────────────────────────────────────────────────────────
(() => {
  // render resolution vs CSS pixels: sharp on high-density screens. The page-wide colour is a
  // full-window shader, so its resolution adapts: it steps down if frames get slow, back up when
  // there's headroom (never below 0.4, never above BG_MAX)
  const DPR = Math.min(devicePixelRatio || 1, 2);
  const SCALE = Math.min(1.5, DPR);
  const BG_MAX = Math.min(1.5, DPR);
  let bgScale = Math.min(BG_MAX, 1), slowT = 0, fastT = 0;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const VS = `#version 300 es
    in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
  const NOISE = `
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
      for (int i = 0; i < 4; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
      return v;
    }`;

  // ── 1. chrome glows ──
  const FS_CHROME = `#version 300 es
    precision highp float;
    uniform vec2 uView;     // region canvas size in device px
    uniform vec2 uOrigin;   // region canvas top-left, page CSS px
    uniform vec2 uSize;     // region canvas size, CSS px
    uniform vec4 uEl;       // the element inside the canvas: x, y, w, h (CSS px, canvas-local)
    uniform vec3 uKind;     // kind (0 orb, 1 line, 2 halo), strength, pad
    uniform float uCore;    // orb only: how dark the core directly behind the element is (0..1)
    uniform float uTime, uKick, uMid, uLive;
    uniform vec2 uMouse;    // page CSS px
    out vec4 o;
    ${NOISE}
    float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
    void main() {
      vec2 lp = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uView * uSize; // canvas-local CSS px, y down
      vec2 c = uEl.xy + uEl.zw * 0.5;
      vec2 px = uOrigin + lp;                                     // page CSS px
      vec2 toM = px - uMouse; float near = exp(-dot(toM, toM) / (260.0 * 260.0));
      vec2 p = px / 420.0 + normalize(toM + 1e-3) * near * 0.06; // the cursor stirs the liquid
      float t = uTime;
      vec2 q = vec2(fbm(p + vec2(0.0, t * 0.11)), fbm(p + vec2(5.2, 1.3) - t * 0.09));
      // the liquid itself pushes every edge in and out, so a glow trails off in wisps rather
      // than ending along an ellipse or a line
      float wob = (q.x - 0.5) * 1.2 + (q.y - 0.5) * 0.7;
      float mask = 0.0, line = 0.0, coreRim = 0.0;
      if (uKind.x < 0.5) {            // orb: a cloud inside the ellipse inscribed in its canvas
        vec2 e = (lp - uSize * 0.5) / (uSize * 0.5);
        float d = length(e), dw = d * (1.0 + wob);
        float dh = d * (1.0 + 0.6 * wob);
        mask = uKind.y * (exp(-dw * dw * 3.2) + 0.16 * exp(-dh * dh * 2.2)) * (1.0 - smoothstep(0.45, 1.0, d)); // the cloud + a faint haze around it
        if (uCore > 0.0) {            // the logo: a dark pocket right behind the letters, and the smoke
                                      // lit brightest in a wispy rim just around them, so they're backlit
          float db = max(sdBox(lp - c, uEl.zw * vec2(0.44, 0.36)), 0.0) / (uEl.w * 0.55) + wob * 0.35;
          mask *= mix(1.0 - uCore, 1.0, smoothstep(0.0, 1.0, db));
          mask *= 1.0 + 0.9 * exp(-pow((db - 1.05) * 2.4, 2.0));
          coreRim = exp(-pow((db - 1.0) * 3.0, 2.0));
        }
      } else if (uKind.x < 1.5) {     // line along the element's top edge, ends dissolving unevenly
        float dy = abs(lp.y - uEl.y);
        float fx = clamp((min(lp.x - uEl.x, uEl.x + uEl.z - lp.x) + wob * uEl.z * 0.1) / (uEl.z * 0.22), 0.0, 1.0);
        line = uKind.y * fx * fx * (exp(-dy * dy / 1.2) + 0.5 * exp(-dy * dy / (uKind.z * uKind.z)));
      } else {                        // halo around a box, wispy, gone well before the canvas edge
        float d = max(sdBox(lp - c, uEl.zw * 0.5), 0.0) / uKind.z, dw = d * (1.0 + wob);
        mask = uKind.y * exp(-dw * dw * 3.0) * (1.0 - smoothstep(0.7, 1.35, d));
      }
      vec2 ed = min(lp, uSize - lp);
      mask *= smoothstep(0.0, uKind.z * 0.5, ed.x) * smoothstep(0.0, min(uKind.z * 0.5, uSize.y * 0.15), ed.y);
      line *= smoothstep(0.0, uKind.z, ed.y);
      float m = clamp(mask, 0.0, 1.2) + clamp(line, 0.0, 1.5);
      if (m < 0.003) { o = vec4(0.0); return; }
      vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2) + t * 0.15), fbm(p + 3.5 * q + vec2(8.3, 2.8) - t * 0.13));
      float f = fbm(p + 3.5 * r);
      // liquid chrome: cool grey metal, lighter where the liquid swells, with bright reflections
      // (thin bands following the flow) sliding through it
      float band = 0.5 + 0.5 * sin(f * 13.0 + r.x * 7.0 + q.y * 4.0);
      float spec = pow(band, 7.0);
      vec3 metal = mix(vec3(0.05, 0.055, 0.07), vec3(0.66, 0.69, 0.76), smoothstep(0.3, 0.9, f));
      vec3 col = metal + vec3(0.95, 0.97, 1.0) * spec * (0.6 + 0.5 * smoothstep(0.3, 0.8, length(q)) + 0.6 * coreRim);
      float inten = (0.9 + 0.5 * near) * (1.0 + uLive * (0.35 * uMid + 0.6 * uKick));
      vec3 cc = col * clamp(mask, 0.0, 1.2) * inten
              + mix(col, vec3(1.0), 0.45) * clamp(line, 0.0, 1.5) * (0.75 + 0.4 * f) * (1.0 + uLive * uKick);
      o = vec4(cc, clamp(max(cc.r, max(cc.g, cc.b)), 0.0, 1.0));
    }`;

  // ── 2. the turntable's colour, page-wide ──
  const FS_COLOUR = `#version 300 es
    precision highp float;
    uniform vec2 uView;     // canvas size in device px
    uniform vec2 uWin;      // window size, CSS px
    uniform vec2 uDeck;     // the turntable's position on screen, CSS px
    uniform float uTime, uClock, uKick, uMid, uHigh, uLevel, uRip, uRipAmp;
    uniform float uSpec[8]; // the EQ, bass → air
    uniform vec3 uC0, uC1, uC2, uC3;
    out vec4 o;
    ${NOISE}
    float eqAt(float x) { x = clamp(x, 0.0, 7.0); int i = int(floor(x)); return mix(uSpec[i], uSpec[min(i + 1, 7)], fract(x)); }
    void main() {
      vec2 px = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uView * uWin; // CSS px, y down
      vec2 uv = (px - uDeck) / uWin.y;                           // window heights from the deck
      float d = length(uv * vec2(0.8, 1.0));
      float rip = exp(-pow((d - uRip) * 6.0, 2.0)) * uRipAmp;     // kick shockwave from the deck
      vec2 p = px / (uWin.y * 0.38) * (1.0 - 0.08 * uKick) + normalize(uv + 1e-4) * rip * 0.3;
      float t = uTime;
      vec2 q = vec2(fbm(p + vec2(0.0, t * 0.11)), fbm(p + vec2(5.2, 1.3) - t * 0.09));
      vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2) + t * 0.15), fbm(p + 3.5 * q + vec2(8.3, 2.8) - t * 0.13));
      float f = fbm(p + 3.5 * r);
      vec3 col = mix(uC0, uC1, clamp(f * f * 2.4, 0.0, 1.0));
      col = mix(col, uC2, clamp(length(q) * 0.95 - 0.25, 0.0, 1.0));
      col = mix(col, uC3, clamp(r.x * r.x * 1.7 - 0.1, 0.0, 1.0));
      // the EQ spreads out from the deck: bass glows around it, the mids further out, the highs at
      // the edges of the page; the distance is warped by the liquid so the zones melt into each other
      float dw = d * (0.7 + 0.75 * q.x) + (r.y - 0.5) * 0.25;
      float eq = eqAt(dw * 8.0);
      col = mix(col, mix(uC0, uC3, clamp(dw * 1.1, 0.0, 1.0)), 0.25);
      float core = exp(-d * d / (0.35 + 0.25 * uMid + 0.2 * uKick));
      float inten = uLevel * (0.12 + 0.95 * eq * eq + 0.3 * uKick * core) * (0.6 + 0.6 * core);
      vec3 c = col * (0.2 + 1.5 * f * f) * inten + col * rip * 0.6 * uLevel;
      // highs: soft round sparkles drifting with the liquid, twinkling smoothly every frame
      vec2 sp = (px / uWin.y + q * 0.04) * 90.0, cell = floor(sp), fr = fract(sp) - 0.5;
      float h = hash(cell), ph = hash(cell + 7.1) * 6.2831;
      float tw = pow(max(0.0, sin(uClock * (2.0 + 3.0 * h) + ph)), 6.0);
      float star = step(0.94, h) * tw * smoothstep(0.22, 0.0, length(fr + (vec2(hash(cell + 3.3), hash(cell + 5.9)) - 0.5) * 0.4));
      c += mix(vec3(1.0), col, 0.35) * star * uHigh * uLevel * (0.5 + 0.6 * core);
      o = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));
    }`;

  // a WebGL2 program drawing one full-screen triangle
  function setup(gl, fs, names) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.clearColor(0, 0, 0, 0);
    return Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)]));
  }
  const ctxOpts = { premultipliedAlpha: true, antialias: false, alpha: true };

  const glc = document.createElement("canvas");
  const gl = glc.getContext("webgl2", ctxOpts);
  if (!gl) return;
  let U, bg = null;
  try {
    U = setup(gl, FS_CHROME, ["uView", "uOrigin", "uSize", "uEl", "uKind", "uCore", "uTime", "uKick", "uMid", "uLive", "uMouse"]);
  } catch (e) { console.warn("liquid light off:", e); return; }
  try {
    const cv = document.createElement("canvas");
    cv.className = "liquid-bg"; cv.setAttribute("aria-hidden", "true");
    const bgl = cv.getContext("webgl2", ctxOpts);
    if (bgl) {
      const BU = setup(bgl, FS_COLOUR, ["uView", "uWin", "uDeck", "uTime", "uClock", "uKick", "uMid", "uHigh", "uLevel", "uRip", "uRipAmp", "uSpec", "uC0", "uC1", "uC2", "uC3"]);
      document.querySelector(".spot")?.before(cv);
      bg = { cv, gl: bgl, U: BU, shown: false };
    }
  } catch (e) { console.warn("page-wide colour off:", e); bg = null; }
  document.documentElement.classList.add("liquid-on");

  // ── chrome regions: a 2D canvas inside each element, inset so the glow can spill out ──
  const KIND = { orb: 0, line: 1, halo: 2 };
  const makeCanvas = (host, cls) => {
    const cv = document.createElement("canvas");
    cv.className = "liquid " + cls; cv.setAttribute("aria-hidden", "true");
    host.prepend(cv);
    return { cv, ctx: cv.getContext("2d") };
  };
  const regions = [...document.querySelectorAll("[data-liquid]")].map((el) => {
    const kind = KIND[el.dataset.liquid] ?? 0, pad = +(el.dataset.liquidPad || 60);
    const r = { el, kind, pad, k: +(el.dataset.liquidK || 0.6), core: +(el.dataset.liquidCore || 0), ...makeCanvas(el, "liquid-" + el.dataset.liquid) };
    if (kind === KIND.line) Object.assign(r.cv.style, { left: "0", top: `${-pad * 2}px`, width: "100%", height: `${pad * 4}px` });
    else {
      const py = +(el.dataset.liquidPadY || pad);
      Object.assign(r.cv.style, { left: `${-pad * 2.5}px`, top: `${-py * 2.5}px`, width: `calc(100% + ${pad * 5}px)`, height: `calc(100% + ${py * 5}px)` });
    }
    return r;
  });
  // gallery halo: one canvas inside the wall, moved behind whichever photo is hovered
  const wall = document.getElementById("wall");
  const halo = wall ? { el: null, kind: KIND.halo, pad: 20, k: 0.95, level: 0, ...makeCanvas(wall, "liquid-halo") } : null;

  // which regions are near the screen
  const near = new Set();
  const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? near.add(e.target) : near.delete(e.target))), { rootMargin: "200px" });
  regions.forEach((r) => io.observe(r.cv));
  if (halo) io.observe(wall);

  // the page-wide colour takes the playing track's palette
  const pal = (window.Beat ? Beat.palette : [[0.42, 0.17, 1], [1, 0.24, 0.6], [0.1, 0.83, 1], [1, 0.69, 0.24]]).map((c) => c.slice());
  let target = pal.map((c) => c.slice());
  addEventListener("beat:palette", (e) => (target = e.detail.palette.map((c) => c.slice())));

  // pointer (page coords) + hover state
  const mouse = { x: -1e5, y: -1e5 };
  addEventListener("pointermove", (e) => { mouse.x = e.pageX; mouse.y = e.pageY; }, { passive: true });
  document.addEventListener("pointerleave", () => { mouse.x = mouse.y = -1e5; });
  let hoverFrame = null;
  document.addEventListener("pointerover", (e) => {
    const t = e.target.closest ? e.target : null;
    const f = t && t.closest("#wall .frame");
    if (f) hoverFrame = f; else if (!(t && t.closest("#wall"))) hoverFrame = null;
  });
  document.addEventListener("pointerout", (e) => { const rt = e.relatedTarget; if (!rt || !rt.closest || !rt.closest("#wall .frame")) hoverFrame = null; });

  // draw one chrome region: render into the GL canvas at the region's size, copy into its 2D canvas
  function draw(r, kindK, elRect, cvRect) {
    const w = Math.max(1, Math.round(cvRect.width * SCALE)), h = Math.max(1, Math.round(cvRect.height * SCALE));
    if (r.cv.width !== w || r.cv.height !== h) { r.cv.width = w; r.cv.height = h; }
    if (glc.width < w || glc.height < h) { glc.width = Math.max(glc.width, w); glc.height = Math.max(glc.height, h); }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(U.uView, w, h);
    gl.uniform2f(U.uOrigin, cvRect.left + scrollX, cvRect.top + scrollY);
    gl.uniform2f(U.uSize, cvRect.width, cvRect.height);
    gl.uniform4f(U.uEl, elRect.left - cvRect.left, elRect.top - cvRect.top, elRect.width, elRect.height);
    gl.uniform3f(U.uKind, r.kind, kindK, r.pad); gl.uniform1f(U.uCore, r.core || 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    r.ctx.clearRect(0, 0, w, h);
    r.ctx.drawImage(glc, 0, glc.height - h, w, h, 0, 0, w, h); // GL draws bottom-up from the canvas's bottom-left
  }

  // the page-wide colour layer
  const stage = document.getElementById("stage");
  let bgLevel = 0, ripT0 = -10, ripA = 0, lastKick = 0;
  const eq8 = new Float32Array(8);
  function drawBackdrop(now, dt, B, kickS, midS, flow) {
    const on = !!(B.live && window.Player && Player.playing);
    bgLevel += ((on ? 1 : 0) - bgLevel) * Math.min(1, dt * (on ? 1.2 : 0.8));
    const t = now / 1000;
    if (B.kick > 0.5 && lastKick <= 0.5) { ripT0 = t; ripA = Math.min(1, B.kick); }
    lastKick = B.kick;
    if (bgLevel < 0.003) { if (bg.shown) { bg.gl.clear(bg.gl.COLOR_BUFFER_BIT); bg.cv.style.visibility = "hidden"; bg.shown = false; } return; }
    if (!bg.shown) { bg.cv.style.visibility = "visible"; bg.shown = true; }
    const g = bg.gl, BU = bg.U;
    if (dt > 0.021) { slowT += dt; fastT = 0; } else if (dt < 0.0135) { fastT += dt; slowT = Math.max(0, slowT - dt * 0.5); }
    if (slowT > 1.2) { bgScale = Math.max(0.4, bgScale * 0.85); slowT = 0; }
    if (fastT > 4 && bgScale < BG_MAX) { bgScale = Math.min(BG_MAX, bgScale * 1.1); fastT = 0; }
    const w = Math.max(1, Math.round(innerWidth * bgScale)), h = Math.max(1, Math.round(innerHeight * bgScale));
    if (bg.cv.width !== w || bg.cv.height !== h) { bg.cv.width = w; bg.cv.height = h; }
    g.viewport(0, 0, w, h);
    const sr = stage ? stage.getBoundingClientRect() : { left: 0, width: innerWidth, top: 0, height: innerHeight };
    g.uniform2f(BU.uView, w, h); g.uniform2f(BU.uWin, innerWidth, innerHeight);
    g.uniform2f(BU.uDeck, sr.left + sr.width / 2, sr.top + sr.height * 0.66);
    g.uniform1f(BU.uTime, flow); g.uniform1f(BU.uClock, t);
    g.uniform1f(BU.uKick, kickS); g.uniform1f(BU.uMid, midS); g.uniform1f(BU.uHigh, B.high || 0); g.uniform1f(BU.uLevel, bgLevel);
    g.uniform1f(BU.uRip, (t - ripT0) * 0.9); g.uniform1f(BU.uRipAmp, ripA * Math.exp(-(t - ripT0) * 2.2));
    // 16 measured bands → 8 (the louder of each pair)
    const S = window.Beat && Beat.spectrum ? Beat.spectrum() : null;
    for (let k = 0; k < 8; k++) { const v = S ? Math.max(S[2 * k], S[2 * k + 1]) : 0; eq8[k] += (v - eq8[k]) * Math.min(1, dt * (v > eq8[k] ? 35 : 10)); }
    g.uniform1fv(BU.uSpec, eq8);
    g.uniform3fv(BU.uC0, pal[0]); g.uniform3fv(BU.uC1, pal[1]); g.uniform3fv(BU.uC2, pal[2]); g.uniform3fv(BU.uC3, pal[3]);
    g.clear(g.COLOR_BUFFER_BIT);
    g.drawArrays(g.TRIANGLES, 0, 3);
  }

  let flow = 0, last = performance.now(), kickS = 0, midS = 0, liveS = 0, drewStill = false;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (document.hidden) return;
    const B = window.Beat ? Beat.bands() : { live: false, kick: 0, mid: 0, high: 0 };
    liveS += ((B.live ? 1 : 0) - liveS) * Math.min(1, dt * 2);
    kickS += (B.kick - kickS) * Math.min(1, dt * 20);
    midS += (B.mid - midS) * Math.min(1, dt * 6);
    if (!still) flow += dt * (0.18 + liveS * (0.2 + 1.0 * midS));
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) pal[k][j] += (target[k][j] - pal[k][j]) * Math.min(1, dt * 1.2);
    if (bg) drawBackdrop(now, dt, B, kickS, midS, flow);
    if (still && drewStill && !hoverFrame) return;

    gl.uniform1f(U.uTime, flow); gl.uniform1f(U.uKick, kickS); gl.uniform1f(U.uMid, midS); gl.uniform1f(U.uLive, liveS);
    gl.uniform2f(U.uMouse, mouse.x, mouse.y);
    for (const r of regions) {
      if (!near.has(r.cv)) continue;
      draw(r, r.k, r.el.getBoundingClientRect(), r.cv.getBoundingClientRect());
    }
    if (halo && near.has(wall)) {
      const hf = hoverFrame && hoverFrame.classList.contains("shown") ? hoverFrame : null; // not before it wipes in
      if (hf) halo.el = hf;
      halo.level += ((hf ? 1 : 0) - halo.level) * Math.min(1, dt * (hf ? 6 : 3));
      if (halo.el && halo.level > 0.01) {
        const f = halo.el, p = halo.pad * 1.6;
        Object.assign(halo.cv.style, { left: `${f.offsetLeft - p}px`, top: `${f.offsetTop - p}px`, width: `${f.offsetWidth + 2 * p}px`, height: `${f.offsetHeight + 2 * p}px`, display: "block" });
        draw(halo, halo.k * halo.level, f.getBoundingClientRect(), halo.cv.getBoundingClientRect());
      } else halo.cv.style.display = "none";
    }
    drewStill = true;
  }
  requestAnimationFrame(frame);

  // the stage's own aura (js/vinyl3d.js) checks this and steps aside while the page-wide layer is up
  window.LiquidPage = { get on() { return !!bg; } };
})();
