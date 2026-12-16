(() => {
  const $ = (s) => document.querySelector(s);
  const T = window.TRACKS || [];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  $("#yr").textContent = new Date().getFullYear();

  // give every chrome heading the moving glint, staggered so they don't flash in unison
  document.querySelectorAll("h1 .chrome-text, h2.chrome-text").forEach((el, i) => {
    el.dataset.text = el.textContent;
    el.classList.add("sweep");
    el.style.setProperty("--glint-delay", `${(i * 0.7) % 5.5}s`);
    el.style.setProperty("--breathe-delay", `${i * -0.6}s`);
  });

  // ambient light follows cursor
  addEventListener("pointermove", (e) => {
    document.documentElement.style.setProperty("--mx", e.clientX + "px");
    document.documentElement.style.setProperty("--my", e.clientY + "px");
  });

  // ── player (hidden SoundCloud widget driven by our own UI) ──
  // The 3D scene (js/vinyl3d.js) listens for these window events:
  //   player:track {index}   player:state {playing}   player:progress {f, dur}
  //   player:waveform {index, samples (Float32Array 0–1, ~1800 loudness values across the track), dur}
  // and calls window.Player.load(i) / window.Player.toggle() on clicks.
  const emit = (name, detail) => dispatchEvent(new CustomEvent(name, { detail }));
  const iframe = $("#scWidget");
  if (T.length) iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent("https://api.soundcloud.com/tracks/" + T[0].id)}&auto_play=false`;
  const W = window.SC ? SC.Widget(iframe) : null;
  let cur = -1, playing = false, dur = 0, ready = false, pendingPlay = false;

  const ui = {
    title: $("#npTitle"), meta: $("#npMeta"),
    bar: $("#bar"), knob: $("#knob"), cur: $("#tCur"), dur: $("#tDur"), play: $("#playBtn"),
  };

  function setPlaying(p) {
    playing = p;
    ui.play.classList.toggle("playing", p);
    ui.play.setAttribute("aria-label", p ? "Pause" : "Play");
    emit("player:state", { playing: p });
  }

  function showTrack(i) {
    const t = T[i];
    ui.title.textContent = t.title;
    ui.meta.textContent = t.year;
    ui.dur.textContent = t.duration; ui.cur.textContent = "0:00";
    setProgress(0);
    document.querySelectorAll("#trackList button").forEach((b, j) => b.setAttribute("aria-current", j === i));
  }

  function load(i, autoplay = true) {
    if (!T.length) return;
    cur = (i + T.length) % T.length;
    showTrack(cur);
    emit("player:track", { index: cur });
    if (!W) return;
    setPlaying(false);
    ready = false; pendingPlay = autoplay;
    W.load(`https://api.soundcloud.com/tracks/${T[cur].id}`, {
      auto_play: autoplay, show_artwork: false, visual: false,
      callback: () => { ready = true; W.setVolume(+$("#vol").value); W.getDuration((d) => { dur = d; ui.dur.textContent = fmt(d); }); if (pendingPlay) W.play(); loadWave(cur); },
    });
  }

  // the track's loudness waveform from SoundCloud (the audio itself plays in SoundCloud's
  // iframe, so it can't be analysed directly); the visualiser reads it at the play position
  const waves = {};
  function loadWave(i) {
    const send = (w) => i === cur && emit("player:waveform", { index: i, ...w });
    if (waves[i]) return send(waves[i]);
    W.getCurrentSound(async (snd) => {
      try {
        if (!snd || !snd.waveform_url) return;
        const j = await fetch(snd.waveform_url.replace(/\.png$/, ".json")).then((r) => r.json());
        const h = j.height || Math.max(...j.samples) || 1;
        waves[i] = { samples: Float32Array.from(j.samples, (v) => v / h), dur: snd.duration };
        send(waves[i]);
      } catch { /* no waveform: the visualiser just idles */ }
    });
  }

  function toggle() {
    if (cur < 0) return load(0);
    if (!W || !ready) return;
    playing ? W.pause() : W.play();
  }

  function setProgress(f) {
    f = Math.max(0, Math.min(1, f));
    const pct = f * 100 + "%";
    ui.bar.style.width = pct; ui.knob.style.left = pct;
    emit("player:progress", { f, dur });
  }

  if (W) {
    W.bind(SC.Widget.Events.PLAY, () => setPlaying(true));
    W.bind(SC.Widget.Events.PAUSE, () => setPlaying(false));
    W.bind(SC.Widget.Events.FINISH, () => { setPlaying(false); load(cur + 1); });
    W.bind(SC.Widget.Events.PLAY_PROGRESS, (e) => {
      if (dur) setProgress(e.currentPosition / dur);
      ui.cur.textContent = fmt(e.currentPosition);
    });
  }

  window.Player = { load, toggle, get current() { return cur; }, get playing() { return playing; } };

  // accessible track list (visually hidden; shown as a plain list if WebGL is unavailable)
  $("#trackList").innerHTML = T.map((t, i) =>
    `<li><button type="button" data-i="${i}">${esc(t.title)} <span class="mono dim">${t.year}</span></button></li>`).join("");
  $("#trackList").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    +b.dataset.i === cur ? toggle() : load(+b.dataset.i);
  });

  ui.play.onclick = toggle;
  $("#nextBtn").onclick = () => load(cur + 1);
  $("#prevBtn").onclick = () => load(cur - 1);
  $("#vol").oninput = (e) => W && W.setVolume(+e.target.value);
  $("#progress").onclick = (e) => {
    if (!W || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    const f = (e.clientX - r.left) / r.width;
    W.seekTo(f * dur); setProgress(f);
  };
  addEventListener("keydown", (e) => {
    if (e.code === "Space" && !/INPUT|TEXTAREA|BUTTON/.test(document.activeElement.tagName) && !document.activeElement.closest(".frame")) { e.preventDefault(); toggle(); }
  });

  // ── gallery: square "contact sheet" ──
  const G = window.GALLERY || [];
  const pad = (n) => String(n).padStart(2, "0");
  const dot = (d) => (d || "").slice(0, 7).replace("-", ".");
  $("#wall").innerHTML = G.length
    ? G.map((g, i) => `
      <figure class="frame${g.feature ? " feature" : ""}" data-i="${i}" style="--i:${i};--d:${(i % 4) * 90}ms;--pos:${esc(g.pos || "50% 50%")};--zoom:${g.zoom || 1}" tabindex="0" role="button" aria-label="Open photo ${i + 1}">
        <div class="wipe">
          <img src="${esc(g.img)}" alt="Brandon Izaha — photo ${i + 1}" loading="lazy" decoding="async">
          <span class="marks" aria-hidden="true"></span>
          <figcaption class="mono"><span>${pad(i + 1)}</span><span>${dot(g.date)}</span></figcaption>
        </div>
      </figure>`).join("")
    : Array.from({ length: 8 }, (_, i) => `<a class="frame placeholder" style="--i:${i}" href="https://www.instagram.com/brandonizaha/" target="_blank" rel="noopener"><span class="ph chrome-text">${pad(i + 1)}</span></a>`).join("");

  // reveal tiles one by one with a wipe as the grid scrolls in
  // (the wipe is on the inner .wipe: Chrome ignores fully clip-path-hidden targets)
  const wallIO = new IntersectionObserver((es) => es.forEach((x) => x.isIntersecting && (x.target.classList.add("shown"), wallIO.unobserve(x.target))), { threshold: 0.15 });
  document.querySelectorAll("#wall .frame").forEach((f) => wallIO.observe(f));

  // idle colour pulse: every few seconds a random on-screen photo slowly blooms into colour
  // (desktop only: touch screens already show colour; skipped for reduced motion)
  if (matchMedia("(hover:hover)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const frames = [...document.querySelectorAll("#wall figure.frame")];
    const onScreen = (f) => { const b = f.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; };
    const pulse = () => {
      setTimeout(pulse, 1200 + Math.random() * 1600);
      if (document.hidden) return;
      const pool = frames.filter((f) => f.classList.contains("shown") && !f.classList.contains("pulse") && !f.matches(":hover") && onScreen(f));
      if (!pool.length || frames.filter((f) => f.classList.contains("pulse")).length >= 4) return;
      const f = pool[Math.floor(Math.random() * pool.length)];
      f.style.setProperty("--pulse", `${(6 + Math.random() * 4).toFixed(1)}s`);
      f.classList.add("pulse");
      const img = f.querySelector("img"), done = () => { f.classList.remove("pulse"); img.removeEventListener("animationend", done); img.removeEventListener("animationcancel", done); };
      img.addEventListener("animationend", done); img.addEventListener("animationcancel", done); // cancelled when hovered mid-pulse
    };
    setTimeout(pulse, 1000);
  }

  // lightbox: click / Enter to open, ← → to step, Esc or click to close
  const lb = $("#lightbox"), lbImg = lb.querySelector("img"), lbCap = lb.querySelector("p");
  let lbAt = -1;
  const show = (i) => {
    lbAt = (i + G.length) % G.length;
    const g = G[lbAt];
    lbImg.src = g.img;
    lbCap.innerHTML = `${pad(lbAt + 1)} / ${pad(G.length)} · ${dot(g.date)}${g.link ? ` · <a href="${esc(g.link)}" target="_blank" rel="noopener">view post ↗</a>` : ""}`;
    lb.hidden = false;
  };
  $("#wall").addEventListener("click", (e) => { const f = e.target.closest("figure.frame"); if (f) show(+f.dataset.i); });
  $("#wall").addEventListener("keydown", (e) => { const f = e.target.closest("figure.frame"); if (f && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); show(+f.dataset.i); } });
  lb.addEventListener("click", (e) => { if (!e.target.closest("a")) lb.hidden = true; });
  addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") lb.hidden = true;
    if (e.key === "ArrowRight") show(lbAt + 1);
    if (e.key === "ArrowLeft") show(lbAt - 1);
  });

  // ── reveal on scroll ──
  const io = new IntersectionObserver((es) => es.forEach((x) => x.isIntersecting && (x.target.classList.add("in"), io.unobserve(x.target))), { threshold: 0.12 });
  document.querySelectorAll(".reveal, .section-head").forEach((el) => { el.classList.add("reveal"); io.observe(el); });
})();
