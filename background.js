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

async function enter(tab) {
  let ok = false;
  try { ok = await pageOn(tab.id); } catch { /* e.g. brave:// or edge:// pages */ }
  if (!ok) return flashError(tab.id);

  const win = await chrome.windows.get(tab.windowId);
  await chrome.storage.session.set({
    [key(tab.id)]: { windowId: win.id, index: tab.index, wasMax: win.state === 'maximized' },
  });
  if (win.type !== 'normal') return; // already in a bare window

  // Size the popup from the YouTube tab's own window. Brave tends to reuse the size of the
  // last popup (or another window), so set the bounds again after creating it.
  const bounds = { left: win.left, top: win.top, width: win.width, height: win.height };
  const popup = await chrome.windows.create({ tabId: tab.id, type: 'popup', focused: true, ...bounds });
  const fit = () => chrome.windows.update(popup.id,
    win.state === 'maximized' ? { state: 'maximized' } : { state: 'normal', ...bounds }).catch(() => {});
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
    const bounds = st.wasMax ? { state: 'maximized' }
      : { left: popup.left, top: popup.top, width: popup.width, height: popup.height };
    const w = await chrome.windows.create({ tabId, type: 'normal', focused: true, ...bounds });
    dest = w;
    if (orig) {
      try { await chrome.tabs.move(tabId, { windowId: orig.id, index: st.index }); dest = orig; } catch { /* stay in w */ }
    }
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

// The "most replayed" graph. YouTube no longer keeps this data where scripts can read it, so ask its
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
      const muts = (await res.json()).frameworkUpdates?.entityBatchUpdate?.mutations || [];
      const list = muts.map(m => m.payload?.macroMarkersListEntity)
        .find(e => e?.externalVideoId === id && e.markersList?.markerType === 'MARKER_TYPE_HEATMAP');
      return (list?.markersList.markers || []).map(m => ({
        t: m.startMillis / 1000, len: m.durationMillis / 1000, v: m.intensityScoreNormalized || 0 }));
    },
  }).then(([res]) => reply(res?.result ?? []), () => reply([]));
  return true; // the reply comes later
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

// Picture quality of YouTube's player. want.lines: pick the smallest quality that has at least that
// many lines (the best one if none has). want.restore: put back what was set before.
// Replies with the label of the current quality.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'vmx-quality' || !sender.tab) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    args: [msg.want ?? null],
    func: want => {
      const p = document.querySelector('video.vmx-target')?.closest('.html5-video-player') || document.getElementById('movie_player');
      if (!p?.getAvailableQualityData || !p.setPlaybackQualityRange) return null;
      if (want?.restore) {
        if (p.__vmxQuality) p.setPlaybackQualityRange(p.__vmxQuality, p.__vmxQuality);
        delete p.__vmxQuality;
        return null;
      }
      const label = () => p.getPlaybackQualityLabel?.() || '';
      if (!want?.lines) return label();
      const lines = q => parseInt(q.qualityLabel, 10) || 0;
      const all = p.getAvailableQualityData().filter(q => q.isPlayable !== false && lines(q));
      if (!all.length) return label();
      const enough = all.map(lines).filter(n => n >= want.lines * 0.9);
      const pick = enough.length ? Math.min(...enough) : Math.max(...all.map(lines));
      const same = all.filter(q => lines(q) === pick);
      const best = same.find(q => /premium/i.test(q.qualityLabel)) || same[0];
      p.__vmxQuality ??= p.getPreferredQuality?.() || 'auto';
      if (label() !== best.qualityLabel) p.setPlaybackQualityRange(best.quality, best.quality, best.formatId);
      return label();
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

// On install / reload, add the button to YouTube tabs that are already open
// (the browser only injects content scripts into pages loaded after this).
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://m.youtube.com/*'] });
  for (const t of tabs) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['youtube-button.js', 'youtube-skip.js'] }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(key(tabId)));
