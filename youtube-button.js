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

  function ensureButton() {
    const existing = document.getElementById(ID);
    if (existing) {
      if (existing.dataset.vmx === TOKEN) return;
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
  let down = null, clickTimer = 0, undo = null;
  const mainVideo = e => (e.target?.localName === 'video'
    && e.target.closest('#movie_player:not(.ytp-player-minimized):not(.ad-showing), #shorts-player:not(.ad-showing)') ? e.target : null);
  const toggle = v => { if (v.paused) v.play().catch(() => {}); else v.pause(); };

  window.addEventListener('mousedown', e => { down = { x: e.clientX, y: e.clientY, at: e.timeStamp }; }, true);
  window.addEventListener('click', e => {
    const v = mainVideo(e);
    if (!v || e.button !== 0 || !e.detail) return;
    // Not a plain click: a drag (scrubbing), or a long press (YouTube's 2x speed).
    if (down && (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || e.timeStamp - down.at > 400)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    clearTimeout(clickTimer);
    if (e.detail === 1) {
      undo = null;
      clickTimer = setTimeout(() => { toggle(v); undo = v; }, WAIT);
    } else if (undo) { // a slow double-click: the first click already had its effect
      toggle(undo);
      undo = null;
    }
  }, true);

  // YouTube changes pages without reloading, so keep checking that the button is there.
  ensureButton();
  new MutationObserver(ensureButton).observe(document.documentElement, { childList: true, subtree: true });
})();
