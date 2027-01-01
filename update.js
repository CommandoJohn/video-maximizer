// Installs the newest version from GitHub into the folder the extension was loaded from.
// The browser only lets a page write to a folder the user has picked, so the folder is asked for once
// and remembered in IndexedDB.
const REPO = 'CommandoJohn/video-maximizer';
const $ = id => document.getElementById(id);

function show(text, label, fn) {
  $('text').textContent = text;
  $('go').hidden = !label;
  $('go').textContent = label || '';
  $('go').onclick = fn || null;
}
function fail(e) {
  $('manual').hidden = false;
  show(`The update was not finished: ${e?.message || e}`, 'Try again', start);
}

// One value in IndexedDB: the folder (chrome.storage cannot hold a folder handle).
function store(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('vmx', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', mode), req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onabort = tx.onerror = () => reject(tx.error);
    };
  });
}

async function write(dir, path, data) {
  const parts = path.split('/'), name = parts.pop();
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
  const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await out.write(data);
  await out.close();
}

// Is this the folder the extension runs from? A file written there must be readable as the extension's own.
async function isOurs(dir) {
  const name = `vmx-check-${crypto.randomUUID()}.txt`;
  try {
    await dir.getFileHandle('manifest.json'); // don't write anything into some other folder
    await write(dir, name, name);
    return await (await fetch(chrome.runtime.getURL(name), { cache: 'no-store' })).text() === name;
  } catch {
    return false;
  } finally {
    await dir.removeEntry(name).catch(() => {});
  }
}

const get = async url => {
  const res = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res;
};
const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;

// All files of the newest version, each checked against its git hash. Nothing is written before all are here.
async function download() {
  const tree = await (await get(`https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`)).json();
  const files = tree.tree.filter(f => f.type === 'blob' && !f.path.split('/').some(p => p.startsWith('.')));
  return Promise.all(files.map(async f => {
    const data = new Uint8Array(await (await get(`https://raw.githubusercontent.com/${REPO}/${tree.sha}/${f.path}`)).arrayBuffer());
    const hash = await crypto.subtle.digest('SHA-1', await new Blob([`blob ${data.length}\0`, data]).arrayBuffer());
    if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') !== f.sha) throw new Error(`${f.path} did not download correctly`);
    return { path: f.path, data };
  }));
}

// A git folder can hold unsaved work: keep the old files in old-version. (Pages may not open .git itself.)
async function backup(dir, files) {
  const git = await fetch(chrome.runtime.getURL('.git/HEAD')).catch(() => null);
  if (!git?.ok) return;
  await Promise.all(files.map(async ({ path }) => {
    const res = await fetch(chrome.runtime.getURL(path), { cache: 'no-store' }).catch(() => null);
    if (res?.ok) await write(dir, `old-version/${path}`, await res.arrayBuffer());
  }));
}

async function install(dir) {
  show('Downloading the new version...');
  const files = await download();
  const manifest = files.find(f => f.path === 'manifest.json');
  const { version } = JSON.parse(new TextDecoder().decode(manifest.data));
  if (!newer(version, chrome.runtime.getManifest().version)) return show('You already have the newest version.');
  show(`Installing ${version}...`);
  await backup(dir, files);
  // The manifest goes last: if something stops halfway, the version stays old and the notice comes back.
  // The others at the same time, because the browser checks each file for a while.
  await Promise.all(files.filter(f => f !== manifest).map(f => write(dir, f.path, f.data)));
  await write(dir, manifest.path, manifest.data);
  // background.js reloads the YouTube tab after the restart. This page closes by itself.
  await chrome.storage.local.set({ updatedFrom: Number(new URLSearchParams(location.search).get('tab')) || 0 });
  show(`Version ${version} is installed. Restarting...`);
  chrome.runtime.reload();
}

async function pick() {
  try {
    const dir = await showDirectoryPicker({ id: 'video-max', mode: 'readwrite' });
    if (!await isOurs(dir)) return show('That is not the folder Video Max runs from.\nChoose the folder you picked with "Load unpacked" (it has manifest.json in it).', 'Choose the folder', pick);
    await store('readwrite', s => s.put(dir, 'folder'));
    await install(dir);
  } catch (e) {
    if (e.name !== 'AbortError') fail(e); // AbortError = the user closed the folder window
  }
}

async function start() {
  try {
    if (!window.showDirectoryPicker) {
      $('manual').hidden = false;
      return show('Brave blocks installing until you allow it. You do this only once:\n1. Press the button below\n2. Change "File System Access API" to Enabled\n3. Press Relaunch\n4. Press "Install the update" on YouTube again',
        'Open the setting', () => chrome.tabs.create({ url: 'brave://flags/#file-system-access-api' }));
    }
    const dir = await store('readonly', s => s.get('folder'));
    if (!dir) return show('Choose the folder Video Max is in (the one you picked with "Load unpacked"). You do this only once.', 'Choose the folder', pick);
    const ready = async () => {
      // The folder may have been moved, or the extension loaded from another one.
      if (await isOurs(dir)) return install(dir);
      show('The Video Max folder has moved. Choose it again.', 'Choose the folder', pick);
    };
    if (await dir.queryPermission({ mode: 'readwrite' }) === 'granted') return await ready();
    show('The browser asks for permission to change the Video Max folder.\nChoose "Allow on every visit" and then "Save changes", and it will not ask again.', 'Install', async () => {
      try { if (await dir.requestPermission({ mode: 'readwrite' }) === 'granted') await ready(); } catch (e) { fail(e); }
    });
  } catch (e) { fail(e); }
}
start();
