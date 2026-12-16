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
  //   player:track {index}   player:state {playing}   player:progress {f}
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
      callback: () => { ready = true; W.setVolume(+$("#vol").value); W.getDuration((d) => { dur = d; ui.dur.textContent = fmt(d); }); if (pendingPlay) W.play(); },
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
    emit("player:progress", { f });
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
    if (e.code === "Space" && !/INPUT|TEXTAREA|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); toggle(); }
  });

  // ── designs + gallery ──
  const tile = (it, cls = "piece") =>
    `<figure class="${cls} reveal" data-img="${esc(it.img)}" data-cap="${esc(it.title || it.caption || "")}">
       <img src="${esc(it.img)}" alt="${esc(it.title || it.caption || "Brandon Izaha")}" loading="lazy">
       ${it.title ? `<figcaption class="cap"><h4>${esc(it.title)}</h4><p class="mono dim">${esc(it.tag || "")}</p></figcaption>` : ""}
     </figure>`;
  const ph = (label, n) => Array.from({ length: n }, (_, i) =>
    `<a class="piece placeholder reveal" href="https://www.instagram.com/brandonizaha/" target="_blank" rel="noopener">
       <span class="ph chrome-text">${String(i + 1).padStart(2, "0")}</span>
       </a>`).join("");

  const D = window.DESIGNS || [], G = window.GALLERY || [];
  $("#showcase").innerHTML = D.length ? D.map((d) => tile(d)).join("") : ph("Coming soon", 3);
  $("#wall").innerHTML = G.length ? G.map((g) => tile(g)).join("") : ph("View on Instagram ↗", 8);

  const lb = $("#lightbox");
  document.addEventListener("click", (e) => {
    const f = e.target.closest("figure.piece");
    if (f) { lb.querySelector("img").src = f.dataset.img; lb.querySelector("p").textContent = f.dataset.cap; lb.hidden = false; }
  });
  lb.onclick = () => (lb.hidden = true);
  addEventListener("keydown", (e) => e.key === "Escape" && (lb.hidden = true));

  // ── reveal on scroll ──
  const io = new IntersectionObserver((es) => es.forEach((x) => x.isIntersecting && (x.target.classList.add("in"), io.unobserve(x.target))), { threshold: 0.12 });
  document.querySelectorAll(".reveal, .section-head").forEach((el) => { el.classList.add("reveal"); io.observe(el); });
})();
