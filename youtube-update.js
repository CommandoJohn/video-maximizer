// A small notice on YouTube when a newer Video Max is out. background.js does the checking.
(() => {
  if (window !== window.top || window.__vmxUpdate) return;
  window.__vmxUpdate = true;
  const ID = 'vmx-update';
  document.getElementById(ID)?.remove(); // left by the copy from before the extension was reloaded
  let host = null;

  // null also when the extension was reloaded and this copy is cut off from it
  async function ask(msg) {
    try { return await chrome.runtime.sendMessage({ type: 'vmx-update', ...msg }); } catch { return null; }
  }

  async function check() {
    const r = await ask();
    host?.remove();
    host = null;
    if (!r?.latest) return;
    host = document.createElement('div');
    host.id = ID;
    host.style.cssText = 'all: initial; position: fixed; top: 68px; right: 20px; z-index: 2147483000; color: #fff; font: 500 16px/1.35 system-ui, sans-serif;';
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
.box { max-width: 340px; padding: 14px 16px; border-radius: 12px; background: #1c1526; border: 1px solid #8b5cf6; box-shadow: 0 4px 20px rgba(0,0,0,.5); }
.row { display: flex; gap: 8px; margin-top: 12px; }
button { all: unset; padding: 9px 16px; border-radius: 8px; cursor: pointer; background: rgba(255,255,255,.14); }
button:hover, button:focus-visible { outline: 2px solid #fff; }
.main { background: #7c3aed; }`;
    const box = document.createElement('div'), row = document.createElement('div');
    box.className = 'box';
    row.className = 'row';
    box.setAttribute('role', 'status');
    box.append(r.ready ? `Video Max ${r.latest} is downloaded. Restart it to start using it. This page reloads.`
      : `Video Max ${r.latest} is available. You have ${r.current}.`, row);
    const button = (text, fn, cls = '') => {
      const b = document.createElement('button');
      b.textContent = text;
      b.className = cls;
      b.tabIndex = 0;
      b.setAttribute('role', 'button');
      b.addEventListener('click', fn);
      row.append(b);
    };
    if (r.ready) button('Restart now', () => { ask({ restart: true }); setTimeout(() => location.reload(), 2000); }, 'main');
    else button('Get the update', () => window.open(r.page, '_blank', 'noopener'), 'main');
    button('Later', () => { ask({ later: (r.ready ? 'restart ' : '') + r.latest }); host?.remove(); host = null; });
    root.append(style, box);
    document.documentElement.append(host);
  }

  check();
  document.addEventListener('yt-navigate-finish', check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); // back from downloading it
})();
