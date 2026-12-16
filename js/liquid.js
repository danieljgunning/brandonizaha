// ─────────────────────────────────────────────────────────────
// Site-wide "liquid light": the music stage's abstract visualiser, carried around the page.
// One fixed, low-resolution WebGL canvas sits behind the content (z-index 0, above .spot) and
// paints liquid light only inside "regions":
//   [data-liquid="orb"]   soft elliptical cloud around the element (hero name, contact links)
//   [data-liquid="line"]  glowing hairline along the element's top edge (section dividers, footer)
//   gallery hover         a halo that blooms behind the hovered photo
// Options per element: data-liquid-k (strength), data-liquid-pad (glow size in CSS px).
// Colours and pulse follow the playing track via window.Beat (js/beat.js); with nothing playing
// it flows slowly in a default palette. Off for reduced motion (one still frame) and if WebGL fails.
// ─────────────────────────────────────────────────────────────
(() => {
  const MAX = 16, SCALE = 0.5; // regions, render resolution vs CSS pixels
  const canvas = document.createElement("canvas");
  canvas.className = "liquid"; canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false, alpha: true });
  if (!gl) return;
  document.querySelector(".spot")?.after(canvas);
  document.documentElement.classList.add("liquid-on");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const vs = `#version 300 es
    in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
  const fs = `#version 300 es
    precision highp float;
    uniform vec2 uRes; uniform float uScale, uTime, uClock, uKick, uMid, uLive;
    uniform vec2 uMouse;
    uniform vec3 uC0, uC1, uC2, uC3;
    uniform vec4 uR[${MAX}]; // x, y (top-left, CSS px from the top), w, h
    uniform vec4 uP[${MAX}]; // kind (0 orb, 1 line, 2 halo), strength, pad (CSS px), unused
    uniform int uN;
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
      vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale; // CSS px, y down
      float mask = 0.0, line = 0.0;
      for (int i = 0; i < ${MAX}; i++) {
        if (i >= uN) break;
        vec4 r = uR[i], q = uP[i];
        vec2 c = r.xy + r.zw * 0.5;
        if (q.x < 0.5) {            // orb
          vec2 e = (px - c) / (r.zw * 0.5 + q.z);
          mask += q.y * exp(-dot(e, e) * 2.2);
        } else if (q.x < 1.5) {     // line along the top edge
          float dy = abs(px.y - r.y), fx = clamp(min(px.x - r.x, r.x + r.z - px.x) / (r.z * 0.18), 0.0, 1.0);
          line += q.y * fx * (exp(-dy * dy / 1.2) + 0.5 * exp(-dy * dy / (q.z * q.z)));
        } else {                    // halo around a box
          float d = max(sdBox(px - c, r.zw * 0.5), 0.0) / q.z;
          mask += q.y * exp(-d * d * 3.0);
        }
      }
      float m = clamp(mask, 0.0, 1.2) + clamp(line, 0.0, 1.5);
      if (m < 0.003) { o = vec4(0.0); return; }
      // the cursor stirs the liquid and brightens it nearby
      vec2 toM = px - uMouse; float near = exp(-dot(toM, toM) / (260.0 * 260.0));
      vec2 p = px / 420.0 + normalize(toM + 1e-3) * near * 0.06;
      float t = uTime;
      vec2 q = vec2(fbm(p + vec2(0.0, t * 0.11)), fbm(p + vec2(5.2, 1.3) - t * 0.09));
      vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2) + t * 0.15), fbm(p + 3.5 * q + vec2(8.3, 2.8) - t * 0.13));
      float f = fbm(p + 3.5 * r);
      vec3 col = mix(uC0, uC1, clamp(f * f * 2.4, 0.0, 1.0));
      col = mix(col, uC2, clamp(length(q) * 0.95 - 0.25, 0.0, 1.0));
      col = mix(col, uC3, clamp(r.x * r.x * 1.7 - 0.1, 0.0, 1.0));
      float inten = (0.95 + 0.45 * near) * (1.0 + uLive * (0.4 * uMid + 0.6 * uKick));
      vec3 c = col * (0.25 + 1.4 * f * f) * clamp(mask, 0.0, 1.2) * inten
             + mix(col, vec3(1.0), 0.25) * clamp(line, 0.0, 1.5) * (0.7 + 0.5 * f) * (1.0 + uLive * uKick);
      float a = clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0);
      o = vec4(c, a);
    }`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { console.warn("liquid light off:", e); canvas.remove(); document.documentElement.classList.remove("liquid-on"); return; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const n of ["uRes", "uScale", "uTime", "uClock", "uKick", "uMid", "uLive", "uMouse", "uC0", "uC1", "uC2", "uC3", "uR", "uP", "uN"]) U[n] = gl.getUniformLocation(prog, n);
  gl.clearColor(0, 0, 0, 0);

  const resize = () => {
    const w = Math.round(innerWidth * SCALE), h = Math.round(innerHeight * SCALE);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  };
  addEventListener("resize", resize); resize();

  // colours: lerp towards the playing track's palette
  const toLin = (c) => c.map((v) => Math.pow(v, 1.25)); // a touch deeper than sRGB: richer over black
  const pal = (window.Beat ? Beat.palette : [[0.42, 0.17, 1], [1, 0.24, 0.6], [0.1, 0.83, 1], [1, 0.69, 0.24]]).map(toLin);
  let target = pal.map((c) => c.slice());
  addEventListener("beat:palette", (e) => (target = e.detail.palette.map(toLin)));

  // pointer + gallery hover
  const mouse = { x: -9999, y: -9999 };
  addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  document.addEventListener("pointerleave", () => { mouse.x = mouse.y = -9999; });
  let hoverEl = null, hoverK = 0, lastHover = null, btnBoost = 0, btnOn = false;
  document.addEventListener("pointerover", (e) => {
    const f = e.target.closest && e.target.closest("#wall .frame");
    if (f) { hoverEl = f; lastHover = f; } else if (!e.target.closest("#wall")) hoverEl = null;
    btnOn = !!(e.target.closest && e.target.closest(".links .btn"));
  });
  document.addEventListener("pointerout", (e) => { if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest("#wall .frame")) hoverEl = null; });

  const R = new Float32Array(MAX * 4), P = new Float32Array(MAX * 4);
  const els = () => document.querySelectorAll("[data-liquid]");
  let flow = 0, last = performance.now(), kickS = 0, midS = 0, liveS = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const B = window.Beat ? Beat.bands() : { live: false, kick: 0, mid: 0 };
    liveS += ((B.live ? 1 : 0) - liveS) * Math.min(1, dt * 2);
    kickS += (B.kick - kickS) * Math.min(1, dt * 20);
    midS += (B.mid - midS) * Math.min(1, dt * 6);
    if (!still) flow += dt * (0.18 + liveS * (0.2 + 1.0 * midS));
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) pal[k][j] += (target[k][j] - pal[k][j]) * Math.min(1, dt * 1.2);
    hoverK += ((hoverEl ? 1 : 0) - hoverK) * Math.min(1, dt * (hoverEl ? 6 : 3));
    btnBoost += ((btnOn ? 1 : 0) - btnBoost) * Math.min(1, dt * 5);

    // gather the regions that are on screen
    let n = 0;
    const add = (r, kind, k, pad) => {
      if (n >= MAX || k <= 0.002) return;
      if (r.bottom < -pad || r.top > innerHeight + pad || r.right < -pad || r.left > innerWidth + pad) return;
      R.set([r.left, r.top, r.width, r.height], n * 4); P.set([kind, k, pad, 0], n * 4); n++;
    };
    for (const el of els()) {
      const kind = { orb: 0, line: 1, halo: 2 }[el.dataset.liquid] ?? 0;
      let k = +(el.dataset.liquidK || 0.6);
      if (el.matches(".links")) k += btnBoost * 0.45;
      add(el.getBoundingClientRect(), kind, k, +(el.dataset.liquidPad || 60));
    }
    if (lastHover && hoverK > 0.01) add(lastHover.getBoundingClientRect(), 2, hoverK * 0.95, 34);
    if (!n) { gl.clear(gl.COLOR_BUFFER_BIT); return; }

    gl.uniform2f(U.uRes, canvas.width, canvas.height); gl.uniform1f(U.uScale, canvas.width / innerWidth);
    gl.uniform1f(U.uTime, flow); gl.uniform1f(U.uClock, now / 1000);
    gl.uniform1f(U.uKick, kickS); gl.uniform1f(U.uMid, midS); gl.uniform1f(U.uLive, liveS);
    gl.uniform2f(U.uMouse, mouse.x, mouse.y);
    gl.uniform3fv(U.uC0, pal[0]); gl.uniform3fv(U.uC1, pal[1]); gl.uniform3fv(U.uC2, pal[2]); gl.uniform3fv(U.uC3, pal[3]);
    gl.uniform4fv(U.uR, R); gl.uniform4fv(U.uP, P); gl.uniform1i(U.uN, n);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  requestAnimationFrame(frame);
})();
