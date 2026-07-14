// Service worker. One job: collect every image on the page and hand back a single ZIP.
//
// Extracted from the Cleanor image extension, where it lived behind a name nobody searches
// for. The ZIP is written by hand (STORE, no compression) because the images are already
// compressed and a zip library would be dead weight in the bundle.
//
// Host access is OPTIONAL, and the extension is honest about the trade: without it, images
// are downloaded one by one straight from their URLs, which works cross-origin but leaves a
// pile of files. With it, they are fetched and packed into one archive. Never make
// <all_urls> mandatory to save a code path.

const DOWNLOAD_ALL = 'cleanor-download-all';

const SITE = 'https://cleanor.app';

// Untagged, an extension-referred visit lands in GA as "direct" and the extension looks like
// it sends no traffic at all. That number is how this portfolio is judged.
function siteUrl(path, medium) {
  const u = new URL(path, SITE);
  u.searchParams.set('utm_source', 'chrome_extension');
  u.searchParams.set('utm_medium', medium);
  u.searchParams.set('utm_campaign', 'cleanor_download_images');
  u.searchParams.set('utm_content', chrome.runtime.getManifest().version);
  return u.href;
}

function buildMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: DOWNLOAD_ALL,
      title: 'Download all images on this page',
      contexts: ['page'],
    });
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  buildMenu();
  if (details.reason === 'install') {
    chrome.tabs.create({ url: siteUrl('/chrome/download-all-images', 'onboarding') });
  }
});
chrome.runtime.onStartup.addListener(buildMenu);
// Where an uninstall goes: a one-question survey, not the support page. `ext` is how we know
// which extension was removed (one survey serves the whole portfolio) and `v` is the version
// they had, which is the difference between "it is broken" and "it was broken, in 1.0.0".
chrome.runtime.setUninstallURL(
  siteUrl(
    `/uninstall?ext=download-all-images&v=${chrome.runtime.getManifest().version}`,
    'uninstall',
  ),
);

const exec = (tabId, func, args) =>
  chrome.scripting.executeScript(args ? { target: { tabId }, func, args } : { target: { tabId }, func });

// ---- injected page function (runs in the tab, must be self-contained) --------

function collectImagesInPage() {
  const urls = new Set();
  document.querySelectorAll('img').forEach((img) => {
    // currentSrc, not src: on a responsive <img srcset> the browser already picked the one it
    // actually loaded, and that is the one worth saving.
    const u = img.currentSrc || img.src;
    if (u) urls.add(u);
  });
  document.querySelectorAll('picture source[srcset]').forEach((s) => {
    const first = s.srcset.split(',')[0]?.trim().split(/\s+/)[0];
    if (first) urls.add(first);
  });
  return [...urls];
}

// ---- naming ------------------------------------------------------------------
// Many CDN image URLs carry no file extension at all. Guessing from the URL alone produces a
// folder of ".img" files, so fall back to the content-type, and then to the magic bytes.

function extFromType(ct) {
  const t = (ct || '').split(';')[0].trim().toLowerCase();
  return (
    {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/avif': 'avif',
      'image/svg+xml': 'svg',
      'image/bmp': 'bmp',
      'image/x-icon': 'ico',
      'image/vnd.microsoft.icon': 'ico',
      'image/tiff': 'tiff',
    }[t] || ''
  );
}

function extFromBytes(b) {
  if (!b || b.length < 12) return '';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if (
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  ) {
    return 'webp';
  }
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const br = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (/avif|avis/i.test(br)) return 'avif';
    if (/hei|mif/i.test(br)) return 'heic';
  }
  // SVG only when there is an actual <svg near the start, not just any XML or HTML that a
  // 404 page might have served in place of the image.
  if (b[0] === 0x3c) {
    const head = String.fromCharCode.apply(null, b.subarray(0, Math.min(b.length, 256))).toLowerCase();
    if (head.includes('<svg')) return 'svg';
  }
  return '';
}

