// Toggles "video maximized" mode: fills the page with the video, then moves the tab into a
// popup window (no tabs, no toolbar, no bookmarks bar). Toggling again puts it back.

const key = tabId => 'tab' + tabId;

async function getState(tabId) {
  return (await chrome.storage.session.get(key(tabId)))[key(tabId)];
}

// Run in every frame of the tab (videos often sit in iframes). If some frame refuses,
// fall back to the top frame only.
async function runAll(tabId, what) {
  try {
    return await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, ...what });
  } catch {
    return chrome.scripting.executeScript({ target: { tabId }, ...what });
  }
}

// Maximize: ask every frame for its best video, then maximize in the frame with the best one
// (playing first, then biggest). That frame tells its parent frames to fill the window with it.
async function pageOn(tabId) {
  await runAll(tabId, { files: ['maximize.js'] });
  const probes = await runAll(tabId, { func: () => window.__vmx?.probe() ?? null });
  const best = probes.filter(p => p.result)
    .sort((a, b) => (b.result.playing - a.result.playing) || (b.result.area - a.result.area))[0];
  const [res] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [best ? best.frameId : 0] },
    func: () => window.__vmx.set(true),
  });
  return res?.result === true;
}

// Restore every frame.
async function pageOff(tabId) {
  await runAll(tabId, { func: () => window.__vmx?.set(false) });
}

function flashError(tabId) {
  chrome.action.setBadgeBackgroundColor({ color: '#d00', tabId });
  chrome.action.setBadgeText({ text: '!', tabId });
  setTimeout(() => chrome.action.setBadgeText({ text: '', tabId }), 2500);
}

const boundsOf = w => ({ left: w.left, top: w.top, width: w.width, height: w.height });

// Where a new window goes when the original one is gone: its old place, or if the popup was moved
// to another monitor, there (the old size in the middle of a full screen popup).
function homeBounds(popup, old) {
  const x = old.left + old.width / 2, y = old.top + old.height / 2;
  if (x >= popup.left && x < popup.left + popup.width && y >= popup.top && y < popup.top + popup.height) return old;
  if (popup.state === 'normal') return boundsOf(popup);
  const width = Math.min(old.width, popup.width), height = Math.min(old.height, popup.height);
  return { width, height, left: Math.round(popup.left + (popup.width - width) / 2), top: Math.round(popup.top + (popup.height - height) / 2) };
}

// Put a window on the monitor where the bounds are. A window fills the monitor it is on,
// so if the browser opened it on another one, move it first.
async function place(id, bounds, state) {
  if (state === 'normal') return chrome.windows.update(id, { state: 'normal', ...bounds });
  const w = await chrome.windows.get(id);
  const x = w.left + w.width / 2, y = w.top + w.height / 2;
  const there = x >= bounds.left && x < bounds.left + bounds.width && y >= bounds.top && y < bounds.top + bounds.height;
  if (!there) await chrome.windows.update(id, { state: 'normal', ...bounds });
  await chrome.windows.update(id, { state });
}

async function enter(tab) {
  let ok = false;
  try { ok = await pageOn(tab.id); } catch { /* e.g. brave:// or edge:// pages */ }
  if (!ok) return flashError(tab.id);

  const win = await chrome.windows.get(tab.windowId);
  await chrome.storage.session.set({
    [key(tab.id)]: { windowId: win.id, index: tab.index, wasMax: win.state === 'maximized', bounds: boundsOf(win) },
  });
  if (win.type !== 'normal') return; // already in a bare window

  // The video gets the whole screen (no title bar, no taskbar), on the monitor of the tab's own
  // window. Brave tends to open a popup where the last one was, so place() checks the monitor.
  const bounds = boundsOf(win);
  const popup = await chrome.windows.create({ tabId: tab.id, type: 'popup', focused: true, ...bounds });
  const fit = () => place(popup.id, bounds, 'fullscreen').catch(() => {});
  await fit();
  setTimeout(fit, 200); // once more after the window manager has settled
}

async function exit(tabId, st) {
  await chrome.storage.session.remove(key(tabId));
  try { await pageOff(tabId); } catch { /* page gone or reloaded */ }

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  const popup = await chrome.windows.get(tab.windowId).catch(() => null);
  if (!popup || popup.type === 'normal') return;

  const orig = await chrome.windows.get(st.windowId).catch(() => null);
  let dest = orig;
  try {
    if (!orig) throw new Error('original window closed');
    await chrome.tabs.move(tabId, { windowId: orig.id, index: st.index });
  } catch {
    // Original window is gone, or the browser refuses to move tabs out of a popup:
    // put the tab in a fresh normal window, then try to move it home from there.
    // (A window with only this tab closed when the tab left it.)
    const bounds = homeBounds(popup, st.bounds);
    const w = await chrome.windows.create({ tabId, type: 'normal', focused: true, ...bounds });
    dest = w;
    if (orig) {
      try { await chrome.tabs.move(tabId, { windowId: orig.id, index: st.index }); dest = orig; } catch { /* stay in w */ }
    }
    if (dest === w) await place(w.id, bounds, st.wasMax ? 'maximized' : 'normal').catch(() => {});
  }
  await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(dest.id, { focused: true });
}

