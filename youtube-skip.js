// Skips sponsors and other marked parts everywhere on YouTube (normal page, theater, full screen,
// miniplayer, Shorts and the maximized view) and shows them in color on YouTube's own timeline.
// The marks come from SponsorBlock, through background.js.
(() => {
  if (window.__vmxSkip) return; // this copy already running in this page

  // Same categories as in maximize.js and background.js. The choice is shared with its SKIP menu.
  const SKIPS = {
    sponsor: { name: 'Sponsor', color: '#00d400' },
    selfpromo: { name: 'Self-promotion', color: '#ffe000' },
    interaction: { name: 'Subscribe reminder', color: '#d050ff' },
    intro: { name: 'Intro', color: '#00e0ff' },
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CSS = `
.box { position: absolute; right: 16px; bottom: 72px; padding: 10px 14px; border-radius: 10px;
  background: rgba(20,20,20,.92); color: #fff; font: 400 15px/1.3 system-ui, sans-serif; pointer-events: auto; }
.box[hidden] { display: none; }
.notice { display: flex; align-items: center; gap: 12px; }
button { padding: 5px 12px; border: 0; border-radius: 6px; background: #fff; color: #111; font: inherit; cursor: pointer; }
.head { margin-bottom: 4px; color: #bbb; }
label { display: flex; align-items: center; gap: 9px; padding: 5px 0; cursor: pointer; }
input { width: 18px; height: 18px; margin: 0; accent-color: #8b5cf6; }
i { width: 14px; height: 14px; border-radius: 3px; }
`;

  // False after the extension is reloaded: this copy is then cut off, and a new one takes over.
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const maximized = () => !!window.__vmx?.isOn();
  const fmt = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const el = (tag, cls, parent) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    parent?.append(e);
    return e;
  };

  // ---------- the marks of the current video ----------

  let skipOff = new Set();
  let id = null, segments = [], lastT = null, asking = 0;

  // The marks were made for one version of the video: ignore them if its length has changed.
  const active = video => segments.filter(s => !skipOff.has(s.category)
    && (!s.duration || Math.abs(s.duration - video.duration) < 2));

  // Which video is in the player? The address does not tell in the miniplayer.
  async function load() {
    if (!alive()) return;
    const mine = ++asking;
    const short = location.pathname.match(/^\/shorts\/([\w-]{11})/)?.[1];
    const now = short || await chrome.runtime.sendMessage({ type: 'vmx-video-id' });
    if (mine !== asking || !now || now === id) return;
    segments = [];
    if (Object.keys(SKIPS).every(c => skipOff.has(c))) { id = null; return; } // nothing to ask for
    id = now;
    const list = await chrome.runtime.sendMessage({ type: 'vmx-sponsors', id: now });
    if (id !== now) return;
    segments = list || [];
    lastT = null;
    draw();
  }
  const reload = () => load().catch(() => {});

  // ---------- skipping ----------

  const playerOf = v => (v?.localName === 'video' ? v.closest('#movie_player, #shorts-player') : null);

  function onTime(e) {
    const video = e.target, player = playerOf(video);
    if (!player || !alive()) return;
    if (video.seeking || player.classList.contains('ad-showing') || window.__vmx?.busy?.()) return;
    const t = video.currentTime;
    if (lastT != null && t < 2 && lastT > video.duration - 3) { // played again from the start
      for (const s of segments) s.done = false;
      lastT = null;
    }
    const prev = lastT;
    lastT = t;
    const list = active(video).sort((a, b) => a.start - b.start);
    for (const s of list) {
      // Only when playback runs into the start (or the marks have just arrived). Whoever seeks
      // into the middle, or goes back after a skip, wants to see it.
      const entered = prev == null || (prev <= s.start && t - prev < 3);
      if (s.done || !entered || t < s.start || t > s.end - 1) continue;
      // Parts can overlap or follow each other directly: skip them all at once.
      let end = s.end;
      s.done = true;
      for (const o of list) {
        if (o.start >= s.start && o.start <= end + 0.5) { o.done = true; end = Math.max(end, o.end); }
      }
      lastT = end;
      video.currentTime = Math.min(end, video.duration);
      const text = `${SKIPS[s.category].name} skipped (${fmt(end - t)})`;
      if (maximized()) window.__vmx.flash?.(text, true, 2500);
      else notice(player, text, () => { video.currentTime = s.start; });
      break;
    }
  }

  // ---------- on the page: colors on the timeline, notice, menu ----------

  let marks = null, marksKey = '', ui = null, button = null, noticeTimer = 0;

  function draw() {
    const player = document.getElementById('movie_player');
    const bar = player?.querySelector('.ytp-progress-bar');
    const video = player?.querySelector('video');
    if (!bar || !video) return;
    const d = video.duration;
    const list = player.classList.contains('ad-showing') || !(d > 0 && d < Infinity) ? [] : active(video);
    const key = [id, d, ...list.map(s => s.start + '-' + s.end)].join('|');
    if (marks?.parentElement === bar && key === marksKey) return;
    marksKey = key;
    if (marks?.parentElement !== bar) {
      document.getElementById('vmx-skip-marks')?.remove(); // may be from a dead copy
      marks = el('div');
      marks.id = 'vmx-skip-marks';
      marks.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:42;overflow:hidden';
      bar.append(marks);
    }
    marks.replaceChildren(...list.map(s => {
      const m = el('div');
      m.style.cssText = `position:absolute;top:0;bottom:0;min-width:3px;opacity:.85;background:${SKIPS[s.category].color};`
        + `left:${s.start / d * 100}%;width:${(Math.min(s.end, d) - s.start) / d * 100}%`;
      return m;
    }));
  }

  // The notice and the menu live in the player, so they also show in YouTube's full screen.
  function getUi(player) {
    if (ui?.host.parentElement === player) return ui;
    ui?.host.remove();
    document.getElementById('vmx-skip-ui')?.remove();
    const host = el('div');
    host.id = 'vmx-skip-ui';
    host.style.cssText = 'position:absolute;inset:0;z-index:70;pointer-events:none';
    // Clicks here are not for YouTube's player.
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown']) host.addEventListener(type, e => e.stopPropagation());
    const root = host.attachShadow({ mode: 'open' });
    el('style', '', root).textContent = CSS;
    const note = el('div', 'box notice', root), text = el('span', '', note), undo = el('button', '', note);
    undo.textContent = 'Undo';
    undo.tabIndex = -1;
    const menu = el('div', 'box menu', root);
    note.hidden = menu.hidden = true;
    el('div', 'head', menu).textContent = 'Skip automatically';
    const boxes = Object.entries(SKIPS).map(([cat, { name, color }]) => {
      const label = el('label', '', menu), box = el('input', '', label);
      box.type = 'checkbox';
      box.tabIndex = -1;
      box.addEventListener('change', () => {
        if (box.checked) skipOff.delete(cat); else skipOff.add(cat);
        if (alive()) chrome.storage.local.set({ skipOff: [...skipOff] }).catch(() => {});
        box.blur(); // so that the space key goes on controlling the video
      });
      el('i', '', label).style.background = color;
      label.append(name);
      return [cat, box];
    });
    player.append(host);
    return (ui = { host, note, text, undo, menu, boxes });
  }

  function notice(player, text, undo) {
    const u = getUi(player);
    u.text.textContent = text;
    u.undo.onclick = () => { u.note.hidden = true; undo(); };
    u.note.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { u.note.hidden = true; }, 5000);
  }

  const syncBoxes = () => ui?.boxes.forEach(([cat, box]) => { box.checked = !skipOff.has(cat); });

  function addButton() {
    const next = document.getElementById('vmx-yt-button') || document.querySelector('#movie_player .ytp-fullscreen-button');
    if (button?.isConnected || !next) return;
    document.getElementById('vmx-skip-button')?.remove(); // may be from a dead copy
    button = el('button', 'ytp-button');
    button.id = 'vmx-skip-button';
    button.title = 'Choose what is skipped (Video Max)';
    button.setAttribute('aria-label', button.title);
    button.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;align-self:center;vertical-align:top;padding:0;flex:none';
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 24, height: 24 })) svg.setAttribute(k, v);
    svg.style.display = 'block';
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M3 6l8 6-8 6zM11 6l8 6-8 6zM19 6h2v12h-2z');
    path.setAttribute('fill', '#fff');
    svg.append(path);
    button.append(svg);
    button.addEventListener('click', e => {
      e.stopPropagation();
      const player = button.closest('#movie_player');
      if (!player) return;
      const u = getUi(player);
      syncBoxes();
      u.note.hidden = true;
      u.menu.hidden = !u.menu.hidden;
      button.blur();
    });
    next.before(button);
  }

  // Same size as the fullscreen button, also after YouTube changes it (full screen, theater).
  function sizeButton() {
    const ref = document.querySelector('#movie_player .ytp-fullscreen-button');
    if (!button || !ref?.offsetWidth) return;
    button.style.width = ref.offsetWidth + 'px';
    button.style.height = ref.offsetHeight + 'px';
  }

  // A click anywhere else closes the menu.
  window.addEventListener('mousedown', e => {
    if (!ui || ui.menu.hidden || e.composedPath().some(n => n === ui.host || n === button)) return;
    ui.menu.hidden = true;
    window.__vmxMenuClick = e.timeStamp; // youtube-button.js: this click doesn't pause the video
  }, true);

  // ---------- start ----------

  // Media events do not bubble, but they can be caught on the way down: this also covers players
  // that YouTube makes later.
  document.addEventListener('timeupdate', onTime, true);
  document.addEventListener('loadedmetadata', e => { if (playerOf(e.target)) reload(); }, true);
  document.addEventListener('yt-navigate-finish', reload);

  const timer = setInterval(() => {
    if (!alive()) {
      clearInterval(timer);
      for (const e of [marks, ui?.host, button]) e?.remove();
      return;
    }
    addButton();
    sizeButton();
    draw();
  }, 1000);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.skipOff) return;
    skipOff = new Set(changes.skipOff.newValue || []);
    syncBoxes();
    draw();
    reload();
  });

  window.__vmxSkip = { alive };
  chrome.storage.local.get('skipOff').then(r => { skipOff = new Set(r.skipOff || []); }).catch(() => {}).then(reload);
})();
