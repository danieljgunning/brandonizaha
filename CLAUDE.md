# Brandon Izaha — Portfolio Site

Static portfolio for Brandon Izaha (music alias **5ume**): music, clothing/apparel, design work.
No build step — plain HTML/CSS/JS. Hosted on GitHub Pages from `main` of github.com/danieljgunning/brandonizaha (live: https://danieljgunning.github.io/brandonizaha/). The CSS/JS links in `index.html` carry a `?v=` version: bump it (same value on all five) whenever CSS or JS changes, or visitors' browsers keep stale copies for up to 10 minutes. Open via a local server (e.g. `python -m http.server 8080`), not `file://`, so the SoundCloud widget API works reliably.

## Links
- SoundCloud: https://soundcloud.com/5ume
- Instagram: https://www.instagram.com/brandonizaha/ (@brandonizaha)

## Structure
- `index.html` — deliberately minimal: no nav bar, no taglines or section descriptions. Sections: hero (name only), `#music` (3D stage: floating vinyl records + turntable, glass player bar), `#gallery`, `#contact` (Instagram + SoundCloud buttons).
- `css/style.css` — theme: black / silver / chrome, cursor spotlight, grain. Theme tokens in `:root`. `.chrome-text` = bright silver gradient drifting slowly (`chromeFlow`) — never add a dark horizon band, the client dislikes it; the hero logo overrides this with polished silver chrome whose reflections slide across (`holo`) and a constant breathing glow + slight scale (`breathe`). The client asked for chrome, **no rainbow**, on the logo and the turntable; `.sweep::after` = glowing glint that sweeps across (needs `data-text`). `main.js` adds `sweep` + `data-text` + a staggered `--glint-delay` to every chrome heading automatically.
- `js/tracks.js` — `window.TRACKS`: track list (title, SoundCloud track id, artwork path, genre, year, duration, description). Generated from the public SoundCloud profile + oEmbed.
- `js/content.js` — `window.GALLERY`: the photo grid, newest first. Each entry: `img`, `link` (Instagram post), `date`, `pos` (hand-picked square-crop focus, CSS object-position), optional `feature` (the one 2×2 tile — keep exactly one so 16 + 1 fills 5 full rows of 4) and `zoom`. Gallery style: square, sharp-cornered "contact sheet" — B&W until hover (colour on touch devices), corner crop marks, iridescent edge + frame number/date on hover, staggered wipe-in on scroll (wipe lives on inner `.wipe`; Chrome's IntersectionObserver ignores fully clip-path-hidden targets). Lightbox steps with ← →.
- `js/main.js` — player logic (hidden SoundCloud widget), design/gallery tiles, heading shine. Exposes `window.Player` {load(i), toggle(), current, playing} and emits `player:track`, `player:state`, `player:progress` window events.
- `js/vinyl3d.js` — ES module, three.js 0.170 via CDN import map in `index.html`. Builds the music scene: black/chrome turntable (silver LED ring that breathes with playback, tonearm that tracks the groove by playback progress; no nameplate) and one floating record per track (artwork as label). Records float free of the deck: on wide screens an evenly spaced halo arching around and above it at alternating depths, on narrow screens a staggered cloud above it; each has its own size, lean and drift. They react to the cursor independently of the deck (own parallax layer, a soft magnet that pulls nearby records toward the cursor, and they turn to face it). Click a record → `Player.load(i)`; the scene animates the record's flight to the platter on `player:track`. Renders only while on screen. Falls back to the plain `#trackList` if WebGL fails.
- `assets/art/` — track artwork (500×500 from SoundCloud). `assets/ig/` — gallery photos from Instagram (`ig-01.jpg` = newest). `assets/img/profile.jpg` — Instagram avatar.

## Player
Custom UI drives a **hidden** SoundCloud widget iframe via the Widget API (`w.soundcloud.com/player/api.js`). Do not swap in the visible SoundCloud widget — the brief is a bespoke interface. The 3D scene is purely visual and talks to the player only through `window.Player` and the `player:*` events. To add a track: get its numeric id from `https://soundcloud.com/oembed?format=json&url=<track url>` (in the returned iframe src), save artwork to `assets/art/`, add an entry to `js/tracks.js` — the scene adds a record for it automatically.

3D tuning notes (learned the hard way): records face slightly *below* the camera so the overhead key light doesn't glare off them; vinyl uses low env reflection + satin sheen (a glossy clearcoat turns the discs grey). Layout/camera framing is computed in `layout()` (halo when aspect ≥ 1.1, staggered cloud otherwise).

## Content notes
- Gallery holds all 17 Instagram posts (as of 2026-12-16). `ig-01…12` are 640px grabs from the logged-out profile; the 5 named by post id came via the user's logged-in Chrome at higher resolution. Instagram image URLs are signed and expire — always save files into `assets/ig/`, never hotlink. Chrome blocks repeated automatic downloads per site until the user allows them.
- Keep the look professional: black, silver, chrome, edgy, with lighting effects. Fonts: UnifrakturMaguntia (hero name/logo, mixed case — never all caps), IM Fell English SC (section headings), EB Garamond 500 (track titles, captions), Inter (body), JetBrains Mono (labels).
- **Minimalism is a firm preference**: keep text to the bare minimum (no "a.k.a.", taglines, CTAs, nav bar, section numbers/subtitles). Don't add copy back without being asked.