async function toggle(tab) {
  if (!tab?.id) return;
  const st = await getState(tab.id);
  if (st) await exit(tab.id, st);
  else await enter(tab);
}

chrome.commands.onCommand.addListener((cmd, tab) => {
  if (cmd === 'toggle-maximize') toggle(tab);
});

chrome.action.onClicked.addListener(tab => toggle(tab));

// Esc / double-click inside a frame: that frame already restored itself. Restore the other
// frames too, and move the tab back.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'vmx-exit' || !sender.tab) return;
  const tabId = sender.tab.id;
  getState(tabId).then(st => (st ? exit(tabId, st) : pageOff(tabId)).catch(() => {}));
});

// The button in the YouTube player was clicked.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'vmx-toggle' && sender.tab) toggle(sender.tab);
});

// The timeline wants the video's preview thumbnails and chapters: read them from YouTube's player,
// which only scripts in the page's own world can reach.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-storyboard' || !sender.tab) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    func: () => {
      const player = document.getElementById('movie_player');
      const r = player?.getPlayerResponse?.() || window.ytInitialPlayerResponse;
      const id = r?.videoDetails?.videoId;
      // null = not known yet: this data can arrive later than the rest
      let chapters = null;
      const next = player?.getWatchNextResponse?.();
      if (id && next?.currentVideoEndpoint?.watchEndpoint?.videoId === id) {
        const maps = next.playerOverlays?.playerOverlayRenderer?.decoratedPlayerBarRenderer
          ?.decoratedPlayerBarRenderer?.playerBar?.multiMarkersPlayerBarRenderer?.markersMap || [];
        const list = maps.find(m => m.value?.chapters?.length)?.value.chapters || [];
        chapters = list.map(c => c.chapterRenderer).filter(Boolean).map(c => ({
          t: c.timeRangeStartMillis / 1000,
          title: c.title?.simpleText || c.title?.runs?.map(x => x.text).join('') || '',
        }));
      }
      return { id, chapters, spec: r?.storyboards?.playerStoryboardSpecRenderer?.spec };
    },
  }).then(([res]) => reply(res?.result ?? null), () => reply(null));
  return true; // the reply comes later
});

// The "most replayed" graph and the exact number of likes. YouTube no longer keeps this data where scripts can read it, so ask its
// own API for the video again, from the page itself.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-heat' || !sender.tab) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    args: [msg.id],
    func: async id => {
      const res = await fetch('/youtubei/v1/next?prettyPrint=false', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: window.ytcfg.get('INNERTUBE_CONTEXT'), videoId: id }),
      });
      const data = await res.json();
      const buttons = (data.contents?.twoColumnWatchNextResults?.results?.results?.contents || [])
        .flatMap(c => c.videoPrimaryInfoRenderer?.videoActions?.menuRenderer?.topLevelButtons || [])
        .map(b => b.segmentedLikeDislikeButtonViewModel).find(Boolean);
      const count = buttons?.likeCountEntity;
      const num = v => (v == null || v === '' || !isFinite(v) ? null : +v);
      let likes = count && { none: num(count.likeCountIfIndifferentNumber), like: num(count.likeCountIfLikedNumber), dislike: num(count.likeCountIfDislikedNumber) };
      if (likes?.none == null) {
        // Some videos have the number only in the text for screen readers ("... along with 1,234 other
        // people"), where the user's own like is counted in.
        const text = buttons?.likeButtonViewModel?.likeButtonViewModel?.toggleButtonViewModel?.toggleButtonViewModel
          ?.defaultButtonViewModel?.buttonViewModel?.accessibilityText;
        const n = parseInt((text || '').replace(/\D/g, ''), 10);
        likes = n > 0 ? { none: n - 1, like: n, dislike: n - 1 } : null;
      }
      const muts = data.frameworkUpdates?.entityBatchUpdate?.mutations || [];
      const list = muts.map(m => m.payload?.macroMarkersListEntity)
        .find(e => e?.externalVideoId === id && e.markersList?.markerType === 'MARKER_TYPE_HEATMAP');
      const heat = (list?.markersList.markers || []).map(m => ({
        t: m.startMillis / 1000, len: m.durationMillis / 1000, v: m.intensityScoreNormalized || 0 }));
      return { heat, likes };
    },
  }).then(([res]) => reply(res?.result ?? null), () => reply(null));
  return true; // the reply comes later
});

