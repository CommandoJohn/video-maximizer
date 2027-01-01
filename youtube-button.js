// Adds a "maximize video" button to the YouTube player controls, next to the fullscreen button.
(() => {
  const ID = 'vmx-yt-button';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // After the extension is reloaded, the old copy of this script is cut off from the extension
  // but its button stays on the page and does nothing. Each copy marks its own button, so a
  // new copy can spot a dead one and replace it.
  const TOKEN = Math.random().toString(36).slice(2);
  if (window.__vmxButtonLoaded) return; // this copy already running in this page
  window.__vmxButtonLoaded = true;

  function makeButton() {
    const btn = document.createElement('button');
    btn.id = ID;
    btn.className = 'ytp-button';
    btn.title = 'Maximize video in window (Alt+Shift+V)';
    btn.setAttribute('aria-label', btn.title);

    // Built with DOM calls, not innerHTML: YouTube blocks innerHTML strings (Trusted Types).
    Object.assign(btn.style, {
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      alignSelf: 'center', verticalAlign: 'top', padding: '0', flex: 'none',
    });

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '24');
    svg.setAttribute('height', '24');
    svg.style.display = 'block';
    // A window frame with a filled screen inside it.
    const frame = document.createElementNS(SVG_NS, 'path');
    frame.setAttribute('d', 'M3 5h18v14H3z');
    frame.setAttribute('fill', 'none');
    frame.setAttribute('stroke', '#fff');
    frame.setAttribute('stroke-width', '2');
    const screen = document.createElementNS(SVG_NS, 'path');
    screen.setAttribute('d', 'M6 8h12v8H6z');
    screen.setAttribute('fill', '#fff');
    svg.append(frame, screen);
    btn.append(svg);

    btn.dataset.vmx = TOKEN;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      try {
        chrome.runtime.sendMessage({ type: 'vmx-toggle' }).catch(err =>
          console.warn('[Video Max] button message failed:', err));
      } catch (err) {
        // Extension was reloaded: this button is dead. Remove it; reload the page to get a new one.
        console.warn('[Video Max] extension was reloaded, reload the page:', err);
        btn.remove();
      }
    });
    return btn;
  }

  // After a reload of the extension the old copy must leave the button to the new one: if both keep
  // putting back their own, the page freezes. Copies up to 1.24.0 don't give in, so give up after a few tries.
  let observer = null, replaced = 0;
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  function ensureButton() {
    if (!alive()) return observer?.disconnect();
    const existing = document.getElementById(ID);
    if (existing) {
      if (existing.dataset.vmx === TOKEN || replaced >= 3) return;
      replaced++;
      existing.remove(); // a dead button from before the extension was reloaded
    }
    const fullscreen = document.querySelector('.ytp-fullscreen-button');
    const controls = document.querySelector('.ytp-right-controls') || document.querySelector('.ytp-chrome-controls');
    if (!fullscreen && !controls) return;

    const btn = makeButton();
    try {
      // Put it right before the fullscreen button, in whatever box that button lives in.
      if (fullscreen?.parentElement) fullscreen.parentElement.insertBefore(btn, fullscreen);
      else controls.appendChild(btn);
    } catch (err) {
      console.warn('[Video Max] could not add button:', err);
      return;
    }
    // Match the fullscreen button's size exactly so it lines up with the others.
    const matchSize = () => {
      const ref = fullscreen || btn.previousElementSibling;
      const w = ref?.offsetWidth, h = ref?.offsetHeight;
      if (w && h) { btn.style.width = w + 'px'; btn.style.height = h + 'px'; }
    };
    requestAnimationFrame(matchSize);
    window.addEventListener('resize', matchSize);
    console.info('[Video Max] button added');
  }

  // Double-click on the video maximizes it instead of YouTube's own fullscreen.
  // Caught first (capture phase on window) and stopped, so YouTube never sees it.
  window.addEventListener('dblclick', e => {
    if (mainVideo(e) && sideOf(e)) { // near an edge: the click handler below jumps instead
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (window.__vmx?.isOn()) return;          // already maximized: maximize.js restores
    if (document.fullscreenElement) return;    // in YouTube fullscreen: let it exit as usual
    const player = e.target?.closest?.('#movie_player, .html5-video-player');
    if (!player) return;
    if (e.target.closest('.ytp-chrome-bottom, .ytp-chrome-top, .ytp-ce-element, .ytp-popup')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    try {
      chrome.runtime.sendMessage({ type: 'vmx-toggle' }).catch(err =>
        console.warn('[Video Max] double-click message failed:', err));
    } catch (err) {
      console.warn('[Video Max] extension was reloaded, reload the page:', err);
    }
  }, true);

  // A double-click is also two clicks, and YouTube pauses / plays on the first one. So clicks on
  // the picture are handled here (maximized or not): wait a moment, and do nothing if a second
  // click follows.
  const WAIT = 250;
  const SLOP = 10; // the mouse may move this much (px) during a click
  let down = null, clickTimer = 0, undo = null;
  const mainVideo = e => (e.target?.localName === 'video'
    && e.target.closest('#movie_player:not(.ytp-player-minimized):not(.ad-showing), #shorts-player:not(.ad-showing)') ? e.target : null);
  const toggle = v => { if (v.paused) v.play().catch(() => {}); else v.pause(); };

  // Double-click near the left / right edge jumps 5 s, and each further quick click 5 s more.
  // The area has a curved inner side, like in YouTube's phone app, and it is drawn exactly where
  // clicks count: faintly as long as the mouse is on it, brighter on a jump.
  const JUMP = 5;
  const ZONE = 0.22, CURVE = 0.3; // width of the area (share of the picture), and how much of that is curve
  const sideOf = e => {
    const r = e.target.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const w = ZONE * (1 - CURVE + CURVE * Math.sqrt(Math.max(0, 1 - (2 * y - 1) ** 2)));
    return x < w ? -1 : x > 1 - w ? 1 : 0;
  };

  let zone = null, zoneTimer = 0, busyUntil = 0, total = 0;
  function makeZone() {
    const box = document.createElement('div');
    box.id = 'vmx-jump';
    const arrows = document.createElementNS(SVG_NS, 'svg');
    arrows.setAttribute('viewBox', '0 0 48 20');
    arrows.style.cssText = 'display:block;width:54px;height:22px;fill:#fff';
    for (const x of [2, 17, 32]) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', `M${x} 2l14 8-14 8z`);
      arrows.append(p);
    }
    const text = document.createElement('div');
    box.append(arrows, text);
    return { box, arrows, text };
  }

  function showZone(v, side, label, strong) {
    zone ??= makeZone();
    const { box, arrows, text } = zone;
    const max = window.__vmx?.isOn();
    // Inside the player, so that YouTube's controls stay on top; maximized, everything in the
    // player is hidden, so on the page itself.
    const parent = max ? document.documentElement : v.closest('.html5-video-player') || document.documentElement;
    if (box.parentElement !== parent) parent.append(box);
    const r = v.getBoundingClientRect(), fixed = parent === document.documentElement;
    const p = fixed ? { left: 0, top: 0 } : parent.getBoundingClientRect();
    const w = r.width * ZONE, curve = `${CURVE * 100}% 50%`;
    box.style.cssText = `position:${fixed ? 'fixed' : 'absolute'};z-index:${fixed ? 2147483646 : 20};pointer-events:none;box-sizing:border-box;`
      + `left:${r.left - p.left + (side < 0 ? 0 : r.width - w)}px;top:${r.top - p.top}px;width:${w}px;height:${r.height}px;`
      + 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;'
      + `border-${side < 0 ? 'top-right' : 'top-left'}-radius:${curve};border-${side < 0 ? 'bottom-right' : 'bottom-left'}-radius:${curve};`
      + `border-${side < 0 ? 'right' : 'left'}:2px solid rgba(255,255,255,${strong ? 0.6 : 0.35});`
      + `background:${strong ? 'rgba(130,130,130,.45)' : 'rgba(60,60,60,.22)'};`
      + `color:#fff;font:500 ${strong ? 24 : 18}px/1.2 system-ui,sans-serif;text-shadow:0 0 5px #000;opacity:1;transition:opacity .12s`;
    arrows.style.transform = side < 0 ? 'scaleX(-1)' : '';
    arrows.style.filter = 'drop-shadow(0 0 3px rgba(0,0,0,.8))';
    text.textContent = label;
    text.style.opacity = arrows.style.opacity = strong ? 1 : 0.7;
    clearTimeout(zoneTimer);
    // After a jump back to the faint look, if the mouse is still there.
    if (strong) zoneTimer = setTimeout(() => (hinted ? showHint(v) : hideZone()), 350);
  }
  function hideZone() {
    clearTimeout(zoneTimer);
    if (zone) zone.box.style.opacity = '0';
  }

  let hinted = 0; // the side where the mouse is now
  const showHint = v => showZone(v, hinted, `${hinted < 0 ? '\u2212' : '+'}${JUMP} s`, false);
  function dropHint() {
    hinted = 0;
    hideZone();
  }

  function jump(v, side, first) {
    hinted = side;

    // Just before the end and paused, so that YouTube doesn't start the next video.
    const end = isFinite(v.duration) ? Math.max(0, v.duration - 0.3) : Infinity;
    if (v.currentTime + side * JUMP >= end) v.pause();
    v.currentTime = Math.max(0, Math.min(v.currentTime + side * JUMP, end));
    total = first ? JUMP : total + JUMP;
    busyUntil = performance.now() + 350;
    showZone(v, side, `${side < 0 ? '\u2212' : '+'}${total} s`, true);
    // The arrows light up one after another, in the direction of the jump.
    [...zone.arrows.children].forEach((p, i) => p.animate([{ opacity: 0.25 }, { opacity: 1 }],
      { duration: 120, delay: i * 70, fill: 'backwards' }));
  }

  window.addEventListener('mousemove', e => {
    const v = !e.buttons && mainVideo(e), side = v ? sideOf(e) : 0;
    if (side === hinted) return;
    hinted = side;
    if (performance.now() < busyUntil) return; // a jump is being shown, its timer does the rest
    if (side) showHint(v);
    else hideZone();
  }, { capture: true, passive: true });
  // The mouse left the window, or the picture changes place or size: gone until the mouse moves again.
  document.documentElement.addEventListener('mouseleave', dropHint);
  window.addEventListener('resize', dropHint);
  window.addEventListener('wheel', () => { if (hinted && window.__vmx?.isOn()) dropHint(); }, { capture: true, passive: true });

  window.addEventListener('mousedown', e => { down = { x: e.clientX, y: e.clientY, at: e.timeStamp }; }, true);
  window.addEventListener('click', e => {
    const v = mainVideo(e);
    if (!v || e.button !== 0 || !e.detail) return;
    // Not a plain click: a drag (scrubbing), or a long press (YouTube's 2x speed).
    if (down && (Math.hypot(e.clientX - down.x, e.clientY - down.y) > SLOP || e.timeStamp - down.at > 400)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    clearTimeout(clickTimer);
    if (down && window.__vmxMenuClick === down.at) return; // this click only closed a menu
    const side = sideOf(e);
    if (side) return edgeClick(e, v, side);
    edge = null;
    if (e.detail === 1) {
      undo = null;
      clickTimer = setTimeout(() => { toggle(v); undo = v; }, WAIT);
      return;
    }
    if (undo) { // a slow double-click: the first click already had its effect
      toggle(undo);
      undo = null;
    }
  }, true);

  // On the jump areas double-clicks are counted here: the browser sees two single clicks if the mouse
  // moves a little between them, and the video would pause. Right after a jump one click is enough.
  const EDGE_WAIT = 500, CHAIN = 800;
  let edge = null; // the latest click there: { side, at, jumped }
  function edgeClick(e, v, side) {
    const gap = edge?.side === side ? e.timeStamp - edge.at : Infinity;
    const more = edge?.jumped && gap < CHAIN;
    if (more || gap < EDGE_WAIT || e.detail === 2) {
      if (undo) toggle(undo); // a very slow double-click: the first click already had its effect
      undo = null;
      edge = { side, at: e.timeStamp, jumped: true };
      return jump(v, side, !more);
    }
    edge = { side, at: e.timeStamp, jumped: false };
    undo = null;
    clickTimer = setTimeout(() => { toggle(v); undo = v; }, EDGE_WAIT);
  }

  // YouTube changes pages without reloading, so keep checking that the button is there.
  ensureButton();
  observer = new MutationObserver(ensureButton);
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
