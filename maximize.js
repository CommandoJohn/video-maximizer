// Injected into the page. Makes the biggest video fill the whole window and hides everything else.
// Adds a timeline overlay (with YouTube's "most replayed" heat map) that shows on mouse move,
// and drag-to-scrub: hold the left mouse button on the video and move left / right.
(() => {
  if (window.__vmx) return;

  const CSS = `
html.vmx-on, html.vmx-on body { overflow: hidden !important; background: #000 !important; }
html.vmx-on body * { visibility: hidden !important; }
html.vmx-on .vmx-anc {
  transform: none !important; filter: none !important; perspective: none !important;
  contain: none !important; will-change: auto !important; backdrop-filter: none !important;
}
html.vmx-on .vmx-target {
  visibility: visible !important; position: fixed !important; inset: 0 !important;
  width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important;
  margin: 0 !important; padding: 0 !important; border: 0 !important; transform: none !important;
  object-fit: contain !important; background: #000 !important; z-index: 2147483646 !important;
}
html.vmx-on.vmx-idle, html.vmx-on.vmx-idle * { cursor: none !important; }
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

  let on = false, target = null, video = null, styleEl = null, idleTimer = null;
  let ui = null, rafId = 0, shown = false, overBar = false, drag = null, suppressClick = false;

  const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function findTarget() {
    const videos = [...document.querySelectorAll('video')].filter(v => area(v) > 0);
    if (videos.length) {
      const playing = videos.filter(v => !v.paused && v.readyState > 0);
      const pool = playing.length ? playing : videos;
      return pool.sort((a, b) => area(b) - area(a))[0];
    }
    // No video in this page: fall back to the biggest embedded frame (e.g. an embedded YouTube player).
    const frames = [...document.querySelectorAll('iframe')].filter(f => area(f) > 200 * 100);
    return frames.sort((a, b) => area(b) - area(a))[0] || null;
  }

  function fmt(s) {
    if (!isFinite(s)) return '0:00';
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  }

  // ---------- overlay ----------

  function el(tag, cls, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    parent?.append(e);
    return e;
  }

  function buildUI() {
    const host = document.createElement('div');
    // Lives directly under <html>, so the "hide everything in body" rule doesn't touch it.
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
    const scrubbing = drag && (drag.moved || drag.mode === 'bar');
    const t = scrubbing ? drag.t : video.currentTime;
    const f = d ? clamp(t / d, 0, 1) : 0;
    ui.played.style.width = f * 100 + '%';
    ui.head.style.left = f * 100 + '%';
    let bufEnd = 0;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= video.currentTime + 1) bufEnd = Math.max(bufEnd, video.buffered.end(i));
    }
    ui.buf.style.width = (d ? clamp(bufEnd / d, 0, 1) : 0) * 100 + '%';
    ui.time.textContent = `${fmt(t)} / ${fmt(d)}`;

    if (scrubbing) {
      ui.tip.style.display = 'block';
      ui.tip.style.left = f * 100 + '%';
      ui.tip.textContent = fmt(t);
    } else if (overBar && !drag && ui.hoverX != null) {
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
    if (drag.mode === 'bar') {
      drag.moved = true;
      drag.t = barFraction(e.clientX) * d;
    } else {
      const dx = e.clientX - drag.startX;
      if (!drag.moved && Math.abs(dx) < 6) return; // a plain click, not a drag (yet)
      if (!drag.moved) { drag.moved = true; if (drag.wasPlaying) video.pause(); }
      // Dragging across the whole window width = the whole video.
      drag.t = clamp(drag.startT + (dx / window.innerWidth) * d, 0, d);
    }
    seekSoon(drag.t);
  }

  function onMouseDown(e) {
    if (e.button !== 0 || !video || !isFinite(video.duration)) return;
    const onBar = ui && e.target === ui.host;
    if (!onBar && e.target !== video) return;
    e.preventDefault();
    if (onBar) e.stopPropagation();
    drag = { mode: onBar ? 'bar' : 'video', startX: e.clientX, startT: video.currentTime,
      t: video.currentTime, wasPlaying: !video.paused, moved: false };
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
      // Swallow the click that follows, so YouTube doesn't also toggle play/pause.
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

  // Double-click exits. Caught first and stopped, so YouTube doesn't also go fullscreen.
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

  function set(want) {
    if (want === on) return true;
    const root = document.documentElement;
    if (want) {
      target = findTarget();
      if (!target) return false;
      video = target instanceof HTMLVideoElement ? target : null;
      if (!styleEl) { styleEl = document.createElement('style'); styleEl.textContent = CSS; }
      (document.head || root).appendChild(styleEl);
      for (let el = target.parentElement; el && el !== root; el = el.parentElement) el.classList.add('vmx-anc');
      target.classList.add('vmx-target');
      root.classList.add('vmx-on');
      if (video) {
        ui = ui || buildUI();
        root.appendChild(ui.host);
        video.addEventListener('seeked', pumpSeek);
      }
      for (const [ev, fn] of listeners) window.addEventListener(ev, fn, true);
      onMouseMove({ target: null, clientX: null });
    } else {
      root.classList.remove('vmx-on', 'vmx-idle');
      document.querySelectorAll('.vmx-anc').forEach(el => el.classList.remove('vmx-anc'));
      target?.classList.remove('vmx-target');
      styleEl?.remove();
      for (const [ev, fn] of listeners) window.removeEventListener(ev, fn, true);
      clearTimeout(idleTimer);
      cancelAnimationFrame(rafId); rafId = 0;
      if (ui) { hide(); ui.host.remove(); ui.heatKey = ''; }
      video?.removeEventListener('seeked', pumpSeek);
      drag = null; overBar = false; seekPending = null;
      target = null; video = null;
    }
    on = want;
    window.dispatchEvent(new Event('resize')); // let the site's player re-layout
    return true;
  }

  window.__vmx = { set, isOn: () => on };
})();
