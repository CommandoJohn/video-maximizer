// Injected into the page. Makes the biggest video fill the whole window and hides everything else.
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
  object-fit: contain !important; background: #000 !important; z-index: 2147483647 !important;
}
html.vmx-on.vmx-idle, html.vmx-on.vmx-idle * { cursor: none !important; }
`;

  let on = false, target = null, styleEl = null, idleTimer = null;

  const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height; };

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

  function onMouseMove() {
    document.documentElement.classList.remove('vmx-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.documentElement.classList.add('vmx-idle'), 2000);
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

  function set(want) {
    if (want === on) return true;
    const root = document.documentElement;
    if (want) {
      target = findTarget();
      if (!target) return false;
      if (!styleEl) { styleEl = document.createElement('style'); styleEl.textContent = CSS; }
      (document.head || root).appendChild(styleEl);
      for (let el = target.parentElement; el && el !== root; el = el.parentElement) el.classList.add('vmx-anc');
      target.classList.add('vmx-target');
      root.classList.add('vmx-on');
      window.addEventListener('mousemove', onMouseMove, true);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('dblclick', onDblClick, true);
      onMouseMove();
    } else {
      root.classList.remove('vmx-on', 'vmx-idle');
      document.querySelectorAll('.vmx-anc').forEach(el => el.classList.remove('vmx-anc'));
      target?.classList.remove('vmx-target');
      styleEl?.remove();
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('dblclick', onDblClick, true);
      clearTimeout(idleTimer);
      target = null;
    }
    on = want;
    window.dispatchEvent(new Event('resize')); // let the site's player re-layout
    return true;
  }

  window.__vmx = { set, isOn: () => on };
})();