// Likes and dislikes of a video from Return YouTube Dislike (returnyoutubedislikeapi.com). YouTube
// keeps the number of dislikes to itself, so that one is an estimate. The service has to be told
// the video's id, but gets no cookies. Answers are kept until the browser closes.
// It allows 100 requests a minute: polite ones (thumbnails) stop before that and get { wait: ms }.
let asked = [], blockedUntil = 0;
async function getVotes(id, polite) {
  const name = 'votes' + id;
  const saved = (await chrome.storage.session.get(name))[name];
  if (saved) return saved;
  const now = Date.now();
  asked = asked.filter(t => now - t < 60000);
  if (polite && (now < blockedUntil || asked.length >= 80)) return { wait: Math.max(blockedUntil - now, 5000) };
  asked.push(now);
  const res = await fetch(`https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(id)}`,
    { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (res.status === 429) { blockedUntil = Date.now() + 60000; return { wait: 60000 }; }
  if (!res.ok) return null;
  const { likes, dislikes } = await res.json();
  if (!Number.isFinite(likes) || !Number.isFinite(dislikes)) return null;
  const votes = { likes, dislikes };
  chrome.storage.session.set({ [name]: votes }).catch(() => {});
  return votes;
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-votes' || !sender.tab) return;
  getVotes(msg.id, msg.polite).then(reply, () => reply(null));
  return true; // the reply comes later
});

// The user's playlists, and which of them have the video. With msg.edit ({ list, add }) the video is first
// added to a list or removed from it. Uses the same calls as YouTube's own Save menu, in the page,
// signed the way YouTube's page signs them. Replies { lists } or { error }.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-lists' || !sender.tab) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    args: [msg.id, msg.edit ?? null],
    func: async (id, edit) => {
      const cfg = k => window.ytcfg?.get(k);
      const cookie = name => document.cookie.split('; ').find(c => c.startsWith(name + '='))?.slice(name.length + 1);
      const secret = cookie('SAPISID') || cookie('__Secure-3PAPISID');
      if (!secret || cfg('LOGGED_IN') === false) return { error: 'Sign in to YouTube to use playlists' };
      const call = async (path, body) => {
        const time = Math.floor(Date.now() / 1000);
        const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${time} ${secret} ${location.origin}`));
        const headers = { 'Content-Type': 'application/json', 'X-Origin': location.origin, 'X-Goog-AuthUser': String(cfg('SESSION_INDEX') ?? 0),
          Authorization: `SAPISIDHASH ${time}_${[...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')}` };
        if (cfg('DELEGATED_SESSION_ID')) headers['X-Goog-PageId'] = cfg('DELEGATED_SESSION_ID'); // a brand channel
        const res = await fetch(`/youtubei/v1/${path}?prettyPrint=false`, { method: 'POST', headers,
          body: JSON.stringify({ context: cfg('INNERTUBE_CONTEXT'), ...body }) });
        if (!res.ok) throw new Error(`YouTube answered ${res.status}`);
        return res.json();
      };
      try {
        if (edit) {
          const r = await call('browse/edit_playlist', { playlistId: edit.list, actions: [edit.add
            ? { action: 'ACTION_ADD_VIDEO', addedVideoId: id } : { action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId: id }] });
          if (r.status !== 'STATUS_SUCCEEDED') return { error: 'YouTube did not change the playlist' };
          return { ok: true };
        }
        const data = await call('playlist/get_add_to_playlist', { videoIds: [id], excludeWatchLater: false });
        // The answer has an older and a newer form: look for both, wherever they are.
        const lists = [];
        const find = (o, key) => {
          if (!o || typeof o !== 'object') return undefined;
          if (typeof o[key] === 'string') return o[key];
          for (const k in o) { const v = find(o[k], key); if (v) return v; }
          return undefined;
        };
        const walk = o => {
          if (!o || typeof o !== 'object') return;
          const a = o.playlistAddToOptionRenderer, b = o.toggleableListItemViewModel;
          if (a) lists.push({ id: a.playlistId, title: a.title?.simpleText || a.title?.runs?.map(r => r.text).join('') || '', has: a.containsSelectedVideos === 'ALL' });
          else if (b) lists.push({ id: find(b, 'playlistId'), title: find(b.defaultListItem?.listItemViewModel?.title, 'content') || '', has: !!b.isToggled });
          else for (const k in o) walk(o[k]);
        };
        walk(data);
        const good = lists.filter((l, i) => l.id && l.title && lists.findIndex(m => m.id === l.id) === i);
        return good.length ? { lists: good } : { error: 'Could not read your playlists' };
      } catch (err) { return { error: String(err.message || err) }; }
    },
  }).then(([res]) => reply(res?.result ?? null), () => reply(null));
  return true; // the reply comes later
});

