// Plays every YouTube video in its best quality ("Premium" when the account has it), until the
// user picks a quality in YouTube's own menu: after that the choice is left alone in this tab
// until the page is reloaded.
(() => {
  if (window.__vmxQuality) return; // this copy already running in this page

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  let byUser = false, timer = 0, asking = 0;

  async function best(tries = 0) {
    clearTimeout(timer);
    if (byUser || !alive()) return;
    const mine = ++asking;
    const r = await chrome.runtime.sendMessage({ type: 'vmx-quality', want: { best: true } }).catch(() => null);
    // The list of qualities can arrive a bit later than the video.
    if (r?.wait && mine === asking && tries < 20) timer = setTimeout(() => best(tries + 1), 300);
  }

  // Media events do not bubble, but they can be caught on the way down.
  document.addEventListener('loadedmetadata', e => {
    if (e.target?.closest?.('#movie_player, #shorts-player')) best();
  }, true);
  document.addEventListener('yt-navigate-finish', () => best());

  // The user picked a quality (any row of the quality list, "Auto" too).
  const picked = e => {
    if (e.isTrusted && e.target?.closest?.('.ytp-quality-menu .ytp-menuitem')) byUser = true;
  };
  window.addEventListener('click', picked, true);
  window.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') picked(e); }, true);

  window.__vmxQuality = { alive };
  best();
})();
