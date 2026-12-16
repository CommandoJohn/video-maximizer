// Toggles "video maximized" mode: fills the page with the video, then moves the tab into a
// popup window (no tabs, no toolbar, no bookmarks bar). Toggling again puts it back.

const key = tabId => 'tab' + tabId;

async function getState(tabId) {
  return (await chrome.storage.session.get(key(tabId)))[key(tabId)];
}

async function setPageMode(tabId, on) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['maximize.js'] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: want => window.__vmx.set(want),
    args: [on],
  });
  return res?.result === true;
}

function flashError(tabId) {
  chrome.action.setBadgeBackgroundColor({ color: '#d00', tabId });
  chrome.action.setBadgeText({ text: '!', tabId });
  setTimeout(() => chrome.action.setBadgeText({ text: '', tabId }), 2500);
}

async function enter(tab) {
  let ok = false;
  try { ok = await setPageMode(tab.id, true); } catch { /* e.g. brave:// pages */ }
  if (!ok) return flashError(tab.id);

  const win = await chrome.windows.get(tab.windowId);
  await chrome.storage.session.set({
    [key(tab.id)]: { windowId: win.id, index: tab.index, wasMax: win.state === 'maximized' },
  });
  if (win.type !== 'normal') return; // already in a bare window

  await chrome.windows.create({
    tabId: tab.id, type: 'popup', focused: true,
    left: win.left, top: win.top, width: win.width, height: win.height,
  });
}

async function exit(tabId, st, undoPage) {
  await chrome.storage.session.remove(key(tabId));
  if (undoPage) { try { await setPageMode(tabId, false); } catch { /* page gone or reloaded */ } }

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
  if (st) await exit(tab.id, st, true);
  else await enter(tab);
}

chrome.commands.onCommand.addListener((cmd, tab) => {
  if (cmd === 'toggle-maximize') toggle(tab);
});

chrome.action.onClicked.addListener(tab => toggle(tab));

// Esc pressed inside the page: the page already undid its styling, just move the tab back.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'vmx-exit' || !sender.tab) return;
  getState(sender.tab.id).then(st => st && exit(sender.tab.id, st, false));
});

// The button in the YouTube player was clicked.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'vmx-toggle' && sender.tab) toggle(sender.tab);
});

chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(key(tabId)));
