// Injected into every frame of the page. Makes the main video fill the whole window and hides
// everything else.
// - YouTube: the bare <video> fills the window, with our own timeline overlay (heat map included).
// - Other sites (Twitch, Areena, SharePoint, ...): the whole player box fills the window, so the
//   site's own controls and subtitles keep working.
// - Video inside an iframe: the frame with the video fills its iframe, and each parent frame
//   fills the window with that iframe.
// Drag-to-scrub everywhere: hold the left mouse button on the video and move left / right
// (hold Shift while dragging for fine scrubbing).
(() => {
  if (window.__vmx) return;

  // Rules used both in the page and inside any shadow roots on the way to the target.
  const RULES = `
.vmx-anc {
  transform: none !important; filter: none !important; perspective: none !important;
  contain: none !important; will-change: auto !important; backdrop-filter: none !important;
  container-type: normal !important; content-visibility: visible !important; z-index: auto !important;
  opacity: 1 !important; isolation: auto !important; mix-blend-mode: normal !important;
  clip-path: none !important; mask: none !important;
}
.vmx-anc > :not(.vmx-anc):not(.vmx-target):not(.vmx-info) { visibility: hidden !important; }
.vmx-target {
  visibility: visible !important; position: fixed !important; inset: 0 !important;
  width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important;
  min-width: 0 !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important;
  border: 0 !important; transform: none !important; background: #000 !important;
  z-index: 2147483646 !important; box-sizing: border-box !important;
}
.vmx-fill {
  position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important;
  max-width: none !important; max-height: none !important; min-width: 0 !important; min-height: 0 !important;
  margin: 0 !important; transform: none !important;
}
video.vmx-target, video.vmx-fill { object-fit: contain !important; background: #000 !important; }
`;
  const CSS = `
html.vmx-on, html.vmx-on body { overflow: hidden !important; background: #000 !important; }
html.vmx-on.vmx-idle:not(.vmx-scrolled), html.vmx-on.vmx-idle:not(.vmx-scrolled) * { cursor: none !important; }
/* Twitch: a streamer's own add-on lies over the whole picture and would take every click. */
html.vmx-on iframe.extension-view__iframe { pointer-events: none !important; }
html.vmx-on #vmx-update { display: none !important; }
html.vmx-scrolled video.vmx-target { height: calc(100vh - var(--vmx-y)) !important; }
.vmx-info { visibility: hidden !important; }
html.vmx-scrolled .vmx-info {
  visibility: visible !important; position: fixed !important; left: 0 !important; top: 100vh !important; width: 100vw !important; height: 60vh !important;
  max-width: none !important; min-width: 0 !important; margin: 0 !important; padding: 20px max(24px, calc((100vw - 1100px) / 2)) 60px !important; box-sizing: border-box !important;
  transform: translateY(calc(-1 * var(--vmx-y))) !important; z-index: 2147483646 !important;
  overflow: hidden auto !important; overscroll-behavior: contain !important; background: var(--yt-spec-base-background, #0f0f0f) !important;
}
html.vmx-scrolled ytd-popup-container { visibility: visible !important; }
html.vmx-scrolled ytd-popup-container > * { z-index: 2147483647 !important; }
` + RULES;
  const SHADOW_CSS = RULES + `
:host(.vmx-anc) > :not(.vmx-anc):not(.vmx-target) { visibility: hidden !important; }
`;

  // Styles inside the overlay's shadow root (kept apart from the site's CSS).
  const UI_CSS = `
.shade { position: absolute; inset: 0; background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.8)); }
.bar { position: absolute; left: 28px; right: 28px; bottom: 60px; height: 64px; cursor: pointer; }
.heat { position: absolute; left: 0; right: 0; bottom: 8px; height: 52px; width: 100%; }
.heat path { fill: rgba(255,255,255,.35); }
.track { position: absolute; left: 0; right: 0; bottom: 0; height: 6px; border-radius: 3px;
  background: rgba(255,255,255,.3); transition: height .12s; }
.bar:hover .track, .bar.drag .track { height: 10px; }
.buf, .played { position: absolute; left: 0; top: 0; bottom: 0; border-radius: inherit; }
.buf { background: rgba(255,255,255,.45); }
.played { background: #f03; }
.head { position: absolute; bottom: 3px; width: 18px; height: 18px; margin-left: -9px; margin-bottom: -9px;
  border-radius: 50%; background: #f03; box-shadow: 0 0 4px rgba(0,0,0,.6); }
.bar:hover .head, .bar.drag .head { width: 22px; height: 22px; margin-left: -11px; margin-bottom: -9px; }
.tip { position: absolute; bottom: 72px; transform: translateX(-50%); padding: 6px 10px; border-radius: 6px;
  background: rgba(0,0,0,.85); font-size: 15px; white-space: nowrap; display: none;
  text-align: center; pointer-events: none; }
.thumb { display: none; margin: 0 0 6px; border-radius: 4px; background: #000 no-repeat; }
.chap { font-size: 16px; max-width: 400px; overflow: hidden; text-overflow: ellipsis; }
.chap:empty { display: none; }
.marks { position: absolute; inset: 0; }
.marks div { position: absolute; top: 0; bottom: 0; }
.marks .tick { width: 4px; margin-left: -2px; background: #000; }
.row { position: absolute; left: 24px; right: 28px; bottom: 6px; height: 44px; display: flex; align-items: center;
  gap: 8px; font-size: 16px; text-shadow: 0 0 4px #000; }
.row button { all: unset; display: flex; align-items: center; justify-content: center; min-width: 44px; height: 44px;
  border-radius: 8px; cursor: pointer; pointer-events: auto; font-weight: 500; white-space: nowrap; }
.row button:hover { background: rgba(255,255,255,.2); }
.row svg { width: 28px; height: 28px; fill: none; stroke: #fff; stroke-width: 2; stroke-linecap: round; }
.row .body { fill: #fff; stroke: none; }
.playing .play, .row :not(.playing) > svg > .pause { display: none; }
.time { margin: 0 auto 0 8px; white-space: nowrap; }
.row .rate { gap: 8px; padding: 0 8px; box-sizing: border-box; font-variant-numeric: tabular-nums; }
.row .rate.on .thumbs { fill: #fff; }
.rate span:empty, .ratio:empty { display: none; }
.ratio { padding: 0 8px; font-weight: 500; white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (max-width: 1500px) { .rate span, .ratio, .save span { display: none; } }
.row .at { gap: 6px; padding: 0 8px; box-sizing: border-box; font-variant-numeric: tabular-nums; }
.row .pill { border: 1.5px solid #fff; height: 26px; min-width: 36px; border-radius: 6px; margin-right: 8px; padding: 0 6px; box-sizing: border-box; }
.quality { white-space: nowrap; margin-right: 4px; }
.menu { position: absolute; right: 28px; bottom: 56px; padding: 12px 18px; border-radius: 10px; background: rgba(0,0,0,.92);
  font-size: 16px; pointer-events: auto; z-index: 1; }
.menu[hidden] { display: none; }
.menu label { display: flex; align-items: center; gap: 12px; padding: 7px 0; cursor: pointer; white-space: nowrap; }
.menu input { width: 22px; height: 22px; margin: 0; accent-color: #fff; }
.lists { color-scheme: dark; max-height: min(60vh, 620px); overflow-y: auto; overscroll-behavior: contain; }
.lists label span { flex: 1; max-width: 420px; overflow: hidden; text-overflow: ellipsis; }
.lists button { all: unset; cursor: pointer; font-size: 20px; line-height: 1; padding: 0 2px 0 16px; opacity: .35; }
.lists button.on, .lists button:hover { opacity: 1; }
.row .save { gap: 8px; padding: 0 8px; box-sizing: border-box; margin-right: -8px; }
.row .save.on .ribbon { fill: #fff; }
.save span { max-width: 180px; overflow: hidden; text-overflow: ellipsis; }
.row .more { min-width: 28px; }
.menu i { width: 16px; height: 16px; border-radius: 4px; }
.row .shut, .locked .open { display: none; }
.locked .shut { display: inline; }
@media (max-width: 1440px) { .at span { display: none; } }
@media (max-width: 1440px) { .quality { display: none; } }
@media (max-width: 1350px) { .vol input { display: none; } }
@media (max-width: 1180px) { .row .far { display: none; } }
@media (max-width: 970px) { .row .link { display: none !important; } }
@media (max-width: 700px) { .row .opt { display: none !important; } }
.row .cc.on { background: #fff; color: #000; text-shadow: none; }
.vol { height: 44px; display: flex; align-items: center; gap: 10px; pointer-events: auto; }
.vol .cross, .vol.muted .wave { display: none; }
.vol.muted .cross { display: inline; }
.vol input { width: clamp(50px, 14vw, 160px); height: 24px; margin: 0; accent-color: #fff; cursor: pointer; }
.vol .pct { min-width: 50px; text-align: right; font-variant-numeric: tabular-nums; }
`;
  // Always-visible layer: subtitles, and big short messages (volume, skipped sponsor).
  const LAYER_CSS = `
.big { position: absolute; left: 50%; top: 12%; transform: translateX(-50%); padding: 10px 28px; border-radius: 12px;
  background: rgba(0,0,0,.75); font-size: 40px; font-weight: 500; white-space: nowrap; opacity: 0; transition: opacity .25s; }
.big.small { font-size: 24px; }
.subs { position: absolute; left: 4%; right: 4%; bottom: 5%; text-align: center; font-size: max(16px, calc(clamp(20px, 2.8vw, 56px) * var(--k, 1)));
  line-height: 1.35; transition: bottom .2s; }
.subs.up { bottom: 150px; }
.subs span { background: rgba(0,0,0,.75); padding: 2px 12px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
`;

  const isYouTube = /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);
  // Players of protected films can stop with an error if the video is moved from outside. On these sites we
  // never seek: no scrubbing, no edge jumps, no timeline of our own. The site's own controls do it.
  const noSeek = /(^|\.)(netflix\.com|disneyplus\.com|primevideo\.com|amazon\.[a-z.]+|hbomax\.com|max\.com)$/.test(location.hostname);

  let on = false, target = null, video = null, styleEl = null, idleTimer = null;
  let ancs = [], fills = [], shadowStyles = [];
  let ui = null, rafId = 0, shown = false, overBar = false, overVol = false, drag = null, suppressClick = false;

  const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // A drag across the whole window moves this many seconds: a quarter of the video, but 2-15 minutes.
  const dragSpan = d => Math.min(d, clamp(d / 4, 120, 900));
  // Moving to the very end would make the site start the next video. Stop just before it, paused.
  const END_GAP = 0.3;
  function seekTo(v, t) {
    const last = isFinite(v.duration) ? Math.max(0, v.duration - END_GAP) : Infinity;
    if (t >= last) v.pause();
    v.currentTime = clamp(t, 0, last);
    return t < last; // false = at the end
  }
  const SLOW = 10; // Shift + drag scrubs this many times slower

  // Parent element, stepping out of shadow roots to their host.
  const parentOf = el => el.parentElement || (el.parentNode instanceof ShadowRoot ? el.parentNode.host : null);

  // querySelectorAll that also looks inside (open) shadow roots.
  function deepAll(sel, root = document, out = []) {
    out.push(...root.querySelectorAll(sel));
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) deepAll(sel, el.shadowRoot, out);
    return out;
  }

  // The part of the element that is inside this frame's viewport.
  function visibleArea(el) {
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  }

  // Biggest visible video in this frame, playing ones first.
  function bestVideo() {
    const vids = deepAll('video')
      .map(v => ({ v, a: visibleArea(v), p: !v.paused && v.readyState > 0 }))
      .filter(x => x.a > 0 && getComputedStyle(x.v).visibility !== 'hidden');
    vids.sort((a, b) => (b.p - a.p) || (b.a - a.a));
    return vids[0] || null;
  }

  function probe() {
    const b = bestVideo();
    return b ? { area: b.a, playing: b.p } : null;
  }

  // The site's player box: the highest ancestor that is about the same size as the video.
  // It holds the site's controls and subtitles.
  function playerBox(v) {
    const vr = v.getBoundingClientRect();
    let best = v;
    for (let el = parentOf(v); el && el !== document.body && el !== document.documentElement; el = parentOf(el)) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue; // display: contents wrapper
      if (r.width > vr.width * 1.08 + 24 || r.height > vr.height * 1.08 + 24) break;
      best = el;
    }
    return best;
  }

  function fmt(s) {
    if (!isFinite(s)) return '0:00';
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  }

  // ---------- overlay (only when the bare video fills the window) ----------

  function el(tag, cls, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    parent?.append(e);
    return e;
  }

  function buildUI() {
    const host = document.createElement('div');
    // Lives directly under <html>, outside everything that gets hidden.
    host.style.cssText = 'all: initial; position: fixed !important; left: 0; right: 0; bottom: 0; height: 170px;'
      + 'z-index: 2147483647 !important; visibility: visible !important; opacity: 0; transition: opacity .25s;'
      + 'pointer-events: none; color: #fff; font: 400 16px/1.2 system-ui, sans-serif;';
    const root = host.attachShadow({ mode: 'open' });
    el('style', '', root).textContent = UI_CSS;
    el('div', 'shade', root);
    const bar = el('div', 'bar', root);
    bar.style.pointerEvents = 'auto';

    const SVG = 'http://www.w3.org/2000/svg';
    const heat = document.createElementNS(SVG, 'svg');
    heat.setAttribute('class', 'heat');
    heat.setAttribute('viewBox', '0 0 1000 100');
    heat.setAttribute('preserveAspectRatio', 'none');
    bar.append(heat);

    const track = el('div', 'track', bar);
    const buf = el('div', 'buf', track);
    const played = el('div', 'played', track);
    const marks = el('div', 'marks', track);
    const head = el('div', 'head', bar);
    const tip = el('div', 'tip', bar);
    const thumb = el('div', 'thumb', tip);
    const chap = el('div', 'chap', tip);
    const tipTime = el('div', '', tip);

    const row = el('div', 'row', root);
    // Buttons never take the keyboard focus, so YouTube's keys (space, arrows, M) keep working.
    function button(title, fn, parent = row) {
      const b = el('button', '', parent);
      b.title = title;
      b.tabIndex = -1;
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', fn);
      return b;
    }
    function icon(parent, paths) {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      for (const [cls, d] of paths) {
        const p = document.createElementNS(SVG, 'path');
        p.setAttribute('class', cls);
        p.setAttribute('d', d);
        svg.append(p);
      }
      parent.append(svg);
    }
    const jump = s => {
      if (video) seekTo(video, video.currentTime + s);
    };
    const back2m = button('Back 2 min', () => jump(-120));
    const back30 = button('Back 30 s', () => jump(-30));
    const back = button('Back 10 s (J)', () => jump(-10));
    const play = button('Play / pause (K)', () => {
      if (video?.paused) video.play().catch(() => {}); else video?.pause();
    });
    icon(play, [['body play', 'M6 3v18l15-9z'], ['body pause', 'M5 3h5v18H5zM14 3h5v18h-5z']]);
    const fwd = button('Forward 10 s (L)', () => jump(10));
    const fwd30 = button('Forward 30 s', () => jump(30));
    const fwd2m = button('Forward 2 min', () => jump(120));
    for (const [b, text] of [[back2m, '\u22122 min'], [back30, '\u221230'], [back, '\u221210'], [fwd, '+10'], [fwd30, '+30'], [fwd2m, '+2 min']]) b.textContent = text;
    for (const b of [back2m, back30, fwd30, fwd2m]) b.classList.add('far'); // hidden in a smaller window
    const time = el('div', 'time', row);
    // Thumbs up / down with their numbers.
    const rates = {};
    for (const [kind, title, d] of [
      ['like', 'Like', 'M7 10.5l4-8a2.5 2.5 0 0 1 2.5 2.5v4H19a2 2 0 0 1 2 2.3l-1.2 7.5A2 2 0 0 1 17.8 20.5H7zM7 10.5H3v10h4z'],
      ['dislike', 'Dislike (the number is an estimate by Return YouTube Dislike)', 'M17 13.5l-4 8a2.5 2.5 0 0 1-2.5-2.5v-4H5a2 2 0 0 1-2-2.3l1.2-7.5A2 2 0 0 1 6.2 3.5H17zM17 13.5h4v-10h-4z'],
    ]) {
      const b = button(title, () => rate(kind));
      b.classList.add('rate', 'opt');
      icon(b, [['thumbs', d]]);
      b.style.display = 'none'; // until YouTube's own button is found
      rates[kind] = { b, n: el('span', '', b) };
    }
    const ratio = el('div', 'ratio', row);
    ratio.title = 'Share of likes (from the estimated dislikes)';
    // Save to a playlist: one button for the quick list, and a menu with all of them.
    const save = button('', () => { const l = quickList(); if (l) setInList(l, !l.has); else openLists(); });
    save.classList.add('save', 'opt');
    icon(save, [['ribbon', 'M6 3h12v18l-6-4.5L6 21z']]);
    const saveName = el('span', '', save);
    const more = button('All playlists', () => (lists.hidden ? openLists() : (lists.hidden = true)));
    more.classList.add('more', 'opt');
    icon(more, [['', 'M6 15l6-6 6 6']]);
    save.style.display = more.style.display = isYouTube && window === window.top ? '' : 'none';
    const lists = el('div', 'menu lists', root);
    lists.hidden = true;
    const cc = button('Subtitles (C)', toggleSubs);
    cc.textContent = 'CC';
    cc.classList.add('cc', 'pill');
    const quality = el('div', 'quality');
    cc.before(quality);
    const shot = button('Save this picture as a file', savePicture);
    const link = button('Copy the link', () => copyLink());
    icon(link, [['', LINK_ICON]]);
    const linkAt = button('Copy a link that starts from here', () => copyLink(true));
    linkAt.classList.add('at');
    for (const b of [link, linkAt]) b.classList.add('link');
    icon(linkAt, [['', 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3.5 2']]);
    const linkTime = el('span', '', linkAt);
    icon(shot, [['', 'M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z'], ['', 'M12 9.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7']]);
    cc.before(link, linkAt, shot);

    const menu = el('div', 'menu', root);
    const boxes = [];
    menu.hidden = true;
    const skip = button('Choose what is skipped', () => {
      menu.hidden = !menu.hidden;
      lists.hidden = true;
      boxes.forEach(([cat, box]) => { box.checked = !skipOff.has(cat); });
    });
    skip.textContent = 'SKIP';
    skip.classList.add('pill');
    cc.before(skip);
    skip.style.display = shot.style.display = isYouTube ? '' : 'none';
    for (const [cat, { name, color }] of Object.entries(SKIPS)) {
      const label = el('label', '', menu);
      const box = el('input', '', label);
      box.type = 'checkbox';
      boxes.push([cat, box]);
      box.tabIndex = -1;
      box.addEventListener('change', () => {
        if (box.checked) skipOff.delete(cat); else skipOff.add(cat);
        try { chrome.storage.local.set({ skipOff: [...skipOff] }).catch(() => {}); } catch { /* extension was reloaded */ }
        box.blur();
      });
      el('i', '', label).style.background = color;
      label.append(name);
    }

    const layer = document.createElement('div');
    layer.style.cssText = 'all: initial; position: fixed !important; inset: 0; z-index: 2147483647 !important;'
      + 'visibility: visible !important; pointer-events: none; color: #fff; font: 400 16px/1.2 system-ui, sans-serif;';
    const lroot = layer.attachShadow({ mode: 'open' });
    el('style', '', lroot).textContent = LAYER_CSS;
    const subs = el('div', 'subs', lroot);
    const big = el('div', 'big', lroot);

    const vol = el('div', 'vol', row);
    const mute = button('Mute / unmute (M)', () => syncVolume({ muted: !vol.classList.contains('muted') }), vol);
    icon(mute, [['body', 'M3 9v6h4l5 5V4L7 9z'], ['wave', 'M15.5 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12'], ['cross', 'M16 9l6 6M22 9l-6 6']]);
    const volume = el('input', '', vol);
    Object.assign(volume, { type: 'range', min: 0, max: 100, step: 1, tabIndex: -1 });
    volume.setAttribute('aria-label', 'Volume');
    const pct = el('div', 'pct', vol);
    volume.addEventListener('input', () => {
      pct.textContent = volume.value + ' %';
      syncVolume({ volume: +volume.value, muted: false });
    });
    volume.addEventListener('change', () => volume.blur());
    const lock = button("Lock the window to the video's shape", () => setLock(!locked));
    icon(lock, [['body', 'M5 11h14v10H5z'], ['open', 'M8 11V7a4 4 0 0 1 7.6-1.7'], ['shut', 'M8 11V7a4 4 0 0 1 8 0v4']]);
    for (const b of [back, fwd, link, linkAt, shot, skip]) b.classList.add('opt'); // hidden in a small window
    const exit = button('Leave the maximized view (Esc)', leave);
    icon(exit, [['', 'M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6']]);

    return { more, skip, linkAt, linkTime, save, saveName, lists, listsKey: '', rates, ratio, host, layer, subs, subsKey: '', big, bigTimer: 0, quality, menu, lock, row, play, cc, marks, marksKey: '', chap, vol, volume, pct, volKey: '', bar, heat, buf, played, head, tip, thumb, tipTime, time, hoverX: null };
  }

  // YouTube's "most replayed" graph, drawn from its data: { t, len, v } with times in seconds, v 0-1.
  function drawHeat(list, d) {
    ui.heat.replaceChildren();
    if (list.length < 2) return;
    const pts = list.map(m => [(m.t + m.len / 2) / d * 1000, 100 - (4 + m.v * 96)]);
    let path = `M0 100 L0 ${pts[0][1]} L${pts[0].join(" ")}`;
    // Smooth curve: each point bends the line, halfway points are on it.
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      path += ` Q${ax} ${ay} ${(ax + bx) / 2} ${(ay + by) / 2}`;
    }
    path += ` L1000 ${pts[pts.length - 1][1]} L1000 100 Z`;
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", path);
    ui.heat.append(p);
  }

  // ---------- volume ----------

  // Uses YouTube's own volume (through the background script), not video.volume: YouTube scales
  // that per video to even out loudness, so its number is not the one YouTube shows.
  async function askVolume(want) {
    let r = null;
    try { r = await chrome.runtime.sendMessage({ type: 'vmx-volume', want }); } catch { /* extension was reloaded */ }
    if (r || !video) return r;
    if (want?.volume != null) video.volume = want.volume / 100;
    if (want) video.muted = want.muted;
    return { volume: Math.round(video.volume * 100), muted: video.muted };
  }

  // One request at a time; while one is running only the latest wish is kept.
  let volBusy = false, volAgain = false, volWant = null;
  async function syncVolume(want) {
    if (want) volWant = want;
    if (volBusy) { volAgain = true; return; }
    volBusy = true;
    let r;
    do {
      const w = volWant;
      volWant = null; volAgain = false;
      r = await askVolume(w);
    } while (volAgain);
    volBusy = false;
    if (on && ui && r) drawVolume(r);
  }

  // ---------- thumbs up / down ----------

  // YouTube's own (hidden) button does the work, so the vote goes to the user's account as usual.
  // null while the page still shows the buttons of the previous video.
  function rateButton(kind) {
    if (!isYouTube || !board.id) return null;
    const shorts = location.pathname.startsWith('/shorts/');
    if (!shorts && document.querySelector('ytd-watch-flexy')?.getAttribute('video-id') !== board.id) return null;
    return document.querySelector(`${shorts ? 'ytd-reel-video-renderer[is-active]' : 'ytd-watch-metadata'} ${kind}-button-view-model button`);
  }
  const rated = kind => rateButton(kind)?.getAttribute('aria-pressed') === 'true';
  function rate(kind) {
    const b = rateButton(kind), before = rated(kind);
    if (!b) return;
    b.click();
    setTimeout(() => {
      if (!on || !ui) return;
      drawRates();
      if (rateButton(kind) === b && rated(kind) === before) flash('YouTube did not take the vote. Are you signed in?', true, 2500);
    }, 1200);
  }
  function drawRates() {
    const like = rated('like'), dislike = rated('dislike');
    // The user's own vote may already be in the estimate: only count a change made after it came.
    const own = board.dislikes != null ? dislike - (board.disliked ??= dislike) : 0;
    const counts = { like: board.likes?.[like ? 'like' : dislike ? 'dislike' : 'none'] ?? board.guess,
      dislike: board.dislikes != null ? Math.max(0, board.dislikes + own) : null };
    for (const [kind, { b, n }] of Object.entries(ui.rates)) {
      const show = rateButton(kind) ? '' : 'none', text = counts[kind]?.toLocaleString() ?? '';
      if (b.style.display !== show) b.style.display = show;
      b.classList.toggle('on', kind === 'like' ? like : dislike);
      if (n.textContent !== text) n.textContent = text;
    }
    const all = counts.like != null && counts.dislike != null && rateButton('like') ? counts.like + counts.dislike : 0;
    const share = all ? (counts.like / all * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' %' : '';
    if (ui.ratio.textContent !== share) ui.ratio.textContent = share;
  }

  // ---------- playlists ----------

  // The quick list is the one chosen with the star in the menu; the choice is remembered. Until then it is
  // a list called HOME_LIST if the account has one. Without either the save button opens the menu.
  const HOME_LIST = 'Talteen 6';
  let quickName = '';
  chrome.storage.local.get('quickList').then(r => { quickName = r.quickList || quickName; }).catch(() => {});
  const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const quickList = () => board.lists?.find(l => sameName(l.title, quickName || HOME_LIST));
  async function askLists(mine, edit) {
    try {
      return await chrome.runtime.sendMessage({ type: 'vmx-lists', id: mine.id, edit }) || { error: 'Could not reach YouTube' };
    } catch { return { error: 'The extension was updated: reload the page' }; }
  }
  async function loadLists(mine) {
    if (!mine.id || window !== window.top) return;
    const r = await askLists(mine);
    if (r.lists) mine.lists = r.lists;
    mine.listsError = r.error || '';
  }
  async function openLists() {
    const mine = board;
    if (!mine.lists) await loadLists(mine);
    if (!on || !ui || mine !== board) return;
    if (!mine.lists) return flash(mine.listsError || 'The video is still loading', true, 2500);
    if (!quickList()) flash(quickName ? `No playlist called ${quickName}: choose one with the star` : 'Star a playlist to save to it with one click', true, 2500);
    drawLists();
    ui.menu.hidden = true;
    ui.lists.hidden = false;
  }
  async function setInList(list, add) {
    if (list.busy) return;
    const mine = board;
    list.busy = true;
    const r = await askLists(mine, { list: list.id, add });
    list.busy = false;
    if (r.ok) list.has = add;
    if (!on || !ui || mine !== board) return;
    ui.listsKey = ''; // also puts the check mark back if it failed
    drawLists();
    flash(r.ok ? `${add ? 'Saved to' : 'Removed from'} ${list.title}` : r.error, true, r.ok ? 1500 : 2500);
  }
  function drawLists() {
    const all = board.lists || [], quick = quickList();
    const key = JSON.stringify([board.id, quickName, all.map(l => [l.id, l.title, l.has])]);
    if (key === ui.listsKey) return;
    ui.listsKey = key;
    ui.save.classList.toggle('on', !!quick?.has);
    const name = quick?.title || quickName;
    ui.saveName.textContent = name || 'Save';
    ui.save.title = name ? `${quick?.has ? 'Remove from' : 'Save to'} ${name}` : 'Save to a playlist';
    ui.lists.replaceChildren(...all.map(l => {
      const label = el('label', ''), box = el('input', '', label);
      box.type = 'checkbox';
      box.tabIndex = -1;
      box.checked = l.has;
      box.addEventListener('change', () => { box.blur(); setInList(l, box.checked); });
      el('span', '', label).textContent = l.title;
      const star = el('button', l === quick ? 'on' : '', label);
      star.textContent = l === quick ? '\u2605' : '\u2606';
      star.title = 'Use this list for the quick button';
      star.tabIndex = -1;
      star.addEventListener('click', e => {
        e.preventDefault(); // not a click on the label
        quickName = l.title;
        try { chrome.storage.local.set({ quickList: quickName }).catch(() => {}); } catch { /* extension was reloaded */ }
        drawLists();
      });
      return label;
    }));
  }

  // ---------- video details and comments ----------

  // On a YouTube watch page the wheel brings up the page's own part with the title, description and
  // comments from below. The picture shrinks to make room and stays at the top (40 % of the window),
  // and from then on the wheel scrolls the page part.
  const infoMax = () => Math.round(innerHeight * 0.6); // the same share as the height of .vmx-info
  let info = null, infoY = 0, infoGoal = 0, infoRaf = 0;
  function findInfo() {
    if (info?.isConnected) return info;
    if (window !== window.top || target !== video || location.pathname !== '/watch') return null;
    info = document.querySelector('ytd-watch-flexy #below');
    if (!info) return null;
    info.classList.add('vmx-info');
    for (let e = parentOf(info); e && e !== document.documentElement; e = parentOf(e)) {
      if (!ancs.includes(e)) { ancs.push(e); e.classList.add('vmx-anc'); }
    }
    return info;
  }
  function placeInfo() {
    const root = document.documentElement;
    root.classList.toggle('vmx-scrolled', infoY > 0);
    root.style.setProperty('--vmx-y', infoY + 'px');
    if (!ui) return;
    ui.host.style.bottom = ui.layer.style.bottom = infoY + 'px'; // the timeline and subtitles stay on the picture
    ui.layer.style.setProperty('--k', 1 - infoY / innerHeight);
  }
  function scrollInfo(goal) {
    infoGoal = clamp(goal, 0, infoMax());
    if (infoRaf) return;
    const step = () => {
      const left = infoGoal - infoY;
      infoY = Math.abs(left) < 1 ? infoGoal : infoY + left * 0.25;
      placeInfo();
      infoRaf = infoY === infoGoal ? 0 : requestAnimationFrame(step);
    };
    infoRaf = requestAnimationFrame(step);
  }
  function resetInfo() {
    cancelAnimationFrame(infoRaf);
    infoRaf = infoY = infoGoal = 0;
    placeInfo();
    document.documentElement.style.removeProperty('--vmx-y');
    info?.classList.remove('vmx-info');
    info = null;
  }
  const inInfo = e => infoY > 0 && !!e.composedPath?.().some(n => n === info || n.localName === 'ytd-popup-container');
  const onInfoResize = () => { if (infoGoal > 0) { infoY = infoGoal = infoMax(); placeInfo(); } };
  // Another video: its picture first. Another kind of page (a channel, say): there is nothing to maximize.
  function onNavigate() {
    if (!on || !isYouTube || window !== window.top) return;
    if (!/^\/(watch|shorts|live|embed)\b/.test(location.pathname)) return leave();
    resetInfo();
    hideMenus();
  }
  document.addEventListener('yt-navigate-finish', onNavigate);

  // Returns true if the wheel was used for scrolling.
  function wheelInfo(e, dy) {
    if (!findInfo()) return false;
    if (e.composedPath().some(n => n.localName === 'ytd-popup-container')) return true;
    if (infoGoal >= infoMax() && (dy > 0 || info.scrollTop > 0)) {
      // The page part scrolls by itself, until it is at its top and the wheel goes up.
      if (!inInfo(e)) { e.preventDefault(); info.scrollTop += dy; } // the mouse is on the picture
      return true;
    }
    e.preventDefault();
    scrollInfo(infoGoal + dy * 1.5);
    return true;
  }

  // Mouse wheel with Shift, on the volume slider, or where there is nothing to scroll: one notch = 5 %.
  let level = 100, wheelRest = 0;
  function onWheel(e) {
    if (!ui || e.ctrlKey) return;
    if (e.composedPath().includes(ui.lists)) return e.stopImmediatePropagation(); // scrolls by itself
    const dy = (e.deltaY || (e.shiftKey ? e.deltaX : 0)) * (e.deltaMode ? 33 : 1); // Shift can turn the wheel sideways
    e.stopImmediatePropagation();
    if (!e.shiftKey && !e.composedPath().includes(ui.vol) && wheelInfo(e, dy)) return;
    e.preventDefault();
    wheelRest -= dy;
    const steps = Math.trunc(wheelRest / 20);
    if (!steps) return;
    wheelRest -= steps * 20;
    const muted = ui.vol.classList.contains('muted');
    if (muted && steps < 0) return flash('0 %');
    level = clamp(level + clamp(steps, -5, 5), 0, 100);
    ui.volume.value = level;
    ui.pct.textContent = level + ' %';
    flash(level + ' %');
    syncVolume({ volume: level, muted: false });
  }

  // A big message in the middle of the picture for a moment.
  function flash(text, small = false, ms = 900) {
    ui.big.textContent = text;
    ui.big.classList.toggle('small', small);
    ui.big.style.opacity = '1';
    clearTimeout(ui.bigTimer);
    ui.bigTimer = setTimeout(() => { ui.big.style.opacity = '0'; }, ms);
  }

  function drawVolume({ volume, muted }) {
    level = Math.round(volume);
    const v = muted ? 0 : Math.round(volume), key = v + '|' + muted;
    if (key === ui.volKey) return;
    const first = !ui.volKey;
    ui.volKey = key;
    ui.volume.value = v;
    ui.pct.textContent = v + ' %';
    ui.vol.classList.toggle('muted', muted || !v);
    if (!first) { show(); scheduleIdle(); } // changed with the keyboard: let it be seen
  }

  const onVolume = () => syncVolume();

  // ---------- subtitles ----------

  // YouTube keeps writing its subtitles into its (hidden) player: copy the text into our own
  // layer, in a size that suits the big picture.
  const ccButton = () => (isYouTube ? document.querySelector('.ytp-subtitles-button') : null);
  const ccPressed = () => ccButton()?.getAttribute('aria-pressed') === 'true';
  let subsTimer = 0;
  // Our own on / off, remembered: YouTube often has subtitles on without being asked.
  let subsOn = false, subsHref = '';
  chrome.storage.local.get('subsOn').then(r => { subsOn = !!r.subsOn; }).catch(() => {});
  function toggleSubs() {
    subsOn = !subsOn;
    try { chrome.storage.local.set({ subsOn }).catch(() => {}); } catch { /* extension was reloaded */ }
    if (ccPressed() !== subsOn) ccButton()?.click();
    readSubs();
  }
  function readSubs() {
    if (!ui) return;
    const b = ccButton();
    ui.cc.style.display = b && b.style.display !== 'none' ? '' : 'none';
    ui.cc.classList.toggle('on', subsOn);
    // Wanted, but YouTube has them off: turn them on, once per video.
    if (subsOn && b && !adShowing() && subsHref !== location.href) {
      subsHref = location.href;
      if (!ccPressed()) b.click();
    }
    ui.subs.classList.toggle('up', shown);
    const lines = subsOn && isYouTube ? [...document.querySelectorAll('.ytp-caption-window-container .caption-visual-line')]
      .filter(l => !l.closest('.caption-window')?.querySelector('svg')) // the "Click for settings" notice
      .map(l => l.textContent.trim()).filter(Boolean) : [];
    const key = lines.join('\n');
    if (key === ui.subsKey) return;
    ui.subsKey = key;
    ui.subs.replaceChildren(...lines.map(text => {
      const line = document.createElement('div');
      el('span', '', line).textContent = text;
      return line;
    }));
  }

  // ---------- sponsor skipping (SponsorBlock) ----------

  // SponsorBlock categories. Each can be turned off in the SKIP menu; the choice is remembered.
  const SKIPS = {
    sponsor: { name: 'Sponsor', color: '#00d400' },
    selfpromo: { name: 'Self-promotion', color: '#ffe000' },
    interaction: { name: 'Subscribe reminder', color: '#d050ff' },
    intro: { name: 'Intro', color: '#00e0ff' },
  };
  let skipOff = new Set();
  chrome.storage.local.get('skipOff').then(r => { skipOff = new Set(r.skipOff || []); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.skipOff) skipOff = new Set(changes.skipOff.newValue || []);
  });

  let lastT = null;
  const adShowing = () => isYouTube && !!document.querySelector('.html5-video-player.ad-showing');

  // The marks were made for one version of the video: ignore them if its length has changed.
  const sponsors = () => board.segments.filter(s => !skipOff.has(s.category)).filter(s => !s.duration || Math.abs(s.duration - video.duration) < 2);

  function onTime() {
    if (!video || !isYouTube) return;
    loadBoard();
    if (drag || video.seeking || adShowing()) return;
    if (!board.quality) { board.quality = true; setQuality(); }
    if (window.__vmxSkip?.alive()) return; // youtube-skip.js does the skipping; this is for embedded players
    const t = video.currentTime, prev = lastT;
    lastT = t;
    for (const s of sponsors()) {
      // Only when playback runs into the start (or the marks have just arrived). Whoever seeks
      // into the middle, or goes back after a skip, wants to see it.
      const entered = prev == null || (prev <= s.start && t - prev < 3);
      if (s.done || !entered || t < s.start || t > s.end - 1) continue;
      // Parts can overlap or follow each other directly: skip them all at once.
      let end = s.end;
      s.done = true;
      for (const o of sponsors().sort((a, b) => a.start - b.start)) {
        if (o.start >= s.start && o.start <= end + 0.5) { o.done = true; end = Math.max(end, o.end); }
      }
      lastT = end;
      video.currentTime = Math.min(end, video.duration);
      flash(`${SKIPS[s.category].name} skipped (${fmt(end - t)})`, true, 2500);
      break;
    }
  }

  // ---------- no black flash ----------

  // YouTube loads the video again when its quality changes, and the picture is black meanwhile.
  // Moving the tab to another window can also blank it for a moment. So for a few seconds keep a
  // copy of the newest frame over the video, shown only while the video itself has no picture.
  let cover = null;
  function coverGaps(v, moving) {
    if (!isYouTube || !v?.videoWidth || v.readyState < 2 || v.mediaKeys) return; // protected video cannot be copied
    if (cover?.v !== v) {
      cover?.stop();
      cover = makeCover(v);
      if (!cover) return;
    }
    cover.until = performance.now() + 4000;
    if (moving) { cover.moving = true; cover.fresh = 0; cover.movedBy = performance.now() + 700; }
  }
  function makeCover(v) {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    const c = { v, canvas, until: 0, moving: false, movedBy: 0, fresh: 0, shown: null };
    let raf = 0, vfc = 0, wasHidden = false, stopped = false;
    const copy = () => {
      if (v.readyState < 2 || !v.videoWidth) return;
      if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) { canvas.width = v.videoWidth; canvas.height = v.videoHeight; }
      ctx.drawImage(v, 0, 0);
    };
    const onFrame = () => {
      if (stopped) return;
      copy();
      if (!document.hidden) c.fresh++;
      vfc = v.requestVideoFrameCallback(onFrame);
    };
    const step = () => {
      const now = performance.now(), empty = v.readyState < 2;
      if (document.hidden) wasHidden = true;
      if (empty || (wasHidden && c.moving)) { c.fresh = 0; wasHidden = false; }
      if (c.moving && now > c.movedBy) c.moving = false;
      if (now > c.until + (empty ? 6000 : 0)) return c.stop();
      const show = empty || c.moving || (c.shown && c.fresh < (v.paused ? 1 : 2));
      const css = v.classList.contains('vmx-target')
        ? 'position:fixed;inset:0;width:100vw;height:calc(100vh - var(--vmx-y, 0px));z-index:2147483646;'
        : `position:absolute;left:${v.offsetLeft}px;top:${v.offsetTop}px;width:${v.offsetWidth}px;height:${v.offsetHeight}px;`;
      if (c.shown !== show || c.css !== css) {
        c.shown = show;
        c.css = css;
        canvas.style.cssText = css + `object-fit:contain;pointer-events:none;visibility:visible !important;opacity:${show ? 1 : 0}`;
      }
      if (canvas.previousSibling !== v) v.after(canvas);
      raf = requestAnimationFrame(step);
    };
    c.stop = () => {
      stopped = true;
      cancelAnimationFrame(raf);
      v.cancelVideoFrameCallback(vfc);
      canvas.remove();
      if (cover === c) cover = null;
    };
    try { copy(); } catch { return null; }
    canvas.id = 'vmx-cover';
    vfc = v.requestVideoFrameCallback(onFrame);
    queueMicrotask(step); // before the next paint, once the caller has set the times above
    return c;
  }

  // ---------- picture quality ----------

  // Best quality. On YouTube's own pages youtube-quality.js has taken care of it already (and knows
  // if the user has chosen another), so this is for embedded players.
  async function setQuality() {
    if (!isYouTube || !video?.videoWidth) return;
    if (window.__vmxQuality?.alive()) return askQuality();
    coverGaps(video);
    await askQuality({ best: true });
    setTimeout(askQuality, 4000); // the new quality takes a moment to arrive
  }
  async function askQuality(want) {
    if (!on || !ui) return;
    try {
      const r = await chrome.runtime.sendMessage({ type: 'vmx-quality', want });
      if (ui) ui.quality.textContent = r?.label || '';
    } catch { /* extension was reloaded */ }
  }
  function onVideoSize() {
    askQuality();
    // The next video has another shape: keep the window about as big as it was.
    if (Math.abs(video.videoWidth / video.videoHeight / lockRatio - 1) > 0.01) fitWindow('area');
  }
  function onResize() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      const dw = Math.abs(outerWidth - lastW), dh = Math.abs(outerHeight - lastH);
      lastW = outerWidth; lastH = outerHeight;
      if (dw > 1 || dh > 1) fitWindow(dw >= dh ? 'width' : 'height'); // the side that was dragged decides
    }, 250);
  }

  // ---------- window shape lock ----------

  // Browsers can't hold a window's shape while it is being dragged, so the window snaps to the
  // video's shape right after a resize. The background script does the resizing.
  let locked = false, lockRatio = 0, fitTimer = 0, lastW = 0, lastH = 0;
  chrome.storage.local.get('locked').then(r => { locked = !!r.locked; }).catch(() => {});

  // lead: what stays as it is: 'width', 'height', 'area', or 'picture' (just cut off the black bars).
  function fitWindow(lead, force = false) {
    if (!locked || !on || !ui || !video?.videoWidth) return;
    lockRatio = video.videoWidth / video.videoHeight;
    const s = window.screen;
    try {
      chrome.runtime.sendMessage({ type: 'vmx-fit', ratio: lockRatio, lead, force,
        area: { left: s.availLeft, top: s.availTop, width: s.availWidth, height: s.availHeight } }).catch(() => {});
    } catch { /* extension was reloaded */ }
  }
  function setLock(v) {
    locked = v;
    ui.lock.classList.toggle('locked', locked);
    try { chrome.storage.local.set({ locked }).catch(() => {}); } catch { /* extension was reloaded */ }
    fitWindow('picture', true);
  }

  // ---------- copy the link ----------

  const LINK_ICON = 'M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2';

  // The page's address made to start at t seconds, or null if the site has no known way to do that.
  function timedLink(href, t) {
    const u = new URL(href), is = name => u.hostname === name || u.hostname.endsWith('.' + name);
    if (is('twitch.tv') && /\/(videos?|v)\/\d+/.test(u.pathname)) {
      u.searchParams.set('t', `${Math.floor(t / 3600)}h${Math.floor(t / 60) % 60}m${t % 60}s`);
    } else if (is('vimeo.com')) {
      u.hash = `t=${t}s`;
    } else if (is('sharepoint.com') && /\/stream\.aspx$/i.test(u.pathname)) {
      u.searchParams.set('nav', btoa(JSON.stringify({ playbackOptions: { startTimeInSeconds: t } })));
    } else return null;
    return u.href;
  }

  // YouTube: a short link to the video. Elsewhere: the address of the tab (this may be a frame inside it).
  async function copyLink(here = false) {
    const say = (text, ms) => { if (ui) flash(text, true, ms); else chip?.say(text, ms); };
    const t = Math.floor(video?.currentTime || 0);
    let link = '', timed = here;
    const id = isYouTube && (location.href.match(/(?:[?&]v=|\/(?:shorts|live|embed)\/)([\w-]{11})/)?.[1] || board.id);
    if (id) link = `https://youtu.be/${id}` + (here ? `?t=${t}` : '');
    else {
      try { link = await chrome.runtime.sendMessage({ type: 'vmx-page' }); } catch { /* extension was reloaded */ }
      link = link || (window === window.top ? location.href : document.referrer);
      if (!link) return say('Could not copy the link', 2500);
      const at = here && timedLink(link, t);
      timed = !!at;
      link = at || link;
    }
    if (!await copyText(link)) return say('Could not copy the link', 2500);
    if (here && !timed) say('Link copied, but this site cannot start from a chosen time', 3500);
    else say(timed ? `Link copied, starts from ${fmt(t)}` : 'Link copied', 1800);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* not allowed in this frame */ }
    let done = false;
    const put = e => { e.clipboardData.setData('text/plain', text); e.preventDefault(); e.stopImmediatePropagation(); done = true; };
    window.addEventListener('copy', put, true);
    try { document.execCommand('copy'); } catch { /* done stays false */ }
    window.removeEventListener('copy', put, true);
    return done;
  }

  // Sites that keep their own controls don't get our overlay, only these two buttons at the top right.
  let chip = null;
  function buildChip() {
    const host = document.createElement('div');
    host.style.cssText = 'all: initial; position: fixed !important; top: 16px; right: 16px; z-index: 2147483647 !important;'
      + 'visibility: visible !important; transition: opacity .25s; color: #fff; font: 500 16px/1.2 system-ui, sans-serif;';
    const root = host.attachShadow({ mode: 'open' });
    el('style', '', root).textContent = `
.box { display: flex; gap: 4px; padding: 4px; border-radius: 10px; background: rgba(0,0,0,.8); }
.say { padding: 12px 16px; } [hidden] { display: none !important; }
button { all: unset; padding: 12px 14px; border-radius: 8px; cursor: pointer; white-space: nowrap; font-variant-numeric: tabular-nums; }
button:hover { background: rgba(255,255,255,.2); }`;
    const box = el('div', 'box', root), note = el('div', 'say', box);
    const make = (text, here) => {
      const b = el('button', '', box);
      b.textContent = text;
      b.tabIndex = -1;
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', e => { e.stopPropagation(); copyLink(here); });
      return b;
    };
    const plain = make('Copy link', false), at = make('', true);
    let timer = 0, until = 0;
    note.hidden = true;
    const draw = () => {
      const saying = performance.now() < until;
      note.hidden = !saying;
      plain.hidden = saying;
      at.hidden = saying || !video || !isFinite(video.duration);
      if (video) at.textContent = 'Link from ' + fmt(video.currentTime);
    };
    draw();
    timer = setInterval(draw, 250);
    return { host, show: v => { host.style.opacity = v || performance.now() < until ? '1' : '0'; host.style.pointerEvents = v ? 'auto' : 'none'; },
      say: (text, ms) => { note.textContent = text; until = performance.now() + ms; draw(); },
      stop: () => { clearInterval(timer); host.remove(); } };
  }

  // ---------- save the picture ----------

  // Full-size frame of the video itself, without the controls or subtitles.
  function savePicture() {
    if (!video?.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const time = fmt(video.currentTime).replaceAll(':', '.');
    const title = document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/^[\s.~]+/, '').trim().slice(0, 100);
    try {
      c.getContext('2d').drawImage(video, 0, 0);
      c.toBlob(async blob => {
        if (!blob) return flash('Could not save the picture', true, 2500);
        const url = URL.createObjectURL(blob), name = `${title || 'video'} ${time}.png`;
        const ok = await chrome.runtime.sendMessage({ type: 'vmx-save', url, name }).catch(() => false);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        if (on && ui) flash(ok ? `Picture saved (${c.width} \u00d7 ${c.height})` : 'Could not save the picture', true, ok ? 1800 : 2500);
      }, 'image/png');
    } catch { flash('Could not save the picture', true, 2500); }
  }

  // Chapter borders and sponsor parts on the timeline.
  function drawMarks(d) {
    const ad = adShowing();
    const key = [board.href, board.chapters.length, board.segments.length, board.heat.length, d, ad, ...skipOff].join('|');
    if (key === ui.marksKey) return;
    ui.marksKey = key;
    ui.marks.replaceChildren();
    drawHeat(ad ? [] : board.heat, d);
    if (ad) return;
    for (const s of sponsors()) {
      const m = el('div', 'ad', ui.marks);
      m.style.background = SKIPS[s.category].color;
      m.style.left = s.start / d * 100 + '%';
      m.style.width = (Math.min(s.end, d) - s.start) / d * 100 + '%';
    }
    for (const c of board.chapters) if (c.t > 0 && c.t < d) el('div', 'tick', ui.marks).style.left = c.t / d * 100 + '%';
  }

  // ---------- preview thumbnails (YouTube's own storyboard sheets) ----------

  const THUMB_W = 400, THUMB_H = 225;
  const newBoard = href => ({ href, levels: [], chapters: [], segments: [], heat: [], ready: false, asked: false, tries: 0, at: -Infinity });
  let board = newBoard('');

  // Spec: "url|level|level|...", each level "width#height#count#columns#rows#interval ms#name#sigh".
  function parseBoard(spec) {
    const [base, ...levels] = spec.split('|');
    return levels.map((l, i) => {
      const [w, h, count, cols, rows, ms, name, sigh] = l.split('#');
      return { w: +w, h: +h, count: +count, cols: +cols, rows: +rows, ms: +ms,
        url: n => base.replace('$L', i).replace('$N', name.replace('$M', n)) + '&sigh=' + sigh };
    }).filter(l => l.w > 0 && l.h > 0 && l.count > 0 && l.cols > 0 && l.rows > 0);
  }

  // Get the storyboard, chapters and sponsor parts of the current video. The page's player object is out of reach from here,
  // so the background script reads it. Right after a video change the player may still have the
  // old video's data: then try again a bit later.
  function loadBoard() {
    if (!isYouTube) return;
    const href = location.href, now = performance.now();
    if (board.href !== href) { board = newBoard(href); lastT = null; }
    if (board.ready || board.tries >= 8 || now - board.at < 1000) return;
    board.tries++;
    board.at = now;
    const mine = board;
    const id = href.match(/(?:[?&]v=|\/(?:shorts|live|embed)\/)([\w-]{11})/)?.[1];
    try {
      chrome.runtime.sendMessage({ type: 'vmx-storyboard' }).then(r => {
        if (!r?.id || (id && r.id !== id)) return;
        if (r.spec) mine.levels = parseBoard(r.spec);
        if (r.chapters) mine.chapters = r.chapters;
        mine.ready = !!(r.spec && r.chapters);
        if (mine.asked) return;
        mine.asked = true;
        mine.id = r.id;
        loadLists(mine);
        chrome.runtime.sendMessage({ type: 'vmx-heat', id: r.id }).then(x => { mine.heat = x?.heat || []; mine.likes = x?.likes; }).catch(() => {});
        chrome.runtime.sendMessage({ type: 'vmx-votes', id: r.id }).then(v => { mine.dislikes = v?.dislikes; mine.guess = v?.likes; }).catch(() => {});
        chrome.runtime.sendMessage({ type: 'vmx-sponsors', id: r.id }).then(list => {
          mine.segments = list || [];
          if (mine === board) lastT = null;
        }).catch(() => {});
      }).catch(() => {});
    } catch { /* extension was reloaded: no thumbnails until the page is reloaded */ }
  }

  // Show the picture for time t: the sharpest sheet, with a small quickly loading one under it.
  function drawThumb(t, d) {
    const levels = adShowing() ? /* t is the ad's time then */ [] : board.levels;
    ui.thumb.style.display = levels.length ? 'block' : 'none';
    if (!levels.length) return;
    const best = levels[levels.length - 1];
    const k = Math.min(THUMB_W / best.w, THUMB_H / best.h, (innerWidth - 60) / best.w,
      Math.max(60, innerHeight - infoY - 180) / best.h); // must fit above the timeline, also in the small picture
    const W = Math.round(best.w * k), H = Math.round(best.h * k);
    const layers = [best];
    if (levels.length > 2) layers.push(levels[1]);
    const css = layers.map(l => {
      const i = clamp(Math.floor(l.ms ? t * 1000 / l.ms : t / d * l.count), 0, l.count - 1);
      const per = l.cols * l.rows, n = i % per;
      const across = Math.min(l.cols, l.count - (i - n)); // a last sheet with less than one row is narrower
      return { img: `url("${l.url(Math.floor(i / per))}")`, size: `${across * W}px auto`,
        pos: `${-(n % l.cols) * W}px ${-Math.floor(n / l.cols) * (l.h * W / l.w)}px` };
    });
    const key = W + css.map(c => c.img + c.pos).join();
    if (key === ui.thumbKey) return;
    ui.thumbKey = key;
    Object.assign(ui.thumb.style, { width: W + 'px', height: H + 'px',
      backgroundImage: css.map(c => c.img).join(), backgroundSize: css.map(c => c.size).join(),
      backgroundPosition: css.map(c => c.pos).join() });
  }

  function showTip(f, t, d) {
    ui.tip.style.display = 'block';
    ui.tipTime.textContent = fmt(t);
    drawThumb(t, d);
    ui.chap.textContent = adShowing() ? '' : board.chapters.findLast(c => c.t <= t)?.title || '';
    // Keep the whole tip inside the window (the bar has a 28 px margin on both sides).
    const w = ui.bar.clientWidth, half = ui.tip.offsetWidth / 2 - 20;
    ui.tip.style.left = clamp(f * w, Math.min(half, w / 2), Math.max(w - half, w / 2)) + 'px';
  }

  function barFraction(clientX) {
    const r = ui.bar.getBoundingClientRect();
    return clamp((clientX - r.left) / r.width, 0, 1);
  }

  function render() {
    rafId = 0;
    if (!ui || !video) return;
    const d = video.duration || 0;
    const seekable = isFinite(d) && d > 0; // live streams have no fixed length
    ui.bar.style.display = seekable ? '' : 'none';
    if (seekable) { loadBoard(); drawMarks(d); }
    ui.play.classList.toggle('playing', !(drag ? !drag.wasPlaying : video.paused));
    const scrubbing = drag && (drag.moved || drag.mode === 'bar');
    const t = scrubbing ? drag.t : video.currentTime;
    const f = seekable ? clamp(t / d, 0, 1) : 0;
    ui.played.style.width = f * 100 + '%';
    ui.head.style.left = f * 100 + '%';
    let bufEnd = 0;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= video.currentTime + 1) bufEnd = Math.max(bufEnd, video.buffered.end(i));
    }
    ui.buf.style.width = (seekable ? clamp(bufEnd / d, 0, 1) : 0) * 100 + '%';
    ui.linkAt.style.display = seekable && !adShowing() ? '' : 'none';
    ui.linkTime.textContent = 'from ' + fmt(t);
    ui.time.textContent = seekable ? `${fmt(t)} / ${fmt(d)}` : 'LIVE';

    if (scrubbing) {
      showTip(f, t, d);
    } else if (overBar && !drag && ui.hoverX != null && seekable) {
      const hf = barFraction(ui.hoverX);
      showTip(hf, hf * d, d);
    } else {
      ui.tip.style.display = 'none';
    }
    if (shown || drag) rafId = requestAnimationFrame(render);
  }

  function show() {
    if (!ui) return;
    if (!shown) { shown = true; ui.host.style.opacity = '1'; }
    if (!rafId) rafId = requestAnimationFrame(render);
  }

  function hide() {
    if (!ui) return;
    shown = false;
    ui.host.style.opacity = '0';
    ui.menu.hidden = ui.lists.hidden = true;
  }

  // ---------- mouse ----------

  function scheduleIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      // Keep the controls up while the mouse is on the timeline or while scrubbing.
      if (overBar || overVol || drag || menuOpen()) return scheduleIdle();
      document.documentElement.classList.add('vmx-idle');
      hide();
      chip?.show(false);
    }, 2500);
  }

  // Seek to the latest scrub position, but only once the previous seek has finished:
  // a new seek cancels the one in progress, so the picture would never get drawn.
  let seekPending = null, lastSeekAt = 0;
  function pumpSeek() {
    if (!video || seekPending == null) return;
    if (video.seeking && performance.now() - lastSeekAt < 600) return; // 'seeked' will call again
    const t = seekPending;
    seekPending = null;
    lastSeekAt = performance.now();
    seekTo(video, t);
  }
  function seekSoon(t) {
    seekPending = t;
    pumpSeek();
  }

  // True when a press on this element should start a scrub: the video itself, or (in a site's
  // player) a big see-through layer over it. Never the site's buttons or sliders.
  function onVideoSurface(n) {
    if (!video || !(n instanceof Element)) return false;
    if (n === video) return true;
    if (target === video) return false;
    let inside = false;
    for (let e = n; e; e = parentOf(e)) if (e === target) { inside = true; break; }
    if (!inside) return false;
    if (n.closest('button, a, input, select, textarea, [role=button], [role=slider], [role=menu], [role=menuitem], [role=checkbox], [role=tab]')) return false;
    return area(n) >= area(video) * 0.6;
  }

  const onChip = e => !!chip && !!e.composedPath?.().includes(chip.host);
  const onVolumeUi = e => onChip(e) || !!ctx && !!e.composedPath?.().includes(ctx) || !!ui && !!e.composedPath?.().some(n => n === ui.vol || n === ui.menu || n === ui.lists || (n.localName === 'button' && ui.row.contains(n)));

  function onMouseMove(e) {
    document.documentElement.classList.remove('vmx-idle');
    if (ui) {
      overVol = onVolumeUi(e);
      overBar = e.target === ui.host && !overVol;
      ui.hoverX = e.clientX;
      show();
    }
    if (chip) { overVol = onChip(e); chip.show(true); }
    scheduleIdle();

    if (!drag || !video) return;
    const d = video.duration || 0;
    const rate = e.shiftKey ? 1 / SLOW : 1; // Shift held: fine scrubbing
    if (drag.mode === 'bar') {
      drag.moved = true;
      // Normally the playhead follows the cursor. Once Shift is used, it moves relative to the
      // mouse for the rest of this drag, so letting go of Shift doesn't make it jump.
      if (e.shiftKey) drag.relative = true;
      const step = e.clientX - drag.lastX;
      drag.lastX = e.clientX;
      if (drag.relative) drag.t = clamp(drag.t + (step / ui.bar.getBoundingClientRect().width) * d * rate, 0, d);
      else drag.t = barFraction(e.clientX) * d;
    } else {
      if (!drag.moved && Math.abs(e.clientX - drag.startX) <= 10) return; // a plain click, not a drag (yet)
      if (!drag.moved) { drag.moved = true; if (drag.wasPlaying) video.pause(); }
      // Movement since the last event, so Shift can be pressed or released mid-drag.
      const step = e.clientX - drag.lastX;
      drag.lastX = e.clientX;
      drag.t = clamp(drag.t + (step / window.innerWidth) * dragSpan(d) * rate, 0, d);
    }
    seekSoon(drag.t);
  }

  // A press outside an open menu only closes it. The time of the press is left for youtube-button.js,
  // so that the click that follows doesn't pause the video. Our own buttons still work with one click.
  const menuOpen = () => !!ctx || !!ui && (!ui.menu.hidden || !ui.lists.hidden);
  function hideMenus() {
    ctx?.remove();
    ctx = null;
    if (ui) ui.menu.hidden = ui.lists.hidden = true;
  }
  let menuPress = false; // the latest press only closed a menu
  function closeMenus(e) {
    menuPress = false;
    if (!menuOpen() || e.composedPath().some(n => n === ctx || (ui && (n === ui.menu || n === ui.lists || n === ui.more || n === ui.skip)))) return false;
    hideMenus();
    if (onVolumeUi(e)) return false;
    window.__vmxMenuClick = e.timeStamp;
    return menuPress = true;
  }

  // ---------- right-click menu ----------

  // The most used actions, where the mouse is. Only those that work on this site and video are listed.
  // Shift + right-click opens the browser's own menu.
  let ctx = null;
  function onContextMenu(e) {
    if (e.shiftKey || inInfo(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (ctx && e.composedPath().includes(ctx)) return;
    hideMenus();
    drag = null; // on a Mac, Ctrl + click also starts as a press of the left button
    const mine = isYouTube && window === window.top && !!ui, quick = mine && quickList();
    const items = [
      ['Copy link', () => copyLink()],
      video && isFinite(video.duration) && !adShowing() && [`Copy link from ${fmt(video.currentTime)}`, () => copyLink(true)],
      quick && [`${quick.has ? 'Remove from' : 'Save to'} ${quick.title}`, () => setInList(quick, !quick.has)],
      mine && ['All playlists', openLists],
      isYouTube && ui && ['Save picture', savePicture],
      ui && ccButton() && ui.cc.style.display !== 'none' && [subsOn ? 'Subtitles off' : 'Subtitles on', toggleSubs],
      rateButton('like') && [rated('like') ? 'Remove like' : 'Like', () => rate('like')],
      ['Leave the maximized view', leave],
    ].filter(Boolean);

    ctx = document.createElement('div');
    ctx.style.cssText = 'all: initial; position: fixed !important; left: 0; top: 0; z-index: 2147483647 !important;'
      + 'visibility: visible !important; color: #fff; font: 500 17px/1.2 system-ui, sans-serif;';
    const root = ctx.attachShadow({ mode: 'open' });
    el('style', '', root).textContent = `
.ctx { padding: 6px; border-radius: 10px; background: rgba(0,0,0,.92); box-shadow: 0 0 0 1px rgba(255,255,255,.25); }
button { all: unset; display: block; box-sizing: border-box; width: 100%; max-width: 420px; padding: 11px 18px; border-radius: 6px; cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button:hover { background: rgba(255,255,255,.2); }`;
    const box = el('div', 'ctx', root);
    for (const [text, run] of items) {
      const b = el('button', '', box);
      b.textContent = text;
      b.tabIndex = -1;
      b.addEventListener('mousedown', ev => ev.preventDefault());
      b.addEventListener('click', () => { hideMenus(); run(); });
    }
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup']) ctx.addEventListener(type, ev => ev.stopPropagation());
    document.documentElement.append(ctx);
    const r = ctx.getBoundingClientRect();
    ctx.style.left = clamp(e.clientX, 0, Math.max(0, innerWidth - r.width - 8)) + 'px';
    ctx.style.top = clamp(e.clientY, 0, Math.max(0, innerHeight - r.height - 8)) + 'px';
    onMouseMove(e);
  }

  function onMouseDown(e) {
    if (closeMenus(e)) {
      if (ui && e.target === ui.host) { e.preventDefault(); e.stopPropagation(); }
      return;
    }
    if (noSeek || e.button !== 0 || !video || !isFinite(video.duration) || onVolumeUi(e)) return;
    const onBar = ui && e.target === ui.host;
    const hit = e.composedPath ? e.composedPath()[0] : e.target;
    if (!onBar && !onVideoSurface(hit)) return;
    e.preventDefault();
    if (onBar) e.stopPropagation();
    drag = { mode: onBar ? 'bar' : 'video', startX: e.clientX, startT: video.currentTime,
      t: video.currentTime, wasPlaying: !video.paused, moved: false,
      lastX: e.clientX, relative: e.shiftKey };
    if (onBar) {
      if (drag.wasPlaying) video.pause();
      drag.t = barFraction(e.clientX) * video.duration;
      seekSoon(drag.t);
      ui.bar.classList.add('drag');
    }
    show();
  }

  function onMouseUp(e) {
    if (!drag || e.button !== 0) return;
    const d = drag;
    drag = null;
    ui?.bar.classList.remove('drag');
    if (d.moved || d.mode === 'bar') {
      seekPending = null;
      if (video) {
        if (seekTo(video, d.t) && d.wasPlaying) video.play().catch(() => {});
      }
      // Swallow the click that follows, so the site doesn't also toggle play/pause.
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
    scheduleIdle();
  }

  function onClick(e) {
    if (!suppressClick && !menuPress) return;
    suppressClick = menuPress = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  // Restore this frame, and have the background script restore the others and move the tab back.
  function leave() {
    if (!on) return;
    set(false);
    chrome.runtime.sendMessage({ type: 'vmx-exit' });
  }

  function onKey(e) {
    if (ui && isYouTube && e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.altKey && !e.metaKey
      && !e.composedPath()[0].closest?.('input, textarea, [contenteditable]')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) toggleSubs();
      return;
    }
    if (e.key !== 'Escape') return;
    if (menuOpen()) hideMenus(); // first the menu
    else if (infoGoal > 0) scrollInfo(0); // then back to the picture
    else leave();
  }

  // Double-click exits, or jumps 5 s near the left / right edge (on YouTube's own pages
  // youtube-button.js does the jump). Caught first and stopped, so the site doesn't also go fullscreen.
  function onDblClick(e) {
    if (!on || inInfo(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (onVolumeUi(e)) return;
    const side = e.clientX < innerWidth * 0.22 ? -1 : e.clientX > innerWidth * 0.78 ? 1 : 0;
    if (side && !noSeek && video && isFinite(video.duration) && onVideoSurface(e.composedPath()[0])) {
      seekTo(video, video.currentTime + side * 5);
      if (ui) flash(side < 0 ? '\u22125 s' : '+5 s');
      return;
    }
    if (infoGoal > 0) return scrollInfo(0); // the small picture: first back to full size
    leave();
  }

  const listeners = [
    ['mousemove', onMouseMove], ['mousedown', onMouseDown], ['mouseup', onMouseUp],
    ['click', onClick], ['keydown', onKey], ['dblclick', onDblClick], ['wheel', onWheel],
    ['contextmenu', onContextMenu],
  ];

  // ---------- on / off ----------

  // tgt fills the window; vid is the video to scrub (if any); fillEls are the elements between
  // the video and tgt, stretched to fill tgt.
  function apply(tgt, vid, fillEls) {
    const root = document.documentElement;
    target = tgt; video = vid; fills = fillEls;
    if (!styleEl) { styleEl = document.createElement('style'); styleEl.textContent = CSS; }
    (document.head || root).appendChild(styleEl);

    ancs = [];
    for (let e = parentOf(tgt); e && e !== root; e = parentOf(e)) ancs.push(e);
    ancs.forEach(e => e.classList.add('vmx-anc'));
    tgt.classList.add('vmx-target');
    fills.forEach(e => e.classList.add('vmx-fill'));

    // Page CSS doesn't reach into shadow roots: give each one on the way its own copy.
    const roots = new Set([tgt, ...fills, ...ancs].map(e => e.getRootNode()).filter(r => r instanceof ShadowRoot));
    shadowStyles = [...roots].map(r => {
      const s = document.createElement('style');
      s.textContent = SHADOW_CSS;
      r.appendChild(s);
      return s;
    });

    root.classList.add('vmx-on');
    if (video && tgt === video && !noSeek) { // bare video: add our timeline
      ui = ui || buildUI();
      root.append(ui.layer, ui.host);
    } else if (video) {
      chip = buildChip();
      root.append(chip.host);
    }
    video?.addEventListener('seeked', pumpSeek);
    for (const [ev, fn] of listeners) window.addEventListener(ev, fn, { capture: true, passive: false });
    onMouseMove({ target: null, clientX: null });
    on = true;
    if (ui && tgt === video) { 
      video.addEventListener('volumechange', onVolume);
      video.addEventListener('timeupdate', onTime);
      syncVolume();
      video.addEventListener('resize', onVideoSize);
      window.addEventListener('resize', onResize);
      window.addEventListener('resize', onInfoResize);
      board.quality = false;
      lastW = outerWidth; lastH = outerHeight;
      // Locked last time too: fit once the new window has settled.
      fitTimer = setTimeout(() => { ui.lock.classList.toggle('locked', locked); fitWindow('picture'); }, 900);
      lastT = null;
      readSubs();
      subsTimer = setInterval(() => { readSubs(); if (shown) { drawRates(); drawLists(); } }, 100);
    }
    coverGaps(video, true);
    window.dispatchEvent(new Event('resize')); // let the site's player re-layout
  }

  function teardown() {
    const root = document.documentElement;
    root.classList.remove('vmx-on', 'vmx-idle');
    ancs.forEach(e => e.classList.remove('vmx-anc'));
    fills.forEach(e => e.classList.remove('vmx-fill'));
    target?.classList.remove('vmx-target');
    shadowStyles.forEach(s => s.remove());
    styleEl?.remove();
    for (const [ev, fn] of listeners) window.removeEventListener(ev, fn, true);
    clearTimeout(idleTimer);
    cancelAnimationFrame(rafId); rafId = 0;
    if (ui) { hide(); ui.host.remove(); ui.layer.remove(); ui.big.style.opacity = '0'; ui.volKey = ''; }
    hideMenus();
    chip?.stop(); chip = null;
    video?.removeEventListener('seeked', pumpSeek);
    video?.removeEventListener('volumechange', onVolume);
    video?.removeEventListener('timeupdate', onTime);
    video?.removeEventListener('resize', onVideoSize);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('resize', onInfoResize);
    resetInfo();
    clearInterval(subsTimer); clearTimeout(fitTimer);
    coverGaps(video, true);
    drag = null; overBar = overVol = false; seekPending = null;
    target = null; video = null; ancs = []; fills = []; shadowStyles = [];
    on = false;
    window.dispatchEvent(new Event('resize'));
  }

  // Ask the parent frame to fill the window with the iframe this frame is in.
  function tellParent() {
    if (window !== window.top) window.parent.postMessage({ __vmx: 'up' }, '*');
  }

  function set(want) {
    if (want === on) return true;
    if (!want) { teardown(); return true; }

    const b = bestVideo();
    if (b) {
      const v = b.v;
      if (isYouTube) apply(v, v, []);
      else {
        const box = playerBox(v);
        const between = [];
        for (let e = v; e && e !== box; e = parentOf(e)) between.push(e);
        apply(box, v, between);
      }
    } else {
      // No video we can reach: fill the window with the biggest embedded frame instead.
      const frames = deepAll('iframe').filter(f => visibleArea(f) > 200 * 100);
      frames.sort((a, b) => visibleArea(b) - visibleArea(a));
      if (!frames.length) return false;
      apply(frames[0], null, []);
    }
    tellParent();
    return true;
  }

  // A child frame maximized its video: fill the window with that child's iframe, then pass it up.
  window.addEventListener('message', e => {
    if (on || e.data?.__vmx !== 'up') return;
    const frame = deepAll('iframe').find(f => f.contentWindow === e.source);
    if (!frame) return;
    apply(frame, null, []);
    tellParent();
  });

  window.__vmx = { set, probe, isOn: () => on, busy: () => !!drag, flash };
})();
