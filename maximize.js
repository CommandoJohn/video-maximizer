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
.vmx-anc > :not(.vmx-anc):not(.vmx-target) { visibility: hidden !important; }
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
html.vmx-on.vmx-idle, html.vmx-on.vmx-idle * { cursor: none !important; }
` + RULES;
  const SHADOW_CSS = RULES + `
:host(.vmx-anc) > :not(.vmx-anc):not(.vmx-target) { visibility: hidden !important; }
`;

  // Styles inside the overlay's shadow root (kept apart from the site's CSS).
  const UI_CSS = `
.shade { position: absolute; inset: 0; background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.8)); }
.bar { position: absolute; left: 28px; right: 28px; bottom: 44px; height: 64px; cursor: pointer; }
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
  background: rgba(0,0,0,.85); font-size: 18px; white-space: nowrap; display: none; }
.time { position: absolute; left: 28px; bottom: 12px; font-size: 20px; text-shadow: 0 0 4px #000; }
`;

  const isYouTube = /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);

  let on = false, target = null, video = null, styleEl = null, idleTimer = null;
  let ancs = [], fills = [], shadowStyles = [];
  let ui = null, rafId = 0, shown = false, overBar = false, drag = null, suppressClick = false;

  const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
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
    host.style.cssText = 'all: initial; position: fixed !important; left: 0; right: 0; bottom: 0; height: 150px;'
      + 'z-index: 2147483647 !important; visibility: visible !important; opacity: 0; transition: opacity .25s;'
      + 'pointer-events: none; color: #fff; font: 500 16px/1.2 system-ui, sans-serif;';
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
    const head = el('div', 'head', bar);
    const tip = el('div', 'tip', bar);
    const time = el('div', 'time', root);
    return { host, bar, heat, buf, played, head, tip, time, heatKey: '', hoverX: null };
  }

  // Copies YouTube's "most replayed" graph out of its (hidden) progress bar.
  function readHeat() {
    const parts = [];
    const chapters = [...document.querySelectorAll('.ytp-heat-map-chapter')];
    if (chapters.length) {
      const widths = chapters.map(c => parseFloat(c.style.width) || c.offsetWidth || 0);
      const total = widths.reduce((a, b) => a + b, 0);
      let x = 0;
      chapters.forEach((c, i) => {
        const p = c.querySelector('path');
        if (p?.getAttribute('d') && total) parts.push({ x: x / total, w: widths[i] / total, path: p });
        x += widths[i];
      });
    } else {
      const p = document.querySelector('.ytp-heat-map-path, [class*="heat-map"] path');
      if (p?.getAttribute('d')) parts.push({ x: 0, w: 1, path: p });
    }
    return parts;
  }

  function refreshHeat() {
    if (!ui) return;
    const parts = readHeat();
    const key = location.href + '|' + parts.map(p => p.path.getAttribute('d')).join('|');
    if (key === ui.heatKey) return;
    ui.heatKey = key;
    ui.heat.replaceChildren();
    const SVG = 'http://www.w3.org/2000/svg';
    for (const { x, w, path } of parts) {
      const vb = path.ownerSVGElement?.viewBox?.baseVal;
      const vw = vb?.width || 1000, vh = vb?.height || 100;
      const g = document.createElementNS(SVG, 'g');
      g.setAttribute('transform', `translate(${x * 1000} 0) scale(${(w * 1000) / vw} ${100 / vh})`);
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', path.getAttribute('d'));
      g.append(p);
      ui.heat.append(g);
    }
    ui.heat.style.display = parts.length ? '' : 'none';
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
    ui.time.textContent = seekable ? `${fmt(t)} / ${fmt(d)}` : 'LIVE';

    if (scrubbing) {
      ui.tip.style.display = 'block';
      ui.tip.style.left = f * 100 + '%';
      ui.tip.textContent = fmt(t);
    } else if (overBar && !drag && ui.hoverX != null && seekable) {
      const hf = barFraction(ui.hoverX);
      ui.tip.style.display = 'block';
      ui.tip.style.left = hf * 100 + '%';
      ui.tip.textContent = fmt(hf * d);
    } else {
      ui.tip.style.display = 'none';
    }
    if (shown || drag) rafId = requestAnimationFrame(render);
  }

  function show() {
    if (!ui) return;
    if (!shown) { shown = true; ui.host.style.opacity = '1'; refreshHeat(); }
    if (!rafId) rafId = requestAnimationFrame(render);
  }

  function hide() {
    if (!ui) return;
    shown = false;
    ui.host.style.opacity = '0';
  }

  // ---------- mouse ----------

  function scheduleIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      // Keep the controls up while the mouse is on the timeline or while scrubbing.
      if (overBar || drag) return scheduleIdle();
      document.documentElement.classList.add('vmx-idle');
      hide();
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
    video.currentTime = t;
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

  function onMouseMove(e) {
    document.documentElement.classList.remove('vmx-idle');
    if (ui) {
      overBar = e.target === ui.host;
      ui.hoverX = e.clientX;
      show();
    }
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
      if (!drag.moved && Math.abs(e.clientX - drag.startX) < 6) return; // a plain click, not a drag (yet)
      if (!drag.moved) { drag.moved = true; if (drag.wasPlaying) video.pause(); }
      // Movement since the last event, so Shift can be pressed or released mid-drag.
      const step = e.clientX - drag.lastX;
      drag.lastX = e.clientX;
      // Dragging across the whole window width = the whole video (10 widths with Shift).
      drag.t = clamp(drag.t + (step / window.innerWidth) * d * rate, 0, d);
    }
    seekSoon(drag.t);
  }

  function onMouseDown(e) {
    if (e.button !== 0 || !video || !isFinite(video.duration)) return;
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
        video.currentTime = d.t;
        if (d.wasPlaying) video.play().catch(() => {});
      }
      // Swallow the click that follows, so the site doesn't also toggle play/pause.
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
    scheduleIdle();
  }

  function onClick(e) {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onKey(e) {
    if (e.key === 'Escape' && on) {
      set(false);
      chrome.runtime.sendMessage({ type: 'vmx-exit' });
    }
  }

  // Double-click exits. Caught first and stopped, so the site doesn't also go fullscreen.
  function onDblClick(e) {
    if (!on) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    set(false);
    chrome.runtime.sendMessage({ type: 'vmx-exit' });
  }

  const listeners = [
    ['mousemove', onMouseMove], ['mousedown', onMouseDown], ['mouseup', onMouseUp],
    ['click', onClick], ['keydown', onKey], ['dblclick', onDblClick],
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
    if (video && tgt === video) { // bare video: add our timeline
      ui = ui || buildUI();
      root.appendChild(ui.host);
    }
    video?.addEventListener('seeked', pumpSeek);
    for (const [ev, fn] of listeners) window.addEventListener(ev, fn, true);
    onMouseMove({ target: null, clientX: null });
    on = true;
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
    if (ui) { hide(); ui.host.remove(); ui.heatKey = ''; }
    video?.removeEventListener('seeked', pumpSeek);
    drag = null; overBar = false; seekPending = null;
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

  window.__vmx = { set, probe, isOn: () => on };
})();
