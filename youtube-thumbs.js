// Likes and the share of likes on the video thumbnails of YouTube's front page and search results.
// The numbers come from Return YouTube Dislike through the background script. Only thumbnails that
// are on the screen are asked for, and each video only once while the page is open.
(() => {
  window.__vmxThumbs?.stop(); // an older copy, left from before the extension was updated

  const THUMBS = 'ytd-thumbnail, yt-thumbnail-view-model';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const votes = new Map(); // video id -> { likes, dislikes }, or null = nothing to show
  const waiting = new Set();
  const MAX_WAITING = 6;
  let pauseUntil = 0;

  const short = n => n.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 });

  function makeBadge(id, { likes, dislikes }) {
    const box = document.createElement('div');
    box.className = 'vmx-votes';
    box.dataset.id = id;
    box.style.cssText = 'position:absolute;left:8px;top:8px;z-index:1;display:flex;align-items:center;gap:5px;padding:3px 7px;'
      + 'border-radius:5px;background:rgba(0,0,0,.8);color:#fff;font:500 13px/18px Roboto,system-ui,sans-serif;white-space:nowrap;pointer-events:none';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.style.cssText = 'width:14px;height:14px;fill:#fff';
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M8 10.5l4-8A2.5 2.5 0 0 1 14.5 5v4H20a2 2 0 0 1 2 2.3l-1.2 7.5a2 2 0 0 1-2 1.7H8zM2 10.5h4v10H2z');
    svg.append(p);
    const count = document.createElement('span');
    count.textContent = short(likes);
    const share = document.createElement('span');
    const ratio = likes / (likes + dislikes);
    share.textContent = Math.round(ratio * 100) + ' %';
    share.style.color = ratio >= 0.95 ? '#7ee787' : ratio >= 0.8 ? '#fff' : '#ffa657';
    box.append(svg, count, share);
    return box;
  }

  function ask(id) {
    if (votes.has(id) || waiting.has(id) || waiting.size >= MAX_WAITING || Date.now() < pauseUntil) return;
    waiting.add(id);
    chrome.runtime.sendMessage({ type: 'vmx-votes', id, polite: true }).then(r => {
      if (r?.wait) pauseUntil = Date.now() + r.wait;
      else votes.set(id, r?.likes + r?.dislikes > 0 ? r : null);
    }, () => votes.set(id, null)).finally(() => { waiting.delete(id); if (votes.has(id)) sweep(); });
  }

  // YouTube reuses its thumbnail elements for other videos, so look at them again and again.
  function sweep() {
    if (!chrome.runtime?.id) return stop(); // the extension was updated
    if (document.hidden || !['/', '/results'].includes(location.pathname)) return;
    if (document.documentElement.classList.contains('vmx-on')) return;
    for (const thumb of document.querySelectorAll(THUMBS)) {
      const r = thumb.getBoundingClientRect();
      if (r.width < 120 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const link = thumb.closest('a[href]') || thumb.querySelector('a[href]');
      // Videos only: no playlists, and no shorts (many, and too small).
      const id = thumb.closest('yt-collection-thumbnail-view-model') ? null
        : link?.getAttribute('href').match(/^\/watch\?(?:.*&)?v=([\w-]{11})/)?.[1];
      const old = thumb.querySelector(':scope > .vmx-votes');
      if (old && old.dataset.id === id) continue;
      old?.remove();
      if (!id) continue;
      const v = votes.get(id);
      if (v) thumb.append(makeBadge(id, v));
      else ask(id);
    }
  }

  const timer = setInterval(sweep, 700);
  function stop() {
    clearInterval(timer);
    document.querySelectorAll('.vmx-votes').forEach(b => b.remove());
  }
  window.__vmxThumbs = { stop };
})();
