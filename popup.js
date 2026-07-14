// The popup dispatches and, if host access is missing, explains what it buys before asking
// for it. An extension that fires a permission prompt with no reason attached is an extension
// that gets uninstalled.

const SITE = 'https://cleanor.app';

function siteUrl(path, medium) {
  const u = new URL(path, SITE);
  u.searchParams.set('utm_source', 'chrome_extension');
  u.searchParams.set('utm_medium', medium);
  u.searchParams.set('utm_campaign', 'cleanor_download_images');
  u.searchParams.set('utm_content', chrome.runtime.getManifest().version);
  return u.href;
}

document.getElementById('site').href = siteUrl('/tools', 'popup');

const subfolder = document.getElementById('subfolder');
const access = document.getElementById('access');
const grant = document.getElementById('grant');

async function loadPrefs() {
  const o = await chrome.storage.local.get('cleanor.prefs');
  const p = o['cleanor.prefs'] || {};
  subfolder.checked = p.subfolder !== false;
}
loadPrefs();

subfolder.addEventListener('change', async () => {
  const o = await chrome.storage.local.get('cleanor.prefs');
  const p = o['cleanor.prefs'] || {};
  p.subfolder = subfolder.checked;
  await chrome.storage.local.set({ 'cleanor.prefs': p });
});

// Show the prompt only when it is actually needed.
async function refreshAccess() {
  const has = await chrome.permissions.contains({ origins: ['<all_urls>'] });
  access.hidden = has;
}
refreshAccess();

grant.addEventListener('click', async () => {
  // Must be called straight from the click: Chrome rejects a permission request that is not
  // a direct result of a user gesture, and an await before this line loses the gesture.
  const granted = await chrome.permissions.request({ origins: ['<all_urls>'] });
  if (granted) access.hidden = true;
});

for (const button of document.querySelectorAll('[data-act]')) {
  button.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    chrome.runtime.sendMessage({
      type: 'cleanor-run',
      action: button.dataset.act,
      tabId: tab.id,
      windowId: tab.windowId,
      pageUrl: tab.url,
    });
    window.close();
  });
}