// Save a picture in the folder "Video Max" in the browser's download folder (the only place where an
// extension can save; a folder link can lead from there to Pictures, see README). Replies true once saved.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-save' || !sender.tab) return;
  (async () => {
    const id = await chrome.downloads.download({ url: msg.url, filename: 'Video Max/' + msg.name, conflictAction: 'uniquify', saveAs: false });
    for (let i = 0; i < 100; i++) {
      const [d] = await chrome.downloads.search({ id });
      if (d?.state !== 'in_progress') return d?.state === 'complete';
      await new Promise(r => setTimeout(r, 100));
    }
    return true; // still being written
  })().then(reply, () => reply(false));
  return true; // the reply comes later
});

// The address of the tab, for copying its link from a player that sits in a frame.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'vmx-page' && sender.tab) reply(sender.tab.url || '');
});

// Which video is in the player of the page (or the miniplayer)?
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-video-id' || !sender.tab) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    func: () => document.getElementById('movie_player')?.getPlayerResponse?.()?.videoDetails?.videoId ?? null,
  }).then(([res]) => reply(res?.result ?? null), () => reply(null));
  return true; // the reply comes later
});

// Sponsor parts of a video from SponsorBlock (sponsor.ajay.app). Only the first 4 characters of
// the video id's hash are sent: the answer covers many videos, and ours is picked out here, so the
// service is not told which video is being watched.
const SKIP_CATEGORIES = ['sponsor', 'selfpromo', 'interaction', 'intro'];
async function getSponsors(id) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
  const prefix = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 4);
  const res = await fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?${SKIP_CATEGORIES.map(c => 'category=' + c).join('&')}&actionType=skip`,
    { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) return [];
  const video = (await res.json()).find(v => v.videoID === id);
  return (video?.segments || []).map(s => ({ category: s.category, start: s.segment[0], end: s.segment[1], duration: s.videoDuration }));
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-sponsors' || !sender.tab) return;
  getSponsors(msg.id).then(reply, () => reply([]));
  return true; // the reply comes later
});

// Picture quality of YouTube's player. want.best: pick the best quality, once per video.
// Replies with the label of the current quality, and wait: true if it is too early to pick.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-quality' || !sender.tab) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    args: [msg.want ?? null],
    func: want => {
      const p = document.querySelector('video.vmx-target')?.closest('.html5-video-player')
        || document.getElementById(location.pathname.startsWith('/shorts/') ? 'shorts-player' : 'movie_player');
      if (!p?.getAvailableQualityData || !p.setPlaybackQualityRange) return { label: '', wait: true };
      const label = () => p.getPlaybackQualityLabel?.() || '';
      if (!want?.best) return { label: label() };
      const id = p.getPlayerResponse?.()?.videoDetails?.videoId;
      if (id && p.__vmxBest === id) return { label: label() };
      const lines = q => parseInt(q.qualityLabel, 10) || 0;
      const all = p.getAvailableQualityData().filter(q => q.isPlayable !== false && lines(q));
      if (!id || !all.length || p.classList.contains('ad-showing')) return { label: label(), wait: true };
      const most = Math.max(...all.map(lines));
      const same = all.filter(q => lines(q) === most);
      const best = same.find(q => /premium/i.test(q.qualityLabel)) || same[0];
      p.__vmxBest = id;
      p.setPlaybackQualityRange(best.quality, best.quality, best.formatId);
      return { label: label() };
    },
  }).then(([res]) => reply(res?.result ?? null), () => reply(null));
  return true; // the reply comes later
});

// Shape lock: give the popup window the size where the video fills it without black bars.
async function fitWindow(tabId, { ratio, lead, force, area }) {
  const tab = await chrome.tabs.get(tabId);
  let win = await chrome.windows.get(tab.windowId);
  if (win.type === 'normal' || !(ratio > 0)) return;
  if (win.state !== 'normal') {
    if (!force) return; // maximized or full screen by the user: leave it alone
    await chrome.windows.update(win.id, { state: 'normal' });
    await new Promise(r => setTimeout(r, 300));
    win = await chrome.windows.get(win.id);
  }
  const { width: tw, height: th } = await chrome.tabs.get(tabId);
  const fw = win.width - tw, fh = win.height - th; // borders and title bar
  let w = tw;
  if (lead === 'height') w = th * ratio;
  else if (lead === 'area') w = Math.sqrt(tw * th * ratio);
  else if (lead === 'picture') w = Math.min(tw, th * ratio);
  w = Math.min(w, area.width - fw, (area.height - fh) * ratio); // must fit on the screen
  const width = Math.round(w) + fw, height = Math.round(w / ratio) + fh;
  if (Math.abs(width - win.width) <= 2 && Math.abs(height - win.height) <= 2) return;
  const inside = (pos, size, start, room) => Math.round(Math.max(start, Math.min(pos, start + room - size)));
  await chrome.windows.update(win.id, { width, height,
    left: inside(win.left, width, area.left, area.width), top: inside(win.top, height, area.top, area.height) });
}
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'vmx-fit' && sender.tab) fitWindow(sender.tab.id, msg).catch(() => {});
});

// The volume slider: read (and first set, if asked) the volume of YouTube's player.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-volume' || !sender.tab) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    args: [msg.want ?? null],
    func: want => {
      const p = document.querySelector('video.vmx-target')?.closest('.html5-video-player');
      if (!p?.setVolume || !p.getVolume) return null;
      if (want?.volume != null) p.setVolume(want.volume);
      if (want) want.muted ? p.mute() : p.unMute();
      return { volume: p.getVolume(), muted: p.isMuted() };
    },
  }).then(([res]) => reply(res?.result ?? null), () => reply(null));
  return true; // the reply comes later
});

// Is there a newer version? The extension is installed from a folder, so the browser doesn't update it.
// Reads the version number in the GitHub repo at most every 6 hours; nothing about the user is sent.
// Replies { latest, current, ready }, where ready = the new files are in the folder already and
// only a restart of the extension is missing. null = nothing to tell.
const REPO = 'CommandoJohn/video-maximizer';
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
async function readVersion(url) {
  const res = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  const v = res.ok ? (await res.json()).version : '';
  return /^\d+(\.\d+){0,3}$/.test(v) ? v : '';
}
async function findUpdate() {
  const current = chrome.runtime.getManifest().version, now = Date.now();
  let { update = {} } = await chrome.storage.local.get('update');
  const quiet = name => update.later === name && now < update.until;
  const inFolder = await readVersion(chrome.runtime.getURL('manifest.json')).catch(() => '');
  if (inFolder && newer(inFolder, current)) return quiet('restart ' + inFolder) ? null : { latest: inFolder, current, ready: true };
  if (!(now - update.at < 6 * 3600e3)) {
    const latest = await readVersion(`https://raw.githubusercontent.com/${REPO}/main/manifest.json`).catch(() => '');
    update = { ...update, at: now, latest: latest || update.latest };
    await chrome.storage.local.set({ update });
  }
  if (!update.latest || !newer(update.latest, current)) return null;
  if (quiet(update.latest)) return null;
  return { latest: update.latest, current, ready: false };
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-update' || !sender.tab) return;
  (async () => {
    if (msg.restart) return chrome.runtime.reload();
    if (msg.install) { // update.js does the work
      await chrome.tabs.create({ url: `update.html?tab=${sender.tab.id}`, index: sender.tab.index + 1, windowId: sender.tab.windowId });
      return null;
    }
    if (msg.later) { // quiet about this version for a week
      const { update = {} } = await chrome.storage.local.get('update');
      await chrome.storage.local.set({ update: { ...update, later: msg.later, until: Date.now() + 7 * 24 * 3600e3 } });
      return null;
    }
    return findUpdate();
  })().then(r => reply(r ?? null), () => reply(null));
  return true; // the reply comes later
});

// On install / reload, add the button to YouTube tabs that are already open
// (the browser only injects content scripts into pages loaded after this).
chrome.runtime.onInstalled.addListener(async () => {
  // Just updated by update.js: back to the YouTube tab the update was started from, with a fresh page.
  const { updatedFrom } = await chrome.storage.local.get('updatedFrom');
  if (updatedFrom) {
    await chrome.storage.local.remove('updatedFrom');
    await chrome.tabs.update(updatedFrom, { active: true }).then(() => chrome.tabs.reload(updatedFrom)).catch(() => {});
  }
  const tabs = await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://m.youtube.com/*'] });
  for (const t of tabs) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['youtube-button.js', 'youtube-skip.js', 'youtube-quality.js', 'youtube-thumbs.js', 'youtube-update.js'] }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(key(tabId)));