function baseFromUrl(url, i) {
  try {
    if (url.startsWith('data:')) return 'image-' + (i + 1);
    const p = new URL(url).pathname;
    return (decodeURIComponent(p.slice(p.lastIndexOf('/') + 1)) || 'image-' + (i + 1)).replace(/[\\/:*?"<>|]/g, '');
  } catch {
    return 'image-' + (i + 1);
  }
}

function namedImage(url, i, contentType, bytes) {
  const base = baseFromUrl(url, i);
  const real = (base.match(/\.(png|jpe?g|gif|webp|avif|bmp|svg|ico|tiff?|heic|heif)$/i) || [])[0];
  if (real) return base;
  const ext = extFromType(contentType) || extFromBytes(bytes);
  if (!ext) return null; // not a recognisable image, skip it rather than saving junk
  return base.replace(/\.[^./]+$/, '') + '.' + ext;
}

function uniqueName(used, base) {
  let n = base;
  let i = 1;
  while (used.has(n)) {
    const d = base.lastIndexOf('.');
    n = d > 0 ? base.slice(0, d) + '-' + i + base.slice(d) : base + '-' + i;
    i++;
  }
  used.add(n);
  return n;
}

function hostOf(pageUrl) {
  try {
    return (new URL(pageUrl).hostname.replace(/^www\./, '') || 'page').replace(/[^a-z0-9.-]/gi, '');
  } catch {
    return 'page';
  }
}

// ---- a minimal STORE zip, written by hand ------------------------------------
// No compression: PNG, JPEG and WebP are already compressed, so DEFLATE would burn CPU to
// save nothing, and a zip library would be pure bundle weight.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;
    const lh = new Uint8Array(30 + name.length);
    const dv = new DataView(lh.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true); // UTF-8 names
    dv.setUint32(14, crc, true);
    dv.setUint32(18, size, true);
    dv.setUint32(22, size, true);
    dv.setUint16(26, name.length, true);
    lh.set(name, 30);
    parts.push(lh, f.data);

    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    central.push(cd);
    offset += lh.length + size;
  }
  const cSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const total = all.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of all) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

// ---- helpers ------------------------------------------------------------------

function setBadge(text, working) {
  try {
    chrome.action.setBadgeBackgroundColor({ color: working ? '#f59e0b' : '#4576fd' });
    chrome.action.setBadgeText({ text: String(text) });
  } catch {}
}
function flashBadge(n) {
  try {
    chrome.action.setBadgeBackgroundColor({ color: '#4576fd' });
    chrome.action.setBadgeText({ text: n ? String(n) : '' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 4000);
  } catch {}
}

async function showToast(tabId, text) {
  try {
    await exec(
      tabId,
      (t) => {
        let el = document.getElementById('__cleanor_toast');
        if (!el) {
          el = document.createElement('div');
          el.id = '__cleanor_toast';
          el.style.cssText =
            'position:fixed;top:20px;right:20px;z-index:2147483647;background:#141a2b;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;padding:16px 22px;border-radius:15px;border:1.5px solid #4576fd;box-shadow:0 16px 44px rgba(10,20,60,.5),0 0 0 4px rgba(69,118,253,.12);display:flex;align-items:center;gap:14px;pointer-events:none;';
          const sp = document.createElement('span');
          sp.style.cssText =
            'width:20px;height:20px;border-radius:50%;border:2.5px solid rgba(255,255,255,.22);border-top-color:#7ea0ff;animation:__clspin .7s linear infinite;flex-shrink:0;';
          const st = document.createElement('style');
          st.textContent = '@keyframes __clspin{to{transform:rotate(360deg)}}';
          el.appendChild(st);
          el.appendChild(sp);
          const span = document.createElement('span');
          span.id = '__cleanor_toast_t';
          span.style.cssText = 'font-size:16px;font-weight:650;letter-spacing:.2px;white-space:nowrap;';
          el.appendChild(span);
          document.documentElement.appendChild(el);
        }
        document.getElementById('__cleanor_toast_t').innerHTML =
          '<span style="color:#8fa8ff;font-weight:800">Cleanor</span>&nbsp;·&nbsp;' + String(t).replace(/[<>]/g, '');
      },
      [text],
    );
  } catch {}
}
async function hideToast(tabId) {
  try {
    await exec(tabId, () => {
      const el = document.getElementById('__cleanor_toast');
      if (el) el.remove();
    });
  } catch {}
}

async function getPrefs() {
  try {
    const o = await chrome.storage.local.get('cleanor.prefs');
    return o['cleanor.prefs'] || {};
  } catch {
    return {};
  }
}

function toBase64(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH));
  return btoa(s);
}

