// ─────────────────────────────────────────────────────────────
// Site-wide "liquid light": the music visualiser's abstract style, carried around the page.
// Regions:
//   [data-liquid="orb"]   soft elliptical cloud behind the element (hero name, contact links)
//   [data-liquid="line"]  glowing hairline along the element's top edge (section dividers, footer)
//   gallery hover         a halo that blooms behind the hovered photo
// Options per element: data-liquid-k (strength), data-liquid-pad (glow size in CSS px).
//
// Each region gets its own small 2D canvas placed *inside* the page (so it scrolls with the
// content on the compositor, with no lag or swimming). One hidden WebGL2 canvas renders each
// visible region in turn and the result is copied into that region's canvas. Noise is sampled
// in page coordinates, so the liquid flows continuously across regions.
// Colours and pulse follow the playing track via window.Beat (js/beat.js); with nothing playing
// it flows slowly in a default palette. One still frame for reduced motion; off if WebGL fails.
// ─────────────────────────────────────────────────────────────
(() => {
  const SCALE = 0.5; // render resolution vs CSS pixels (it's soft light; half-res is plenty)
  const glc = document.createElement("canvas");
  const gl = glc.getContext("webgl2", { premultipliedAlpha: true, antialias: false, alpha: true, preserveDrawingBuffer: false });
  if (!gl) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const vs = `#version 300 es
    in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
  const fs = `#version 300 es
    precision highp float;
    uniform vec2 uView;     // viewport size in device px (region canvas)
    uniform vec2 uOrigin;   // region canvas top-left, page CSS px
    uniform vec2 uSize;     // region canvas size, CSS px
    uniform vec4 uEl;       // the element inside the canvas: x, y, w, h (CSS px, canvas-local)
    uniform vec3 uKind;     // kind (0 orb, 1 line, 2 halo), strength, pad
    uniform float uTime, uKick, uMid, uLive;
    uniform vec2 uMouse;    // page CSS px
    uniform vec3 uC0, uC1, uC2, uC3;
    out vec4 o;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
      for (int i = 0; i < 4; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
      return v;
    }
    float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
    void main() {
      vec2 lp = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uView * uSize; // canvas-local CSS px, y down
      vec2 c = uEl.xy + uEl.zw * 0.5;
      float mask = 0.0, line = 0.0;
      if (uKind.x < 0.5) {            // orb: an ellipse that reaches zero inside the canvas (no corners)
        vec2 e = (lp - uSize * 0.5) / (uSize * 0.5);
        float d = length(e);
        mask = uKind.y * exp(-d * d * 2.6) * (1.0 - smoothstep(0.45, 0.98, d));
      } else if (uKind.x < 1.5) {     // line along the element's top edge
        float dy = abs(lp.y - uEl.y), fx = clamp(min(lp.x - uEl.x, uEl.x + uEl.z - lp.x) / (uEl.z * 0.18), 0.0, 1.0);
        line = uKind.y * fx * (exp(-dy * dy / 1.2) + 0.5 * exp(-dy * dy / (uKind.z * uKind.z)));
      } else {                        // halo around a box, gone well before the canvas edge
        float d = max(sdBox(lp - c, uEl.zw * 0.5), 0.0) / uKind.z;
        mask = uKind.y * exp(-d * d * 3.0) * (1.0 - smoothstep(0.7, 1.35, d));
      }
      // fade out before the canvas edge so the glow never shows a hard rectangle
      vec2 ed = min(lp, uSize - lp);
      mask *= smoothstep(0.0, uKind.z * 0.5, ed.x) * smoothstep(0.0, min(uKind.z * 0.5, uSize.y * 0.15), ed.y);
      line *= smoothstep(0.0, uKind.z, ed.y);
      float m = clamp(mask, 0.0, 1.2) + clamp(line, 0.0, 1.5);
      if (m < 0.003) { o = vec4(0.0); return; }
      vec2 px = uOrigin + lp;                                     // page CSS px
      vec2 toM = px - uMouse; float near = exp(-dot(toM, toM) / (260.0 * 260.0));
      vec2 p = px / 420.0 + normalize(toM + 1e-3) * near * 0.06; // the cursor stirs the liquid
      float t = uTime;
      vec2 q = vec2(fbm(p + vec2(0.0, t * 0.11)), fbm(p + vec2(5.2, 1.3) - t * 0.09));
      vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2) + t * 0.15), fbm(p + 3.5 * q + vec2(8.3, 2.8) - t * 0.13));
      float f = fbm(p + 3.5 * r);
      vec3 col = mix(uC0, uC1, clamp(f * f * 2.4, 0.0, 1.0));
      col = mix(col, uC2, clamp(length(q) * 0.95 - 0.25, 0.0, 1.0));
      col = mix(col, uC3, clamp(r.x * r.x * 1.7 - 0.1, 0.0, 1.0));
      float inten = (0.95 + 0.45 * near) * (1.0 + uLive * (0.4 * uMid + 0.6 * uKick));
      vec3 cc = col * (0.25 + 1.4 * f * f) * clamp(mask, 0.0, 1.2) * inten
              + mix(col, vec3(1.0), 0.25) * clamp(line, 0.0, 1.5) * (0.7 + 0.5 * f) * (1.0 + uLive * uKick);
      o = vec4(cc, clamp(max(cc.r, max(cc.g, cc.b)), 0.0, 1.0));
    }`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { console.warn("liquid light off:", e); return; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const n of ["uView", "uOrigin", "uSize", "uEl", "uKind", "uTime", "uKick", "uMid", "uLive", "uMouse", "uC0", "uC1", "uC2", "uC3"]) U[n] = gl.getUniformLocation(prog, n);
  gl.clearColor(0, 0, 0, 0);
  document.documentElement.classList.add("liquid-on");

  // ── regions: a 2D canvas inside each element, inset by -pad so the glow can spill out ──
  const KIND = { orb: 0, line: 1, halo: 2 };
  const makeCanvas = (host, cls) => {
    const cv = document.createElement("canvas");
    cv.className = "liquid " + cls; cv.setAttribute("aria-hidden", "true");
    host.prepend(cv);
    return { cv, ctx: cv.getContext("2d") };
  };
  const regions = [...document.querySelectorAll("[data-liquid]")].map((el) => {
    const kind = KIND[el.dataset.liquid] ?? 0, pad = +(el.dataset.liquidPad || 60);
    const r = { el, kind, pad, k: +(el.dataset.liquidK || 0.6), boost: 0, ...makeCanvas(el, "liquid-" + el.dataset.liquid) };
    // lines only need a strip along the top edge; orbs spill out on every side
    if (kind === KIND.line) Object.assign(r.cv.style, { left: "0", top: `${-pad * 2}px`, width: "100%", height: `${pad * 4}px` });
    else {
      // orbs fill an ellipse inscribed in their canvas; data-liquid-pad-y keeps one out of nearby
      // content vertically (e.g. the contact glow between the photos and the footer line)
      const py = +(el.dataset.liquidPadY || pad);
      Object.assign(r.cv.style, { left: `${-pad * 2.5}px`, top: `${-py * 2.5}px`, width: `calc(100% + ${pad * 5}px)`, height: `calc(100% + ${py * 5}px)` });
    }
    return r;
  });
  // gallery halo: one canvas inside the wall, moved behind whichever photo is hovered
  const wall = document.getElementById("wall");
  const halo = wall ? { el: null, kind: KIND.halo, pad: 34, k: 0.95, level: 0, ...makeCanvas(wall, "liquid-halo") } : null;

  // which regions are near the screen
  const near = new Set();
  const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? near.add(e.target) : near.delete(e.target))), { rootMargin: "200px" });
  regions.forEach((r) => io.observe(r.cv));
  if (halo) io.observe(wall);

  // colours: lerp towards the playing track's palette
  const toLin = (c) => c.map((v) => Math.pow(v, 1.25)); // a touch deeper than sRGB: richer over black
  const pal = (window.Beat ? Beat.palette : [[0.42, 0.17, 1], [1, 0.24, 0.6], [0.1, 0.83, 1], [1, 0.69, 0.24]]).map(toLin);
  let target = pal.map((c) => c.slice());
  addEventListener("beat:palette", (e) => (target = e.detail.palette.map(toLin)));

  // pointer (page coords) + hover state
  const mouse = { x: -1e5, y: -1e5 };
  addEventListener("pointermove", (e) => { mouse.x = e.pageX; mouse.y = e.pageY; }, { passive: true });
  document.addEventListener("pointerleave", () => { mouse.x = mouse.y = -1e5; });
  let hoverFrame = null, btnOn = false;
  document.addEventListener("pointerover", (e) => {
    const t = e.target.closest ? e.target : null;
    const f = t && t.closest("#wall .frame");
    if (f) hoverFrame = f; else if (!(t && t.closest("#wall"))) hoverFrame = null;
    btnOn = !!(t && t.closest(".links .btn"));
  });
  document.addEventListener("pointerout", (e) => { const rt = e.relatedTarget; if (!rt || !rt.closest || !rt.closest("#wall .frame")) hoverFrame = null; });

  // draw one region: render into the GL canvas at the region's size, copy into its 2D canvas
  function draw(r, kindK, elRect, cvRect) {
    const w = Math.max(1, Math.round(cvRect.width * SCALE)), h = Math.max(1, Math.round(cvRect.height * SCALE));
    if (r.cv.width !== w || r.cv.height !== h) { r.cv.width = w; r.cv.height = h; }
    if (glc.width < w || glc.height < h) { glc.width = Math.max(glc.width, w); glc.height = Math.max(glc.height, h); }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(U.uView, w, h);
    gl.uniform2f(U.uOrigin, cvRect.left + scrollX, cvRect.top + scrollY);
    gl.uniform2f(U.uSize, cvRect.width, cvRect.height);
    gl.uniform4f(U.uEl, elRect.left - cvRect.left, elRect.top - cvRect.top, elRect.width, elRect.height);
    gl.uniform3f(U.uKind, r.kind, kindK, r.pad);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    r.ctx.clearRect(0, 0, w, h);
    r.ctx.drawImage(glc, 0, glc.height - h, w, h, 0, 0, w, h); // GL draws bottom-up from the canvas's bottom-left
  }

  let flow = 0, last = performance.now(), kickS = 0, midS = 0, liveS = 0, drewStill = false;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (document.hidden) return;
    const B = window.Beat ? Beat.bands() : { live: false, kick: 0, mid: 0 };
    liveS += ((B.live ? 1 : 0) - liveS) * Math.min(1, dt * 2);
    kickS += (B.kick - kickS) * Math.min(1, dt * 20);
    midS += (B.mid - midS) * Math.min(1, dt * 6);
    if (!still) flow += dt * (0.18 + liveS * (0.2 + 1.0 * midS));
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) pal[k][j] += (target[k][j] - pal[k][j]) * Math.min(1, dt * 1.2);
    if (still && drewStill && !hoverFrame && !btnOn) return;

    gl.uniform1f(U.uTime, flow); gl.uniform1f(U.uKick, kickS); gl.uniform1f(U.uMid, midS); gl.uniform1f(U.uLive, liveS);
    gl.uniform2f(U.uMouse, mouse.x, mouse.y);
    gl.uniform3fv(U.uC0, pal[0]); gl.uniform3fv(U.uC1, pal[1]); gl.uniform3fv(U.uC2, pal[2]); gl.uniform3fv(U.uC3, pal[3]);

    for (const r of regions) {
      if (!near.has(r.cv)) continue;
      let k = r.k;
      if (r.el.matches(".links")) { r.boost += ((btnOn ? 1 : 0) - r.boost) * Math.min(1, dt * 5); k += r.boost * 0.45; }
      draw(r, k, r.el.getBoundingClientRect(), r.cv.getBoundingClientRect());
    }
    if (halo && near.has(wall)) {
      const hf = hoverFrame && hoverFrame.classList.contains("shown") ? hoverFrame : null; // not before it wipes in
      if (hf) halo.el = hf;
      halo.level += ((hf ? 1 : 0) - halo.level) * Math.min(1, dt * (hf ? 6 : 3));
      if (halo.el && halo.level > 0.01) {
        // sit the halo canvas behind the photo (wall-local coords), spilling `pad` px out
        const f = halo.el, p = halo.pad * 1.6;
        Object.assign(halo.cv.style, { left: `${f.offsetLeft - p}px`, top: `${f.offsetTop - p}px`, width: `${f.offsetWidth + 2 * p}px`, height: `${f.offsetHeight + 2 * p}px`, display: "block" });
        draw(halo, halo.k * halo.level, f.getBoundingClientRect(), halo.cv.getBoundingClientRect());
      } else halo.cv.style.display = "none";
    }
    drewStill = true;
  }
  requestAnimationFrame(frame);
})();
