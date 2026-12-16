// ─────────────────────────────────────────────────────────────
// 3D music stage: floating vinyl records + chrome turntable (three.js).
// Clicking a record calls window.Player.load(i) (js/main.js); the scene reacts
// to the events main.js emits: player:track, player:state, player:progress.
// ─────────────────────────────────────────────────────────────
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const stage = document.getElementById("stage");
const canvas = document.getElementById("vinylCanvas");
const tip = document.getElementById("recTip");
const TRACKS = window.TRACKS || [];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ── renderer ────────────────────────────────────────────────
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
} catch (e) {
  stage.classList.add("no-webgl");
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050506);
scene.fog = new THREE.Fog(0x050506, 16, 34);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
const camBase = new THREE.Vector3();
const lookTarget = new THREE.Vector3();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.5, 0.93);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ── lights ──────────────────────────────────────────────────
scene.add(new THREE.AmbientLight(0xffffff, 0.12));
const key = new THREE.SpotLight(0xffffff, 1.5, 0, 0.5, 0.7, 0);
key.position.set(2.5, 10, 5.5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.radius = 4;
scene.add(key, key.target);
const rimA = new THREE.PointLight(0xcfd8ff, 1.4, 0, 0); rimA.position.set(-7, 3.5, -4);
const rimB = new THREE.PointLight(0xffffff, 1.4, 0, 0); rimB.position.set(7, 3, -3);
const fill = new THREE.DirectionalLight(0xc8d4ff, 0.15); fill.position.set(-3, 4, 8);
scene.add(rimA, rimB, fill);

// ground: shadow catcher + a soft pool of light under the deck
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.55 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.12; ground.receiveShadow = true;
scene.add(ground);
const glowTex = radialTexture();
const pool = new THREE.Mesh(new THREE.PlaneGeometry(11, 11),
  new THREE.MeshBasicMaterial({ map: glowTex, color: 0xd4dae6, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false }));
pool.rotation.x = -Math.PI / 2; pool.position.y = -0.115;
scene.add(pool);

// ── visualiser: "liquid light" behind the deck ─────────────────────────────
// A camera-facing plane far behind everything, filled with domain-warped noise in colours taken
// from the playing track's artwork, masked to a soft cloud centred behind the turntable.
// It reacts to the estimated bands (see beatMap): kick = swell + a ripple pushing out through
// the colour, mid = brightness, size and flow speed, high = glittering specks. Additive, so
// black stays black when it's quiet.
const aura = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: {
    uTime: { value: 0 }, uKick: { value: 0 }, uMid: { value: 0 }, uHigh: { value: 0 }, uOn: { value: 0 },
    uAspect: { value: 1 }, uCenter: { value: new THREE.Vector2(0.5, 0.45) }, uRip: { value: 0 }, uRipAmp: { value: 0 },
    uC0: { value: new THREE.Color(0x6b2bff) }, uC1: { value: new THREE.Color(0xff3d9a) },
    uC2: { value: new THREE.Color(0x19d3ff) }, uC3: { value: new THREE.Color(0xffb13d) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uKick, uMid, uHigh, uOn, uAspect, uRip, uRipAmp;
    uniform vec2 uCenter;
    uniform vec3 uC0, uC1, uC2, uC3;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
      for (int i = 0; i < 4; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
      return v;
    }
    void main() {
      vec2 uv = vUv - uCenter; uv.x *= uAspect;
      float d = length(uv * vec2(0.8, 1.0));
      float rip = exp(-pow((d - uRip) * 8.0, 2.0)) * uRipAmp;            // kick shockwave
      vec2 p = uv * 2.6 * (1.0 - 0.1 * uKick) + normalize(uv + 1e-4) * rip * 0.3;
      float t = uTime;
      vec2 q = vec2(fbm(p + vec2(0.0, t * 0.11)), fbm(p + vec2(5.2, 1.3) - t * 0.09));
      vec2 r = vec2(fbm(p + 3.5 * q + vec2(1.7, 9.2) + t * 0.15), fbm(p + 3.5 * q + vec2(8.3, 2.8) - t * 0.13));
      float f = fbm(p + 3.5 * r);
      vec3 col = mix(uC0, uC1, clamp(f * f * 2.4, 0.0, 1.0));
      col = mix(col, uC2, clamp(length(q) * 0.95 - 0.25, 0.0, 1.0));
      col = mix(col, uC3, clamp(r.x * r.x * 1.7 - 0.1, 0.0, 1.0));
      float mask = smoothstep(0.5 + 0.18 * uMid + 0.12 * uKick, 0.02, d); // soft cloud behind the deck
      float inten = uOn * (0.25 + 0.5 * uMid + 0.55 * uKick);
      vec3 c = col * (0.2 + 1.5 * f * f) * inten * mask;
      c += col * rip * 0.7 * mask * uOn;
      vec2 g = floor(vUv * vec2(uAspect, 1.0) * 240.0);                  // highs: glitter
      c += vec3(step(1.0 - 0.025 * uHigh, hash(g + floor(t * 30.0)))) * uHigh * mask * uOn * 0.55;
      gl_FragColor = vec4(c, 1.0);
    }`,
}));
aura.renderOrder = -1;
camera.add(aura); scene.add(camera); // rides with the camera, always filling the view
const auraTarget = [0, 1, 2, 3].map(() => new THREE.Color());
const auraU = aura.material.uniforms, auraC = [auraU.uC0.value, auraU.uC1.value, auraU.uC2.value, auraU.uC3.value];
auraC.forEach((c, k) => auraTarget[k].copy(c));
let auraFlow = 0, ripT0 = -9, ripA = 0, kickPrev = 0;

// 4 vivid, distinct colours from a track's artwork (falls back to hues of its own for grey art)
function paletteFrom(img, seed) {
  const N = 40, c = document.createElement("canvas"); c.width = c.height = N;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data, px = [], col = new THREE.Color();
  for (let i = 0; i < d.length; i += 4) {
    const hsl = {}; col.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace).getHSL(hsl, THREE.SRGBColorSpace);
    if (hsl.s > 0.2 && hsl.l > 0.12 && hsl.l < 0.9) px.push(hsl);
  }
  const score = (h) => h.s * (1 - Math.abs(h.l - 0.5) * 1.4);
  px.sort((a, b) => score(b) - score(a));
  const hueGap = (a, b) => { const x = Math.abs(a - b); return Math.min(x, 1 - x); };
  const picks = [];
  for (const h of px) { if (picks.every((q) => hueGap(q.h, h.h) > 0.08)) picks.push(h); if (picks.length === 4) break; }
  for (let k = picks.length; k < 4; k++) picks.push({ h: ((picks[0] ? picks[0].h : seed * 0.618) + k * 0.23) % 1, s: 0.8, l: 0.5 });
  return picks.map((h) => new THREE.Color().setHSL(h.h, Math.max(0.7, h.s), 0.52, THREE.SRGBColorSpace));
}
function auraFor(r) {
  const img = r.art.image;
  if (!img || !img.complete || !img.naturalWidth) return setTimeout(() => deckRec === r && auraFor(r), 200);
  paletteFrom(img, r.i).forEach((c, k) => auraTarget[k].copy(c));
}

// ── materials ───────────────────────────────────────────────
const M = {
  chrome: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.07 }),
  polished: new THREE.MeshPhysicalMaterial({ color: 0xc4c8cf, metalness: 1, roughness: 0.16 }),
  brushed: new THREE.MeshPhysicalMaterial({ color: 0x9da3ac, metalness: 1, roughness: 0.34 }),
  gunmetal: new THREE.MeshPhysicalMaterial({ color: 0x1c1d22, metalness: 0.9, roughness: 0.42, clearcoat: 0.4 }),
  gloss: new THREE.MeshPhysicalMaterial({ color: 0x060608, metalness: 0.3, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }),
  felt: new THREE.MeshStandardMaterial({ color: 0x0e0e11, roughness: 1 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.6 }),
};

const mesh = (geo, mat, cast = true, recv = true) => {
  const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; return m;
};
const place = (m, x, y, z, rx = 0) => { m.position.set(x, y, z); m.rotation.x = rx; return m; };
const cyl = (rt, rb, h, seg = 64) => new THREE.CylinderGeometry(rt, rb, h, seg);

// ── turntable ───────────────────────────────────────────────
const deck = new THREE.Group();
scene.add(deck);

const PLINTH = { w: 4.6, d: 3.4, h: 0.42 };
deck.add(place(mesh(new RoundedBoxGeometry(PLINTH.w, PLINTH.h, PLINTH.d, 6, 0.12), M.gloss), 0, PLINTH.h / 2, 0));
// polished chrome band around the top edge + brushed top plate
deck.add(place(mesh(new RoundedBoxGeometry(PLINTH.w + 0.04, 0.05, PLINTH.d + 0.04, 4, 0.025), M.polished), 0, PLINTH.h - 0.03, 0));
deck.add(place(mesh(new RoundedBoxGeometry(PLINTH.w - 0.2, 0.03, PLINTH.d - 0.2, 4, 0.012), M.gunmetal), 0, PLINTH.h + 0.01, 0));
const TOP = PLINTH.h + 0.025;
// feet
for (const [x, z] of [[-1.95, -1.35], [1.95, -1.35], [-1.95, 1.35], [1.95, 1.35]]) {
  const f = mesh(cyl(0.2, 0.24, 0.12), M.chrome); f.position.set(x, -0.06, z); deck.add(f);
}

// platter
const P = new THREE.Vector3(-0.55, TOP, 0.05);
const platter = new THREE.Group(); platter.position.copy(P); deck.add(platter);
platter.add(place(mesh(cyl(1.38, 1.36, 0.16, 96), M.polished), 0, 0.08, 0));
const platterSpin = new THREE.Group(); platter.add(platterSpin);
platterSpin.add(place(mesh(cyl(1.3, 1.3, 0.015, 96), M.felt), 0, 0.168, 0));
// strobe dots on the platter rim so you can see it turn
{
  const dot = new THREE.BoxGeometry(0.05, 0.05, 0.02);
  const n = 72, inst = new THREE.InstancedMesh(dot, M.chrome, n), o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    o.position.set(Math.cos(a) * 1.375, 0.08, Math.sin(a) * 1.375);
    o.lookAt(0, 0.08, 0); o.updateMatrix(); inst.setMatrixAt(i, o.matrix);
  }
  platterSpin.add(inst);
}
platterSpin.add(place(mesh(cyl(0.035, 0.035, 0.14, 24), M.chrome), 0, 0.22, 0));
const PLATTER_TOP = P.y + 0.176;
// glowing silver LED ring under the platter (breathes with playback, feeds the bloom)
const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
const led = new THREE.Mesh(new THREE.TorusGeometry(1.43, 0.018, 12, 160), ledMat);
led.rotation.x = Math.PI / 2; led.position.set(P.x, P.y + 0.012, P.z); deck.add(led);

// controls: start/stop, speed buttons, pitch slider, target light
const startBtn = mesh(new RoundedBoxGeometry(0.42, 0.06, 0.42, 3, 0.04), M.chrome);
startBtn.position.set(-1.9, TOP + 0.03, 1.3); deck.add(startBtn);
const startRing = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.01, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
startRing.rotation.x = Math.PI / 2; startRing.position.set(-1.9, TOP + 0.005, 1.3); deck.add(startRing);
for (const [x, lbl] of [[-1.35, 33], [-1.05, 45]]) {
  const b = mesh(new RoundedBoxGeometry(0.22, 0.04, 0.14, 2, 0.02), M.brushed); b.position.set(x, TOP + 0.02, 1.42); b.userData.speed = lbl; deck.add(b);
}
deck.add(place(mesh(new THREE.BoxGeometry(0.06, 0.02, 1.15), M.dark), 2.0, TOP + 0.005, 0.6));
deck.add(place(mesh(new RoundedBoxGeometry(0.22, 0.08, 0.12, 2, 0.03), M.chrome), 2.0, TOP + 0.04, 0.55));
{
  const lamp = new THREE.Group(); lamp.position.set(-2.0, TOP, -1.35); deck.add(lamp);
  lamp.add(place(mesh(cyl(0.07, 0.08, 0.32, 24), M.chrome), 0, 0.16, 0));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.4), toneMapped: false }));
  bulb.position.y = 0.34; lamp.add(bulb);
}

// tonearm (yaw group → pitch group → parts). Rests pointing +z.
const PIVOT = new THREE.Vector3(1.65, TOP, -1.0);
const ARM_L = 2.35, HS_ANGLE = -0.35;
deck.add(place(mesh(cyl(0.32, 0.34, 0.07), M.brushed), PIVOT.x, TOP + 0.035, PIVOT.z));
deck.add(place(mesh(new THREE.TorusGeometry(0.32, 0.015, 8, 64), M.polished), PIVOT.x, TOP + 0.07, PIVOT.z, Math.PI / 2));
deck.add(place(mesh(cyl(0.09, 0.1, 0.32, 32), M.chrome), PIVOT.x, TOP + 0.16, PIVOT.z));
const armY = PLATTER_TOP + 0.024 + 0.08;
const armYaw = new THREE.Group(); armYaw.position.set(PIVOT.x, armY, PIVOT.z); deck.add(armYaw);
const armPitch = new THREE.Group(); armYaw.add(armPitch);
armPitch.add(mesh(new THREE.SphereGeometry(0.13, 32, 16), M.chrome));
{
  const tube = mesh(cyl(0.032, 0.032, ARM_L - 0.3 + 0.55, 24), M.polished);
  tube.rotation.x = Math.PI / 2; tube.position.z = (ARM_L - 0.3 - 0.55) / 2; armPitch.add(tube);
  const cw = mesh(cyl(0.15, 0.15, 0.3, 40), M.brushed); cw.rotation.x = Math.PI / 2; cw.position.z = -0.7; armPitch.add(cw);
  const cap = mesh(cyl(0.155, 0.155, 0.03, 40), M.chrome); cap.rotation.x = Math.PI / 2; cap.position.z = -0.86; armPitch.add(cap);
  const hs = new THREE.Group(); hs.position.z = ARM_L - 0.3; hs.rotation.y = HS_ANGLE; armPitch.add(hs);
  hs.add(place(mesh(new RoundedBoxGeometry(0.2, 0.03, 0.42, 2, 0.012), M.chrome), 0, 0, 0.18));
  hs.add(place(mesh(new THREE.BoxGeometry(0.12, 0.08, 0.17), M.gloss), 0, -0.05, 0.25));
  const finger = mesh(cyl(0.012, 0.012, 0.18, 8), M.chrome); finger.rotation.z = Math.PI / 2; finger.position.set(0.17, 0, 0.32); hs.add(finger);
}
// arm rest post
deck.add(place(mesh(cyl(0.045, 0.05, armY - TOP - 0.03, 16), M.chrome), PIVOT.x + 0.02, TOP + (armY - TOP - 0.03) / 2, 0.55));
// stylus position in arm-local space, used to aim the arm at a groove radius
const STYLUS = new THREE.Vector3(Math.sin(HS_ANGLE) * 0.25, 0, ARM_L - 0.3 + Math.cos(HS_ANGLE) * 0.25);
const stylusDist = (yaw) => {
  const x = PIVOT.x + STYLUS.x * Math.cos(yaw) + STYLUS.z * Math.sin(yaw);
  const z = PIVOT.z - STYLUS.x * Math.sin(yaw) + STYLUS.z * Math.cos(yaw);
  return Math.hypot(x - P.x, z - P.z);
};
let yawClosest = 0;
for (let y = 0, best = 1e9; y > -1.6; y -= 0.005) { const d = stylusDist(y); if (d < best) { best = d; yawClosest = y; } }
const yawForRadius = (r) => { // bisection: yaw in [yawClosest, 0] where distance falls as yaw goes negative
  let lo = yawClosest, hi = 0;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; stylusDist(m) > r ? (hi = m) : (lo = m); }
  return (lo + hi) / 2;
};
const ARM_REST = 0.04;

// ── records ─────────────────────────────────────────────────
const R = 1.2, THICK = 0.024;
const rnd = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }; // stable per-record jitter
const grooveTex = grooveTexture();
// picture discs: each record's artwork covers its whole face (the cylinder cap UVs map the
// texture's inscribed circle), with fine grooves on top so it still reads as vinyl
const grooveLines = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: grooveOverlay(), transparent: true, depthWrite: false });
const edgeMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.25, clearcoat: 1 });
const discGeo = new THREE.CylinderGeometry(R, R, THICK, 128, 1);
const faceGeo = new THREE.CircleGeometry(R, 128);
const holeGeo = new THREE.CircleGeometry(0.03, 24);
const loader = new THREE.TextureLoader();

const records = TRACKS.map((t, i) => {
  const outer = new THREE.Group();
  const tilt = new THREE.Group(); tilt.rotation.x = Math.PI / 2; outer.add(tilt);
  const spin = new THREE.Group(); tilt.add(spin);
  const art = loader.load(t.art); art.colorSpace = THREE.SRGBColorSpace; art.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const faceMat = new THREE.MeshPhysicalMaterial({
    map: art, color: 0xdcdcdc, bumpMap: grooveTex, bumpScale: 0.08, roughness: 0.45, metalness: 0,
    specularIntensity: 0.4, sheen: 0.35, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x9a9ca4), envMapIntensity: 0.1,
  });
  const disc = mesh(discGeo, [edgeMat, faceMat, faceMat], false); spin.add(disc); // no shadow: it would show as a dark blot over the liquid light
  const top = mesh(faceGeo, grooveLines, false); top.rotation.x = -Math.PI / 2; top.position.y = THICK / 2 + 0.0008; spin.add(top);
  const bot = mesh(faceGeo, grooveLines, false); bot.rotation.x = Math.PI / 2; bot.position.y = -THICK / 2 - 0.0008; spin.add(bot);
  const hole = new THREE.Mesh(holeGeo, M.dark); hole.rotation.x = -Math.PI / 2; hole.position.y = THICK / 2 + 0.0015; spin.add(hole);
  outer.traverse((o) => (o.userData.index = i));
  const size = 0.44 + rnd(i, 4) * 0.13;
  outer.scale.setScalar(size);
  scene.add(outer);
  return {
    i, outer, spin, art, state: "float", anim: null, size,
    slot: new THREE.Vector3(), slotQuat: new THREE.Quaternion(), off: new THREE.Vector3(),
    lean: new THREE.Euler((rnd(i, 6) - 0.5) * 0.5, (rnd(i, 7) - 0.5) * 0.7, (rnd(i, 8) - 0.5) * 0.6), // each hangs at its own angle
    drift: 0.18 + rnd(i, 5) * 0.5, // how far it follows the cursor (its own depth layer)
    phase: rnd(i, 9) * Math.PI * 2, hoverS: 0,
  };
});
const pickables = records.map((r) => r.outer);

// ── layout: records float free of the deck, then the camera is framed ──
// wide screens: a loose halo arching around and above the turntable, alternating depth
// narrow screens: a staggered cloud above it
const dummy = new THREE.Object3D();
const faceTarget = (out) => out.set(camBase.x, camBase.y - 4.5, camBase.z); // just below the camera: no key-light glare
function layout() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h); bloom.resolution.set(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const n = records.length, a = camera.aspect;
  if (a >= 1.1) {
    const k = Math.max(1, n / 10), Rx = 5.6 * k, Ry = 3.5 * k, cy = 0.85;
    // even spacing along the arch (by length, with height foreshortened as the camera sees it)
    const A0 = THREE.MathUtils.degToRad(198), A1 = THREE.MathUtils.degToRad(-18), S = 400, cum = [0];
    for (let j = 1; j <= S; j++) {
      const a0 = A0 + (A1 - A0) * (j - 1) / S, a1 = A0 + (A1 - A0) * j / S;
      cum.push(cum[j - 1] + Math.hypot(Rx * (Math.cos(a1) - Math.cos(a0)), 0.8 * Ry * (Math.sin(a1) - Math.sin(a0))));
    }
    records.forEach((r, i) => {
      const target = (n > 1 ? i / (n - 1) : 0.5) * cum[S];
      let j = 0; while (j < S && cum[j + 1] < target) j++;
      const ang = A0 + (A1 - A0) * (j / S) + (rnd(i, 1) - 0.5) * 0.06;
      const rad = 0.9 + rnd(i, 2) * 0.16;
      r.slot.set(Math.cos(ang) * Rx * rad, cy + Math.sin(ang) * Ry * rad, (i % 2 ? -1.9 : -1.0) + (rnd(i, 3) - 0.5) * 0.5);
    });
    lookTarget.set(0, 1.6, -0.6);
  } else {
    const cols = a >= 0.75 ? 4 : 3, step = 1.5;
    let i = 0, row = 0;
    while (i < n) {
      const inRow = Math.min(row % 2 ? cols - 1 : cols, n - i);
      for (let c = 0; c < inRow; c++, i++) {
        records[i].slot.set((c - (inRow - 1) / 2) * step + (rnd(i, 1) - 0.5) * 0.35, -row * step * 0.9 + (rnd(i, 2) - 0.5) * 0.3, -1.4 + (rnd(i, 3) - 0.5) * 1.4);
      }
      row++;
    }
    const lift = 2.2 + (row - 1) * step * 0.9;
    for (const r of records) r.slot.y += lift;
    lookTarget.set(0, lift * 0.45, -0.5);
  }
  // frame: pull back until everything (plus room to drift) fits above the player bar
  const dir = new THREE.Vector3(0, 0.36, 1).normalize();
  const pts = [];
  for (const r of records) for (const dx of [-1, 1]) for (const dy of [-1, 1]) pts.push(r.slot.clone().add(new THREE.Vector3(dx * R * r.size * 1.25, dy * R * r.size * 1.25, 0)));
  for (const x of [-2.4, 2.4]) for (const z of [-1.8, 1.8]) for (const y of [-0.1, 0.7]) pts.push(new THREE.Vector3(x, y, z));
  const fits = (d) => {
    camera.position.copy(lookTarget).addScaledVector(dir, d); camera.lookAt(lookTarget); camera.updateMatrixWorld();
    return pts.every((p) => { const v = p.clone().project(camera); return Math.abs(v.x) < 0.92 && v.y < 0.88 && v.y > -0.6; });
  };
  let lo = 4, hi = 60;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; fits(m) ? (hi = m) : (lo = m); }
  fits(hi);
  // centre the content vertically in the free band above the player bar (NDC -0.62 … 0.9)
  for (let k = 0; k < 3; k++) {
    let minY = 1e9, maxY = -1e9;
    for (const p of pts) { const v = p.clone().project(camera); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
    const off = ((minY + maxY) / 2 - 0.14) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(lookTarget);
    lookTarget.y += off; camera.position.y += off; camera.lookAt(lookTarget); camera.updateMatrixWorld();
  }
  camBase.copy(camera.position);
  // size the liquid-light plane to fill the view far behind everything, centred on the deck
  const D = camera.position.distanceTo(lookTarget) + 9, H = 2 * D * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.1;
  aura.position.set(0, 0, -D); aura.scale.set(H * camera.aspect, H, 1);
  auraU.uAspect.value = camera.aspect;
  const dc = new THREE.Vector3(0, 0.9, -0.5).project(camera);
  auraU.uCenter.value.set(dc.x * 0.5 + 0.5, dc.y * 0.5 + 0.5);
  const ft = faceTarget(new THREE.Vector3());
  for (const r of records) {
    dummy.position.copy(r.slot); dummy.lookAt(ft);
    r.slotQuat.copy(dummy.quaternion).multiply(new THREE.Quaternion().setFromEuler(r.lean));
    if (r.state === "float") { r.outer.position.copy(r.slot).add(r.off); r.outer.quaternion.copy(r.slotQuat); }
  }
}

// ── record flights ──────────────────────────────────────────
const FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const DECK_POS = new THREE.Vector3(P.x, PLATTER_TOP + THICK / 2 + 0.002, P.z);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
let deckRec = null;

function fly(r, toDeck, now) {
  const from = { pos: r.outer.position.clone(), quat: r.outer.quaternion.clone(), scale: r.outer.scale.x };
  const dur = reduceMotion ? 0.01 : toDeck ? 1.5 : 1.1;
  const endBob = toDeck ? 0 : bob(r, now + dur);
  const to = toDeck
    ? { pos: DECK_POS.clone(), quat: FLAT.clone(), scale: 1 }
    : { pos: r.slot.clone().add(r.off).add(new THREE.Vector3(0, endBob, 0)), quat: r.slotQuat.clone(), scale: r.size };
  const ctrl = from.pos.clone().lerp(to.pos, 0.5).add(new THREE.Vector3(0, toDeck ? 2.2 : 1.4, toDeck ? 1.2 : 0.6));
  r.anim = { t0: now, dur, from, to, ctrl, flips: toDeck ? 1 : 0 };
  r.state = toDeck ? "toDeck" : "toSlot";
}
const bob = (r, t) => (reduceMotion ? 0 : Math.sin(t * 0.9 + r.phase) * 0.09);

function onTrack(index, now) {
  const next = records[index];
  if (!next || next === deckRec) return;
  if (deckRec) fly(deckRec, false, now);
  deckRec = next;
  fly(next, true, now);
  auraFor(next);
}

// ── player state from main.js ───────────────────────────────
let playing = false, progress = 0, spinVel = 0, clock = new THREE.Clock(), elapsed = 0;
addEventListener("player:track", (e) => onTrack(e.detail.index, elapsed));
addEventListener("player:state", (e) => (playing = e.detail.playing));
let posAt = 0, durMs = 0, wave = null;
addEventListener("player:progress", (e) => { progress = e.detail.f; posAt = elapsed; if (e.detail.dur) durMs = e.detail.dur; });
addEventListener("player:track", () => (wave = null));
addEventListener("player:waveform", (e) => {
  const { samples, dur } = e.detail;
  if (dur) durMs = dur;
  // mix the track-wide level with the level against the surrounding ~3 s, so the beats inside a
  // loud passage still stand out instead of every bar maxing out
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
  stage.dataset.beat = `${wave.bpm.toFixed(2)} bpm, confidence ${wave.cw.toFixed(2)}`; // handy when tuning
});

// ── estimated bands from the loudness waveform ──────────────
// Only ~10 loudness values a second are available (no raw audio), so the "bands" are inferred:
//   kick  – the song's beat grid (tempo + phase found by comb-filtering the loudness rises),
//           pulsing on each beat as strongly as the rise measured there
//   mid   – the loudness itself (`loud`)
//   high  – fast pulses on the beat subdivisions, scaled by how busy the passage is
// `cw` (0–1) is how clearly the song has a beat; low-confidence songs fall back to raw rises.
function beatMap(samples, dur) {
  const n = samples.length, sr = n / dur;
  const rise = new Float32Array(n);
  for (let i = 1; i < n; i++) rise[i] = Math.max(0, samples[i] - samples[i - 1]);
  const at = (t) => { const x = t * sr; if (x < 0 || x >= n - 1) return 0; const i = Math.floor(x), f = x - i; return rise[i] * (1 - f) + rise[i + 1] * f; };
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
const atS = (arr, t) => { const x = t * wave.sr; if (x < 0 || x >= arr.length - 1) return 0; const i = Math.floor(x), f = x - i; return arr[i] * (1 - f) + arr[i + 1] * f; };

// loudness 0–1 at time t (seconds), stretched to the track's own dynamic range
const loud = (t) => {
  if (!wave || !durMs || t < 0) return 0;
  const n = wave.s.length, x = Math.min(n - 1.001, (t * 1000 / durMs) * n);
  const i = Math.floor(x), f = x - i;
  return wave.s[i] * (1 - f) + wave.s[i + 1] * f;
};

// ── pointer: hover tooltips, click to choose ────────────────
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(-9, -9), pointer = { x: 0, y: 0 };
let hovered = null, hoverDeck = false;
function setPointer(e) {
  const b = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
  pointer.x = ndc.x; pointer.y = ndc.y;
  tip.style.transform = `translate(${e.clientX - b.left + 16}px, ${e.clientY - b.top + 14}px)`;
}
stage.addEventListener("pointermove", setPointer);
stage.addEventListener("pointerleave", () => { ndc.set(-9, -9); pointer.x = pointer.y = 0; hovered = null; tip.hidden = true; });
canvas.addEventListener("click", (e) => {
  setPointer(e); pick(); // resolve the target at click time, not at the last frame
  if (hovered) window.Player && window.Player.load(hovered.i);
  else if (hoverDeck) window.Player && window.Player.toggle();
});
const deckPickables = [startBtn, platter];
function pick() {
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pickables, true)[0];
  const r = hit ? records[hit.object.userData.index] : null;
  hovered = r && r.state === "float" ? r : null;
  hoverDeck = !hovered && (r === deckRec && r ? true : ray.intersectObjects(deckPickables, true).length > 0) && !!deckRec;
  canvas.style.cursor = hovered || hoverDeck ? "pointer" : "default";
  if (hovered) { tip.textContent = TRACKS[hovered.i].title; tip.hidden = false; }
  else if (hoverDeck) { tip.textContent = playing ? "pause" : "play"; tip.hidden = false; }
  else tip.hidden = true;
}

// ── frame loop ──────────────────────────────────────────────
const tmpQ = new THREE.Quaternion(), wobble = new THREE.Euler(), tmpV = new THREE.Vector3(), look = new THREE.Vector3();
// the cursor in the world: `cur` on the records' plane (magnet), `curFront` out in front (what they turn to face)
const recPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1.5), cur = new THREE.Vector3(), curFront = new THREE.Vector3(), pS = { x: 0, y: 0 };
let curOn = 0;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;
  const t = elapsed;
  pick();
  const onStage = ndc.x > -5 && !reduceMotion;
  if (onStage && ray.ray.intersectPlane(recPlane, tmpV)) {
    cur.lerp(tmpV, curOn < 0.05 ? 1 : Math.min(1, dt * 8));
    curFront.lerp(look.copy(ray.ray.origin).addScaledVector(ray.ray.direction, camera.position.distanceTo(lookTarget) * 0.45), Math.min(1, dt * 5));
  }
  curOn += ((onStage ? 1 : 0) - curOn) * Math.min(1, dt * 3);
  pS.x += (pointer.x - pS.x) * Math.min(1, dt * 3); pS.y += (pointer.y - pS.y) * Math.min(1, dt * 3);

  for (const r of records) {
    if (r.anim) {
      const a = r.anim, k = Math.min(1, (t - a.t0) / a.dur), e = ease(k);
      // quadratic bezier arc
      const p0 = a.from.pos, p1 = a.ctrl, p2 = a.to.pos, u = 1 - e;
      r.outer.position.set(
        u * u * p0.x + 2 * u * e * p1.x + e * e * p2.x,
        u * u * p0.y + 2 * u * e * p1.y + e * e * p2.y,
        u * u * p0.z + 2 * u * e * p1.z + e * e * p2.z);
      r.outer.quaternion.slerpQuaternions(a.from.quat, a.to.quat, e);
      r.outer.scale.setScalar(THREE.MathUtils.lerp(a.from.scale, a.to.scale, e));
      if (a.flips) r.spin.rotation.y += dt * 6 * Math.sin(Math.PI * k); // flourish while flying
      if (k >= 1) { r.anim = null; r.state = r.state === "toDeck" ? "deck" : "float"; }
    } else if (r.state === "float") {
      const hv = r === hovered ? 1 : 0;
      r.hoverS += (hv - r.hoverS) * Math.min(1, dt * 10);
      // its own parallax layer, so the records drift apart from the deck…
      const m = reduceMotion ? 0 : 1;
      tmpV.set(pS.x * r.drift * m, pS.y * r.drift * 0.6 * m, 0);
      // …and a soft magnet: records near the cursor lean in and come forward
      const dx = cur.x - r.slot.x, dy = cur.y - r.slot.y, d = Math.hypot(dx, dy) || 1;
      const pull = curOn * Math.max(0, 1 - d / 2.8) ** 2;
      tmpV.x += (dx / d) * pull * 0.4; tmpV.y += (dy / d) * pull * 0.4; tmpV.z += pull * 0.7;
      r.off.lerp(tmpV, Math.min(1, dt * 3.5));
      r.outer.position.copy(r.slot).add(r.off);
      r.outer.position.y += bob(r, t) + r.hoverS * 0.1; r.outer.position.z += r.hoverS * 0.35;
      // face just below the camera, turning toward the cursor while it's on stage
      faceTarget(look).lerp(curFront, curOn * 0.55);
      dummy.position.copy(r.outer.position); dummy.lookAt(look);
      wobble.set(r.lean.x * (1 - r.hoverS) + Math.sin(t * 0.7 + r.phase) * 0.07, r.lean.y * (1 - r.hoverS) + Math.cos(t * 0.6 + r.phase) * 0.1, r.lean.z * (1 - r.hoverS));
      r.outer.quaternion.slerp(dummy.quaternion.multiply(tmpQ.setFromEuler(wobble)), Math.min(1, dt * 4));
      r.outer.scale.setScalar(r.size * (1 + r.hoverS * 0.18));
      if (!reduceMotion) r.spin.rotation.y += dt * (0.25 + r.hoverS * 2.5);
    }
  }

  // platter + record on the deck
  const landed = deckRec && deckRec.state === "deck";
  const target = playing && landed ? (33.333 / 60) * Math.PI * 2 : 0;
  spinVel += (target - spinVel) * Math.min(1, dt * (playing ? 1.6 : 2.4));
  platterSpin.rotation.y -= spinVel * dt;
  if (landed) deckRec.spin.rotation.y -= spinVel * dt;

  // tonearm: swing to the groove for the current progress, lift while moving
  const yawTarget = playing && landed ? yawForRadius(THREE.MathUtils.lerp(1.12, 0.62, progress)) : ARM_REST;
  const dy = yawTarget - armYaw.rotation.y;
  armYaw.rotation.y += dy * Math.min(1, dt * 2.2);
  const lift = Math.abs(dy) > 0.01 ? -0.05 : 0;
  armPitch.rotation.x += (lift - armPitch.rotation.x) * Math.min(1, dt * 6);

  // lights: the silver LED ring breathes, brighter while playing
  const pulse = 0.5 + 0.5 * Math.sin(t * (playing ? 2.2 : 1.1));
  // visualiser: read the waveform at the live position (extrapolated between progress events)
  const live = playing && landed && wave;
  const now = live ? progress * durMs / 1000 + Math.min(0.6, elapsed - posAt) : 0;
  let kick = 0, mid = 0, high = 0, sub = 0;
  if (live) {
    mid = loud(now);
    const P = 60 / wave.bpm, k = Math.floor((now - wave.ph) / P), since = now - (wave.ph + k * P);
    const grid = k >= 0 ? (wave.beats[k] || 0) * Math.exp(-since / 0.13) : 0;
    kick = Math.min(1, wave.cw * grid + (1 - 0.5 * wave.cw) * 0.9 * atS(wave.on, now));
    const div = wave.bpm > 120 ? 2 : 4, Ps = P / div; // 8ths at fast tempos, 16ths at slow ones
    sub = Math.floor((now - wave.ph) / Ps);
    const sinceS = now - (wave.ph + sub * Ps);
    high = Math.min(1, atS(wave.busy, now) * (wave.cw * 0.8 * Math.exp(-sinceS / 0.05) + 0.3) * (0.6 + 0.4 * mid));
  }
  const energy = mid, hit = kick;
  // liquid light: flow speeds up with the music, kicks send a ripple out through the colour
  if (kick > 0.5 && kickPrev <= 0.5) { ripT0 = t; ripA = kick; }
  kickPrev = kick;
  auraFlow += dt * (live ? 0.25 + 1.2 * mid : 0.12);
  const on = live ? 1 : deckRec ? 0.12 : 0.05;
  auraU.uOn.value += (on - auraU.uOn.value) * Math.min(1, dt * (on > auraU.uOn.value ? 1.5 : 0.8));
  auraU.uTime.value = auraFlow;
  auraU.uKick.value += (kick - auraU.uKick.value) * Math.min(1, dt * 20);
  auraU.uMid.value += (mid - auraU.uMid.value) * Math.min(1, dt * 6);
  auraU.uHigh.value = high;
  auraU.uRip.value = (t - ripT0) * 0.9; auraU.uRipAmp.value = ripA * Math.exp(-(t - ripT0) * 2.2);
  for (let k = 0; k < 4; k++) auraC[k].lerp(auraTarget[k], Math.min(1, dt * 1.2));
  pool.material.color.copy(auraC[0]).lerp(auraC[2], 0.5);
  pool.material.opacity = 0.06 + (energy * 0.1 + hit * 0.25) * auraU.uOn.value;
  bloom.strength = 0.5 + hit * 0.12;

  ledMat.color.setRGB(0.9, 0.94, 1).multiplyScalar((playing ? 2.2 : 1.0) + pulse * (playing ? 1.2 : 0.4) + energy * 1.2 + hit * 2.5);
  startRing.material.color.setRGB(0.9, 0.94, 1).multiplyScalar(playing ? 2.4 : 1.0);

  // gentle camera parallax
  camera.position.set(camBase.x + pS.x * 0.3, camBase.y + pS.y * 0.15, camBase.z);
  camera.lookAt(lookTarget);

  composer.render();
}

// ── run only while the stage is on screen ───────────────────
layout();
new ResizeObserver(layout).observe(stage);
let running = false;
new IntersectionObserver(([e]) => {
  if (e.isIntersecting && !running) { running = true; clock.getDelta(); renderer.setAnimationLoop(frame); }
  else if (!e.isIntersecting && running) { running = false; renderer.setAnimationLoop(null); }
}, { threshold: 0.01 }).observe(stage);
stage.classList.add("ready");
if (window.Player && window.Player.current >= 0) onTrack(window.Player.current, 0);

// ── procedural textures ─────────────────────────────────────
function grooveTexture() {
  const S = 1024, c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d"), m = S / 2;
  g.fillStyle = "#0b0b0c"; g.fillRect(0, 0, S, S);
  const gaps = [0.55, 0.66, 0.78, 0.88];
  for (let r = 0.36 * m; r < 0.985 * m; r += 1.3) {
    const f = r / m, isGap = gaps.some((q) => Math.abs(f - q) < 0.008);
    const v = isGap ? 4 : 14 + Math.random() * 18;
    g.strokeStyle = `rgb(${v},${v},${v + 3})`; g.lineWidth = 1;
    g.beginPath(); g.arc(m, m, r, 0, Math.PI * 2); g.stroke();
  }
  g.strokeStyle = "#3a3a40"; g.lineWidth = 3; g.beginPath(); g.arc(m, m, 0.99 * m, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
// alpha map of fine concentric grooves: track gaps, a run-out ring near the centre and a dark rim
function grooveOverlay() {
  const S = 1024, c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d"), m = S / 2;
  g.fillStyle = "#000"; g.fillRect(0, 0, S, S);
  const gaps = [0.55, 0.66, 0.78, 0.88];
  for (let r = 0.36 * m; r < 0.975 * m; r += 1.6) {
    const f = r / m, isGap = gaps.some((q) => Math.abs(f - q) < 0.006);
    const v = isGap ? 150 : 20 + Math.random() * 45;
    g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1;
    g.beginPath(); g.arc(m, m, r, 0, Math.PI * 2); g.stroke();
  }
  g.strokeStyle = "rgb(120,120,120)"; g.lineWidth = 2; g.beginPath(); g.arc(m, m, 0.34 * m, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgb(235,235,235)"; g.lineWidth = 10; g.beginPath(); g.arc(m, m, 0.993 * m, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  return t;
}
function radialTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d"), grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.4, "rgba(255,255,255,.35)"); grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}