async function collectUrls(tabId) {
  try {
    const res = await exec(tabId, collectImagesInPage);
    const all = new Set();
    for (const r of res) (r.result || []).forEach((u) => all.add(u));
    return [...all].filter((u) => /^https?:\/\//.test(u) || u.startsWith('data:'));
  } catch {
    return [];
  }
}

async function fetchEach(urls, worker, concurrency = 6) {
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, urls.length || 1) }, async () => {
      while (idx < urls.length) {
        const i = idx++;
        try {
          await worker(urls[i], i);
        } catch {}
      }
    }),
  );
}

async function downloadZip(files, name) {
  const p = await getPrefs();
  const dataUrl = 'data:application/zip;base64,' + toBase64(makeZip(files).buffer);
  await chrome.downloads.download({
    url: dataUrl,
    filename: (p.subfolder !== false ? 'Cleanor/' : '') + name,
    saveAs: false,
  });
  flashBadge(files.length);
}

// ---- the job -------------------------------------------------------------------

async function downloadAllOnPage(tabId, pageUrl) {
  const urls = (await collectUrls(tabId))
    .slice(0, 100)
    .filter((u) => !(u.startsWith('data:') && u.length > 3_000_000));

  if (!urls.length) {
    flashBadge(0);
    return;
  }

  setBadge('…', true);
  await showToast(tabId, 'collecting images…');

  const files = [];
  const used = new Set();
  await fetchEach(urls, async (u) => {
    const r = await fetch(u);
    if (!r.ok) return;
    const bytes = new Uint8Array(await r.arrayBuffer());
    const nm = namedImage(u, files.length, r.headers.get('content-type'), bytes);
    if (!nm) return;
    files.push({ name: uniqueName(used, nm), data: bytes });
    setBadge(files.length, true);
  });

  const total = files.reduce((a, f) => a + f.data.length, 0);
  // 45MB: a base64 data URL is ~4/3 the size of the bytes, and past roughly 60MB
  // chrome.downloads simply hangs instead of failing. Fall back rather than freeze.
  if (files.length && total <= 45 * 1024 * 1024) {
    await showToast(tabId, 'packing .zip…');
    await downloadZip(files, `${hostOf(pageUrl)}-images-${files.length}-cleanor.zip`);
    await hideToast(tabId);
    return;
  }

  await hideToast(tabId);
  // Nothing was fetchable (no host access), or the archive would be too big: download each
  // image straight from its URL. Works cross-origin without any host permission at all.
  let n = 0;
  for (const u of urls) {
    try {
      chrome.downloads.download({ url: u, filename: 'Cleanor/' + baseFromUrl(u, n), saveAs: false });
      n++;
    } catch {}
  }
  flashBadge(n);
}

// ---- dispatch --------------------------------------------------------------------

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (String(info.menuItemId) === DOWNLOAD_ALL) downloadAllOnPage(tab.id, info.pageUrl);
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== 'download-all') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) downloadAllOnPage(tab.id, tab.url);
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== 'cleanor-run' || !msg.tabId) return;
  if (msg.action === 'download-all') downloadAllOnPage(msg.tabId, msg.pageUrl);
});
