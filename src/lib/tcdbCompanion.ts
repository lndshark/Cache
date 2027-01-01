/**
 * Generates an auto-loading universal Cache browser companion packaged as either:
 *  1) A Tampermonkey / Violentmonkey userscript (.user.js)
 *  2) A Manifest V3 Chrome / Edge / Brave extension (.zip)
 *
 * Supports: TCDB, TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, and CovrPrice.
 * Pushes captured items straight into your ALREADY-OPEN Cache tab (zero new window,
 * zero re-login) via Tampermonkey GM storage or chrome.storage.local, with Copy JSON
 * and Save .json fallbacks.
 */
import {
  AUTO_IMPORTER_VERSION,
  UNIVERSAL_EXTRACTORS_JS,
  UNIVERSAL_SITE_MATCH_PATTERNS,
} from './universalExtractors';

export function normalizeCacheAppUrl(raw?: string): string {
  const fallback =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  const candidate = String(raw || '').trim() || fallback;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fallback;
    if (u.username || u.password) return fallback;
    u.search = '';
    u.hash = '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

/**
 * Converts a normalized Cache URL into a valid Chrome MV3 / Tampermonkey match pattern.
 * Ports must be stripped because browser match patterns do not allow explicit port numbers.
 */
export function toBrowserMatchPattern(cacheAppUrl: string): string {
  const safe = normalizeCacheAppUrl(cacheAppUrl);
  const u = new URL(safe);
  return `${u.protocol}//${u.hostname}/*`;
}

/**
 * Tiny bridge script that runs inside the already-open Cache tab (including inside iframes)
 * to receive payloads sent from tcdb.com without opening a new window or forcing a re-login.
 */
export function buildChromeCacheBridgeScript(cacheAppUrl: string): string {
  const safeOrigin = new URL(normalizeCacheAppUrl(cacheAppUrl)).origin;
  const serializedOrigin = JSON.stringify(safeOrigin);

  return `(function () {
  'use strict';

  var CACHE_ORIGIN = ${serializedOrigin};
  if (location.origin !== CACHE_ORIGIN) return;
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;

  var TRANSFER_KEY = 'cache_tcdb_transfer';
  var ACK_KEY = 'cache_tcdb_ack';
  var lastDeliveredId = null;

  function deliverTransfer(transfer) {
    if (!transfer || !transfer.id || !transfer.payload) return;
    if (transfer.id === lastDeliveredId) return;
    // Ignore stale transfers older than 60s
    if (typeof transfer.ts === 'number' && Date.now() - transfer.ts > 60000) return;
    lastDeliveredId = transfer.id;
    window.postMessage(
      {
        type: 'CACHE_TCDB_PAYLOAD',
        id: transfer.id,
        payload: transfer.payload,
        via: 'extension-bridge',
      },
      CACHE_ORIGIN
    );
  }

  window.addEventListener('message', function (ev) {
    if (ev.origin !== CACHE_ORIGIN || ev.source !== window) return;
    if (!ev.data || ev.data.type !== 'CACHE_TCDB_BRIDGE_ACK' || !ev.data.id) return;
    try {
      chrome.storage.local.set({
        [ACK_KEY]: { id: ev.data.id, ts: Date.now() },
      });
      chrome.storage.local.remove(TRANSFER_KEY);
    } catch (e) {}
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local' || !changes[TRANSFER_KEY]) return;
    deliverTransfer(changes[TRANSFER_KEY].newValue);
  });

  // Also check once on boot in case a card was queued right before Cache opened
  try {
    chrome.storage.local.get(TRANSFER_KEY, function (res) {
      if (res && res[TRANSFER_KEY]) {
        deliverTransfer(res[TRANSFER_KEY]);
      }
    });
  } catch (e) {}
})();
`;
}

export function buildTcdbCompanionScript(
  cacheAppUrl: string,
  mode: 'userscript' | 'extension'
): string {
  const safeAppUrl = normalizeCacheAppUrl(cacheAppUrl);
  const safeOrigin = new URL(safeAppUrl).origin;
  const serializedAppUrl = JSON.stringify(safeAppUrl);
  const serializedOrigin = JSON.stringify(safeOrigin);
  const isUserscript = mode === 'userscript';

  const userscriptCacheBranch = isUserscript
    ? `
  // ---- Mode A (Userscript running inside your already-open Cache tab) ----
  if (location.origin === CACHE_ORIGIN) {
    var PAGE_WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    var TRANSFER_KEY = 'cache_tcdb_transfer';
    var ACK_KEY = 'cache_tcdb_ack';
    var lastDeliveredId = null;

    function parseStored(raw) {
      if (!raw) return null;
      if (typeof raw === 'object') return raw;
      try { return JSON.parse(raw); } catch (e) { return null; }
    }

    function deliverTransfer(raw) {
      var transfer = parseStored(raw);
      if (!transfer || !transfer.id || !transfer.payload) return;
      if (transfer.id === lastDeliveredId) return;
      if (typeof transfer.ts === 'number' && Date.now() - transfer.ts > 60000) return;
      lastDeliveredId = transfer.id;
      PAGE_WIN.postMessage(
        {
          type: 'CACHE_TCDB_PAYLOAD',
          id: transfer.id,
          payload: transfer.payload,
          via: 'userscript-bridge',
        },
        CACHE_ORIGIN
      );
    }

    PAGE_WIN.addEventListener('message', function (ev) {
      if (ev.origin !== CACHE_ORIGIN) return;
      if (ev.source !== window && ev.source !== PAGE_WIN) return;
      if (!ev.data || ev.data.type !== 'CACHE_TCDB_BRIDGE_ACK' || !ev.data.id) return;
      try {
        if (typeof GM_setValue === 'function') {
          GM_setValue(ACK_KEY, JSON.stringify({ id: ev.data.id, ts: Date.now() }));
          GM_setValue(TRANSFER_KEY, '');
        }
      } catch (e) {}
    });

    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(TRANSFER_KEY, function (_name, _oldVal, newVal) {
        deliverTransfer(newVal);
      });
    } else if (typeof GM_getValue === 'function') {
      setInterval(function () {
        deliverTransfer(GM_getValue(TRANSFER_KEY, ''));
      }, 600);
    }

    if (typeof GM_getValue === 'function') {
      setTimeout(function () {
        deliverTransfer(GM_getValue(TRANSFER_KEY, ''));
      }, 250);
    }
    return;
  }
`
    : '';

  const directSendHelpers = isUserscript
    ? `
  var TRANSFER_KEY = 'cache_tcdb_transfer';
  var ACK_KEY = 'cache_tcdb_ack';
  var ackWaiters = {};

  function handleAckRaw(raw) {
    if (!raw) return;
    var parsed = raw;
    if (typeof raw === 'string') {
      try { parsed = JSON.parse(raw); } catch (e) { return; }
    }
    if (parsed && parsed.id && ackWaiters[parsed.id]) {
      var fn = ackWaiters[parsed.id];
      delete ackWaiters[parsed.id];
      fn();
    }
  }

  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(ACK_KEY, function (_name, _oldVal, newVal) {
      handleAckRaw(newVal);
    });
  }

  function pushToOpenCacheTab(payload, onAck, onNoOpenTab) {
    if (typeof GM_setValue !== 'function') {
      onNoOpenTab();
      return;
    }
    var id = String(Date.now()) + '_' + Math.random().toString(36).slice(2, 8);
    var settled = false;
    var pollTimer = null;

    function finishAck() {
      if (settled) return;
      settled = true;
      delete ackWaiters[id];
      if (pollTimer) clearInterval(pollTimer);
      clearTimeout(timeoutId);
      onAck();
    }

    ackWaiters[id] = finishAck;

    var timeoutId = setTimeout(function () {
      if (settled) return;
      settled = true;
      delete ackWaiters[id];
      if (pollTimer) clearInterval(pollTimer);
      onNoOpenTab();
    }, 900);

    if (typeof GM_addValueChangeListener !== 'function' && typeof GM_getValue === 'function') {
      pollTimer = setInterval(function () {
        handleAckRaw(GM_getValue(ACK_KEY, ''));
      }, 150);
    }

    try {
      GM_setValue(TRANSFER_KEY, JSON.stringify({ id: id, ts: Date.now(), payload: payload }));
    } catch (e) {
      clearTimeout(timeoutId);
      if (pollTimer) clearInterval(pollTimer);
      delete ackWaiters[id];
      onNoOpenTab();
    }
  }
`
    : `
  var TRANSFER_KEY = 'cache_tcdb_transfer';
  var ACK_KEY = 'cache_tcdb_ack';
  var ackWaiters = {};

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local' || !changes[ACK_KEY]) return;
      var val = changes[ACK_KEY].newValue;
      if (val && val.id && ackWaiters[val.id]) {
        var fn = ackWaiters[val.id];
        delete ackWaiters[val.id];
        fn();
      }
    });
  }

  function pushToOpenCacheTab(payload, onAck, onNoOpenTab) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      onNoOpenTab();
      return;
    }
    var id = String(Date.now()) + '_' + Math.random().toString(36).slice(2, 8);
    var settled = false;

    function finishAck() {
      if (settled) return;
      settled = true;
      delete ackWaiters[id];
      clearTimeout(timeoutId);
      onAck();
    }

    ackWaiters[id] = finishAck;

    var timeoutId = setTimeout(function () {
      if (settled) return;
      settled = true;
      delete ackWaiters[id];
      onNoOpenTab();
    }, 900);

    try {
      chrome.storage.local.set({
        [TRANSFER_KEY]: { id: id, ts: Date.now(), payload: payload },
      });
    } catch (e) {
      clearTimeout(timeoutId);
      delete ackWaiters[id];
      onNoOpenTab();
    }
  }
`;

  return `(function () {
  'use strict';

  var CACHE_APP_URL = ${serializedAppUrl};
  var CACHE_ORIGIN = ${serializedOrigin};
${userscriptCacheBranch}
  // ---- Mode B (Running on supported catalog pages) ----
  function txt(el) {
    return el ? (el.textContent || '').replace(/\\s+/g, ' ').trim() : '';
  }

  function parsePrice(str) {
    var m = (str || '').match(/\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)/);
    return m ? parseFloat(m[1].replace(/,/g, '')) || 0 : 0;
  }
${UNIVERSAL_EXTRACTORS_JS}
  var HOST = location.hostname.toLowerCase();
  var PATH = location.pathname;
  var IS_TCDB = HOST === 'tcdb.com' || HOST === 'www.tcdb.com';
  var IS_CARD = IS_TCDB && /\\/ViewCard\\.cfm/i.test(PATH);
  var IS_CHECKLIST = IS_TCDB && /\\/Checklist\\.cfm/i.test(PATH);
  var UNIVERSAL_SITE = IS_TCDB ? null : detectUniversalSite();
  if (!IS_CARD && !IS_CHECKLIST && !UNIVERSAL_SITE) return;
  if (document.getElementById('cache-tcdb-companion')) return;

  var PANEL_ID = 'cache-tcdb-companion';
  var MIN_KEY = 'cache_tcdb_companion_min';
  var pendingSend = null;
  var bridgeWin = null;
  var bridgeTimers = [];
  var latestPayload = null;
  var latestFileName = 'cache-import.json';
  var overrideCollectionType = '';
${directSendHelpers}

  function cleanImageUrl(raw) {
    if (!raw) return '';
    try {
      var u = new URL(raw, location.origin);
      if (!/\\/Images\\/Cards\\//i.test(u.pathname)) return '';
      u.pathname = u.pathname.replace(/\\/Thumbs\\//i, '/');
      u.search = '';
      u.hash = '';
      return u.toString();
    } catch (e) {
      return '';
    }
  }

  function sameOriginUrl(raw) {
    if (!raw) return '';
    try {
      var u = new URL(raw, location.origin);
      var h = u.hostname.toLowerCase();
      if (h !== 'tcdb.com' && h !== 'www.tcdb.com') return '';
      u.protocol = location.protocol;
      u.host = location.host;
      return u.toString();
    } catch (e) {
      return '';
    }
  }

  function grabCanvas(imgEl) {
    try {
      if (!imgEl || !imgEl.complete || !imgEl.naturalWidth) return '';
      var maxW = 520;
      var w = imgEl.naturalWidth;
      var h = imgEl.naturalHeight;
      var sc = w > maxW ? maxW / w : 1;
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w * sc));
      cv.height = Math.max(1, Math.round(h * sc));
      var ctx = cv.getContext('2d');
      if (!ctx) return '';
      ctx.fillStyle = '#0D0F12';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(imgEl, 0, 0, cv.width, cv.height);
      var du = cv.toDataURL('image/jpeg', 0.82);
      if (du.length >= 420000) du = cv.toDataURL('image/jpeg', 0.65);
      return du.length < 900000 ? du : '';
    } catch (e) {
      return '';
    }
  }

  function waitForImgLoad(imgEl, timeoutMs) {
    return new Promise(function (resolve) {
      if (!imgEl) { resolve(false); return; }
      if (imgEl.complete) { resolve(!!imgEl.naturalWidth); return; }
      var done = false;
      function finish(ok) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        imgEl.removeEventListener('load', onLoad);
        imgEl.removeEventListener('error', onErr);
        resolve(ok);
      }
      function onLoad() { finish(!!imgEl.naturalWidth); }
      function onErr() { finish(false); }
      var timer = setTimeout(function () { finish(!!imgEl.naturalWidth); }, timeoutMs || 3500);
      imgEl.addEventListener('load', onLoad, { once: true });
      imgEl.addEventListener('error', onErr, { once: true });
    });
  }

  function captureCoverData(url, imgEl) {
    var direct = imgEl ? grabCanvas(imgEl) : '';
    if (direct) return Promise.resolve(direct);
    var safe = '';
    try {
      var u = new URL(String(url || ''), location.origin);
      if (u.protocol === 'https:' || u.protocol === 'http:') safe = u.toString();
    } catch (e) {}
    if (!safe && !imgEl) return Promise.resolve('');

    function tryCrossOriginImage() {
      if (!safe) return Promise.resolve('');
      return new Promise(function (resolve) {
        var done = false;
        var im = new Image();
        im.crossOrigin = 'anonymous';
        var timer = setTimeout(function () {
          if (!done) { done = true; resolve(''); }
        }, 6000);
        im.onload = function () {
          if (!done) {
            done = true;
            clearTimeout(timer);
            resolve(grabCanvas(im));
          }
        };
        im.onerror = function () {
          if (!done) {
            done = true;
            clearTimeout(timer);
            resolve('');
          }
        };
        im.src = safe;
      });
    }

    function tryFetchBlob() {
      return new Promise(function (resolve) {
        if (!safe || typeof fetch !== 'function' || typeof FileReader !== 'function') {
          resolve('');
          return;
        }
        var done = false;
        var timer = setTimeout(function () {
          if (!done) { done = true; resolve(''); }
        }, 6000);
        fetch(safe, { credentials: 'include' })
          .then(function (r) {
            if (!r.ok) return null;
            var ct = (r.headers.get('content-type') || '').toLowerCase();
            if (ct && !/^image\\/(jpeg|jpg|png|webp|gif)/.test(ct)) return null;
            return r.blob();
          })
          .then(function (blob) {
            if (!blob || blob.size > 680000) {
              if (!done) { done = true; clearTimeout(timer); resolve(''); }
              return;
            }
            var fr = new FileReader();
            fr.onload = function () {
              if (!done) {
                done = true;
                clearTimeout(timer);
                var du = typeof fr.result === 'string' ? fr.result : '';
                resolve(/^data:image\\/(jpeg|jpg|png|webp|gif);base64,/i.test(du) && du.length < 950000 ? du : '');
              }
            };
            fr.onerror = function () {
              if (!done) { done = true; clearTimeout(timer); resolve(''); }
            };
            fr.readAsDataURL(blob);
          })
          .catch(function () {
            if (!done) { done = true; clearTimeout(timer); resolve(''); }
          });
      });
    }

    var waitStep = (imgEl && !imgEl.complete)
      ? waitForImgLoad(imgEl, 3500).then(function (loaded) {
          return loaded ? grabCanvas(imgEl) : '';
        })
      : Promise.resolve('');

    return waitStep.then(function (waitedDu) {
      if (waitedDu) return waitedDu;
      return tryCrossOriginImage().then(function (du) {
        return du || tryFetchBlob();
      });
    });
  }

  function loadAndGrab(url) {
    var so = sameOriginUrl(url);
    return new Promise(function (resolve) {
      if (!so) {
        resolve('');
        return;
      }
      var done = false;
      var im = new Image();
      var timer = setTimeout(function () {
        if (!done) {
          done = true;
          resolve('');
        }
      }, 4000);
      im.onload = function () {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(grabCanvas(im));
        }
      };
      im.onerror = function () {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve('');
        }
      };
      im.src = so;
    });
  }

  function copyString(str) {
    return new Promise(function (resolve) {
${
  isUserscript
    ? `      if (typeof GM_setClipboard === 'function') {
        try {
          GM_setClipboard(str, 'text');
          resolve(true);
          return;
        } catch (e) {}
      }
`
    : ''
}      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(str).then(
          function () { resolve(true); },
          function () { resolve(execCopyFallback(str)); }
        );
        return;
      }
      resolve(execCopyFallback(str));
    });
  }

  function execCopyFallback(str) {
    try {
      var ta = document.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0.01;width:2em;height:2em;border:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, str.length);
      var ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  function downloadJson(str, filename) {
    try {
      var blob = new Blob([str], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch (e) {
      return false;
    }
  }

  function clearBridgeTimers() {
    bridgeTimers.forEach(function (id) { clearTimeout(id); });
    bridgeTimers = [];
  }

  function postPayloadToCache() {
    if (!bridgeWin || bridgeWin.closed || !pendingSend) return;
    try {
      bridgeWin.postMessage(
        { type: 'CACHE_TCDB_PAYLOAD', payload: pendingSend.payload },
        CACHE_ORIGIN
      );
    } catch (e) {}
  }

  window.addEventListener('message', function (ev) {
    if (ev.origin !== CACHE_ORIGIN) return;
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'CACHE_TCDB_READY' && pendingSend) {
      if (ev.source && ev.source !== window) {
        bridgeWin = ev.source;
      }
      postPayloadToCache();
    } else if (ev.data.type === 'CACHE_TCDB_ACK' && pendingSend) {
      clearBridgeTimers();
      var onAck = pendingSend.onAck;
      pendingSend = null;
      if (typeof onAck === 'function') onAck();
    }
  });

  function extractBreadcrumbGenre() {
    var bcEl = document.querySelector('nav[aria-label="breadcrumb" i]') || document.querySelector('.breadcrumb');
    if (!bcEl) return '';
    var lis = bcEl.querySelectorAll('li');
    if (lis.length < 2) return '';
    var anchor = lis[1].querySelector('a');
    var label = txt(anchor || lis[1]);
    if (!label || /^(home|cards?|tcdb)$/i.test(label)) return '';
    return label;
  }

  function extractCardPayload() {
    var og = document.querySelector('meta[property="og:title"]');
    var rawTitle = ((og ? og.getAttribute('content') : '') || document.title || '')
      .replace(/\\s*\\|\\s*Trading Card Database.*$/i, '')
      .trim();
    var h1 = txt(document.querySelector('h1'));
    var h4 = txt(document.querySelector('h4'));
    var series = '';
    var num = '';
    var player = '';
    var title = rawTitle;

    var m =
      rawTitle.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s*[\\-\\u2013\\u2014]\\s*(.+)$/) ||
      rawTitle.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s+(.+)$/);
    if (m) {
      series = m[1].trim();
      num = m[2].trim();
      player = m[3].trim();
      title = player + ' #' + num;
    } else if (h4) {
      var hm = h4.match(/^#?([A-Za-z0-9\\-./]+)\\s+(.+)$/);
      if (hm) {
        num = hm[1].trim();
        player = hm[2].trim();
        series = h1;
        title = player + ' #' + num;
      }
    }

    var cidM = location.href.match(/cid[\\/=](\\d+)/i);
    var cid = cidM ? cidM[1] : '';
    var cardImgs = [];
    var urls = [];

    Array.prototype.forEach.call(document.images || [], function (el) {
      var s = el.currentSrc || el.src || el.getAttribute('data-src') || el.getAttribute('data-original') || '';
      if (/\\/Images\\/Cards\\//i.test(s)) {
        var cidMatch = !!(cid && (s.indexOf('-' + cid) > -1 || s.indexOf('/' + cid + '-') > -1 || s.indexOf(cid + 'Fr') > -1 || s.indexOf(cid + 'Bk') > -1));
        cardImgs.push({ el: el, src: s, w: el.naturalWidth || el.width || 0, cidMatch: cidMatch });
        var u = cleanImageUrl(s);
        if (u && urls.indexOf(u) < 0) urls.push(u);
      }
    });

    Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (a) {
      var hr = a.getAttribute('href') || '';
      if (/\\/Images\\/Cards\\//i.test(hr)) {
        var u = cleanImageUrl(hr);
        if (u && urls.indexOf(u) < 0) urls.push(u);
      }
    });

    cardImgs.sort(function (a, b) {
      if (a.cidMatch !== b.cidMatch) return a.cidMatch ? -1 : 1;
      return b.w - a.w;
    });
    if (cid) {
      urls.sort(function (a, b) {
        var am = a.indexOf('-' + cid) > -1 || a.indexOf('/' + cid + '-') > -1;
        var bm = b.indexOf('-' + cid) > -1 || b.indexOf('/' + cid + '-') > -1;
        return am === bm ? 0 : am ? -1 : 1;
      });
    }

    function isFront(s) { return /Fr(?:\\.[a-z0-9]+|[_-]|$)/i.test(s) || /front/i.test(s); }
    function isBack(s) { return /Bk(?:\\.[a-z0-9]+|[_-]|$)/i.test(s) || /back/i.test(s); }

    var frObj = cardImgs.find(function (x) { return isFront(x.src); }) || cardImgs[0] || null;
    var bkObj = cardImgs.find(function (x) { return x !== frObj && isBack(x.src); }) || null;
    var frUrl = urls.find(isFront) || (frObj ? cleanImageUrl(frObj.src) : '') || urls[0] || '';
    var bkUrl = urls.find(function (u) { return u !== frUrl && isBack(u); }) || (bkObj ? cleanImageUrl(bkObj.src) : '') || '';

    var bodyText = document.body ? document.body.innerText : '';
    var estimatedValue = 0;
    var priceRes = [
      /(?:Median(?:\\s+Price)?|Average(?:\\s+Price)?|Avg\\.?(?:\\s+Price)?|Est\\.?\\s*Value|Estimated\\s+Value|Market\\s+Value|Price\\s+Guide)[^$]{0,50}\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)/gi,
      /\\b(?:Price|Value)\\s*[:\\-\\t\\r\\n ]{1,24}\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)/gi,
    ];
    for (var pri = 0; pri < priceRes.length && !estimatedValue; pri++) {
      var prm;
      while ((prm = priceRes[pri].exec(bodyText)) !== null) {
        var pv = parsePrice('$' + prm[1]);
        if (pv > 0) {
          estimatedValue = pv;
          break;
        }
      }
    }

    var frData = frObj ? grabCanvas(frObj.el) : '';
    var bkData = bkObj ? grabCanvas(bkObj.el) : '';
    var fileName = 'cache-card-' + (cid || 'tcdb') + '.json';

    var needFr = !frData && !!(frUrl || (frObj && frObj.src));
    var needBk = !bkData && !!(bkUrl || (bkObj && bkObj.src));

    return Promise.all([
      needFr ? loadAndGrab(frUrl || (frObj ? frObj.src : '')) : Promise.resolve(frData),
      needBk ? loadAndGrab(bkUrl || (bkObj ? bkObj.src : '')) : Promise.resolve(bkData),
    ]).then(function (caps) {
      var fd = caps[0] || frData;
      var bd = caps[1] || bkData;
      return {
        fileName: fileName,
        summaryTitle: title || 'Card',
        frontCaptured: !!fd,
        backCaptured: !!bd,
        payload: {
          source: 'cache-tcdb-bookmarklet',
          kind: 'card',
          card: {
            title: title,
            player: player,
            series: series,
            cardNumber: num,
            sport: extractBreadcrumbGenre() || undefined,
            frontImageUrl: fd || frUrl || (frObj ? frObj.src : ''),
            backImageUrl: bd || bkUrl || (bkObj ? bkObj.src : ''),
            estimatedValue: estimatedValue,
            tcdbUrl: location.href,
          },
        },
      };
    });
  }

  function extractChecklistPayload() {
    var cards = [];
    var seen = {};
    Array.prototype.forEach.call(document.querySelectorAll('tr'), function (tr) {
      var a = tr.querySelector('a[href*="ViewCard.cfm"]');
      if (!a) return;
      var url = '';
      try { url = new URL(a.getAttribute('href'), location.origin).href; } catch (e) { return; }
      if (seen[url]) return;
      seen[url] = 1;

      var tds = Array.prototype.map.call(tr.querySelectorAll('td'), txt).filter(Boolean);
      var linkText = txt(a);
      var numIdx = tds.findIndex(function (c) {
        return /^[A-Za-z]{0,4}[-#]?\\d{1,5}[A-Za-z]?$/.test(c) && c.length <= 12;
      });
      var num = numIdx >= 0 ? tds[numIdx].replace(/^#/, '') : '';
      var player =
        linkText && linkText !== num && linkText.length > 1
          ? linkText
          : numIdx >= 0 && tds[numIdx + 1]
            ? tds[numIdx + 1]
            : tds[0] || '';
      var playerIdx = tds.indexOf(player);
      var team =
        playerIdx >= 0 &&
        tds[playerIdx + 1] &&
        !/^\\$/.test(tds[playerIdx + 1]) &&
        !/^(RC|AU|MEM|SP|VAR|ERR|SN\\d+)$/i.test(tds[playerIdx + 1])
          ? tds[playerIdx + 1]
          : '';
      var notes = tds
        .filter(function (c) {
          return /\\b(RC|AU|MEM|SP|SSP|VAR|ERR|COR|HOF|SN\\d+)\\b/i.test(c) && c.length <= 40;
        })
        .join(', ');
      var priceCell = tds.find(function (c) { return /\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/.test(c); });
      var fr = '';
      var bk = '';
      Array.prototype.forEach.call(tr.querySelectorAll('img'), function (im) {
        var u = cleanImageUrl(im.currentSrc || im.src || im.getAttribute('data-src') || '');
        if (!u) return;
        if (!fr && /Fr\\./i.test(u)) fr = u;
        else if (!bk && /Bk\\./i.test(u)) bk = u;
        else if (!fr) fr = u;
      });
      cards.push({
        cardNumber: num,
        title: num ? (player || 'Card') + ' #' + num : player,
        player: player,
        team: team,
        notes: notes,
        tcdbUrl: url,
        frontImageUrl: fr,
        backImageUrl: bk,
        estimatedValue: priceCell ? parsePrice(priceCell) : 0,
      });
    });

    function cleanHeading(s) {
      return (s || '')
        .replace(/\\s*\\|\\s*Trading Card Database.*$/i, '')
        .replace(/\\s*[-\\u2013\\u2014]\\s*Trading Card Database.*$/i, '')
        .replace(/\\s*[-\\u2013\\u2014|]\\s*TCDB.*$/i, '')
        .replace(/^Checklist\\s*[-\\u2013\\u2014|:]\\s*/i, '')
        .replace(/\\s*[-\\u2013\\u2014|:]\\s*Checklist\\b.*$/i, '')
        .replace(/\\s*\\bChecklist\\s*$/i, '')
        .replace(/\\s*[-\\u2013\\u2014|]\\s*Page\\s+\\d+(?:\\s+of\\s+\\d+)?\\s*$/i, '')
        .replace(/^[-\\u2013\\u2014|:\\s]+|[-\\u2013\\u2014|:\\s]+$/g, '')
        .replace(/\\s+/g, ' ')
        .trim();
    }
    function isGenericHeading(s) {
      var low = (s || '').toLowerCase();
      if (!low || low.length < 3) return true;
      if (/^(18[6-9]\\d|19\\d{2}|20[0-3]\\d)$/.test(low)) return true;
      return /^(trading card database|tcdb|tcdb checklist|tcdb card checklist|checklist|card checklist|imported checklist|base set|cards|page \\d+|baseball|basketball|football|hockey|soccer|wrestling|mma|racing|tennis|golf|gaming|non-sport|multi-sport)$/.test(low);
    }
    function slugToTitle(rawSlug) {
      var decoded = rawSlug || '';
      try { decoded = decodeURIComponent(decoded); } catch (e) {}
      return cleanHeading(
        decoded
          .replace(/\\.[a-z]{2,4}$/i, '')
          .replace(/[_-]+/g, ' ')
          .replace(/\\b(18[6-9]\\d|19\\d{2}|20[0-3]\\d)\\s+(\\d{2})\\b/, '$1-$2')
          .replace(/\\s+/g, ' ')
          .trim()
      );
    }
    function titleFromUrlSlug(urlStr) {
      var m = (urlStr || '').match(/\\/sid\\/\\d+\\/([^/?#]+)/i);
      if (!m || !m[1] || /^cid$/i.test(m[1])) return '';
      var t = slugToTitle(m[1]);
      return t && !isGenericHeading(t) ? t : '';
    }
    function titleFromCardUrls(list) {
      var slugs = [];
      for (var i = 0; i < list.length && slugs.length < 15; i++) {
        var m = (list[i].tcdbUrl || '').match(/\\/cid\\/\\d+\\/([^/?#]+)/i);
        if (!m || !m[1]) continue;
        var decoded = m[1];
        try { decoded = decodeURIComponent(decoded); } catch (e) {}
        var parts = decoded.split(/[-_]+/).filter(Boolean);
        if (parts.length >= 3) slugs.push(parts);
      }
      if (slugs.length < 2) return '';
      var prefix = slugs[0].slice();
      for (var s = 1; s < slugs.length; s++) {
        var k = 0;
        while (k < prefix.length && k < slugs[s].length && prefix[k].toLowerCase() === slugs[s][k].toLowerCase()) {
          k++;
        }
        prefix = prefix.slice(0, k);
        if (!prefix.length) break;
      }
      while (prefix.length > 0 && /^#?\\d+[A-Za-z]?$/.test(prefix[prefix.length - 1])) {
        prefix.pop();
      }
      if (prefix.length < 2) return '';
      var joined = slugToTitle(prefix.join(' '));
      return joined && !isGenericHeading(joined) ? joined : '';
    }

    var setNameH1 = txt(document.querySelector('#setname-content h1'));
    var ogTitleEl = document.querySelector('meta[property="og:title"]');
    var headingCandidates = [];
    if (setNameH1) headingCandidates.push(setNameH1);
    Array.prototype.forEach.call(document.querySelectorAll('h1'), function (el) {
      var t = txt(el);
      if (t && headingCandidates.indexOf(t) < 0) headingCandidates.push(t);
    });
    if (ogTitleEl && ogTitleEl.getAttribute('content')) {
      headingCandidates.push(ogTitleEl.getAttribute('content'));
    }
    if (document.title) headingCandidates.push(document.title);
    Array.prototype.forEach.call(document.querySelectorAll('h2'), function (el) {
      var t = txt(el);
      if (t) headingCandidates.push(t);
    });
    var bc = document.querySelector('nav[aria-label="breadcrumb" i], .breadcrumb');
    if (bc) {
      var bcLinks = bc.querySelectorAll('a');
      if (bcLinks.length > 0) {
        headingCandidates.push(txt(bcLinks[bcLinks.length - 1]));
      }
    }
    var urlSlugTitle = titleFromUrlSlug(location.href) || titleFromCardUrls(cards);
    if (urlSlugTitle) headingCandidates.push(urlSlugTitle);

    var title = '';
    for (var hi = 0; hi < headingCandidates.length; hi++) {
      var cand = cleanHeading(headingCandidates[hi]);
      if (cand && !isGenericHeading(cand)) {
        title = cand;
        break;
      }
    }
    if (!title) {
      title = urlSlugTitle || cleanHeading(headingCandidates[0] || document.title) || 'TCDB Checklist';
    }

    var sport = extractBreadcrumbGenre();
    var releaseYear = 0;
    var publisher = '';

    // 1st word of the Checklist Title is typically the Year (e.g. "1989" or "1993-94")
    var leadingYrM = title.match(/^(18[6-9]\\d|19\\d{2}|20[0-3]\\d)(?:[-/]\\d{2,4})?\\b/);
    if (leadingYrM && leadingYrM[1]) {
      releaseYear = parseInt(leadingYrM[1], 10) || 0;
    }

    if (bc) {
      if (!sport) {
        var spAnchor = bc.querySelector('a[href*="/sp/"]');
        if (spAnchor) {
          var spM = (spAnchor.getAttribute('href') || '').match(/\\/sp\\/([^/?#]+)/i);
          if (spM && spM[1]) {
            try { sport = decodeURIComponent(spM[1]); } catch (e) { sport = spM[1]; }
          }
        }
      }
      if (!releaseYear) {
        var yrAnchor = bc.querySelector('a[href*="/Year/"]');
        if (yrAnchor) {
          var yrM = (yrAnchor.getAttribute('href') || '').match(/\\/Year\\/(18[6-9]\\d|19\\d{2}|20[0-3]\\d)\\b/i);
          if (yrM && yrM[1]) releaseYear = parseInt(yrM[1], 10) || 0;
        }
      }
    }

    if (!sport) {
      for (var ci = 0; ci < cards.length; ci++) {
        var imUrl = cards[ci].frontImageUrl || cards[ci].backImageUrl || '';
        var imM = imUrl.match(/\\/Images\\/Cards\\/([A-Za-z0-9\\-_]+)\\//i);
        if (imM && imM[1]) {
          sport = imM[1];
          break;
        }
      }
    }
    if (!sport) {
      Array.prototype.some.call(document.images || [], function (im) {
        var src = im.currentSrc || im.src || '';
        var m = src.match(/\\/Images\\/Cards\\/([A-Za-z0-9\\-_]+)\\//i);
        if (m && m[1]) {
          sport = m[1];
          return true;
        }
        return false;
      });
    }

    if (!releaseYear) {
      var titleYr = title.match(/\\b(18[6-9]\\d|19\\d{2}|20[0-3]\\d)\\b/);
      if (titleYr && titleYr[1]) releaseYear = parseInt(titleYr[1], 10) || 0;
    }

    function detectPublisherFromTitle(t) {
      if (!t) return '';
      var multiWord = [
        'Wizards of the Coast', 'The Pok\\u00e9mon Company', 'Ted Williams Card Company',
        'Legend Story Studios', 'Historic Autographs', "Collector's Edge", 'Collector\\u2019s Edge',
        'Collectors Edge', 'Signature Rookies', 'Philadelphia Gum', 'Dynamic Forces',
        'Comic Images', 'Wonder Bread', 'Action Packed', 'Royal Rookies', 'Diamond Stars',
        'In The Game', 'Score Board', 'Just Minors', 'Kitchen Sink', 'Upper Deck',
        'O-Pee-Chee', 'Press Pass', 'Front Row', 'Wild Card', 'Berk Ross', 'Play Ball',
        'Pro Set', 'Pro Line', 'Red Man', 'Star Co.', "Mother's Cookies", 'Ralston Purina'
      ];
      for (var mi = 0; mi < multiWord.length; mi++) {
        var esc = multiWord[mi].replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
        if (new RegExp('(?:^|[^A-Za-z0-9])' + esc + '(?:$|[^A-Za-z0-9])', 'i').test(t)) {
          return multiWord[mi];
        }
      }
      var afterYr = t.trim().match(/^(?:18[6-9]\\d|19\\d{2}|20[0-3]\\d)(?:[-/]\\d{2,4})?\\s+(.+)$/);
      if (afterYr && afterYr[1]) {
        var toks = afterYr[1].replace(/[-\\u2013\\u2014|:]+.*$/, '').trim().split(/\\s+/).filter(Boolean);
        var w1 = (toks[0] || '').replace(/[^A-Za-z0-9&'.-]/g, '');
        if (w1.length >= 2 && !/^\\d+$/.test(w1) && !/^(baseball|basketball|football|hockey|soccer|wrestling|racing|tennis|golf|boxing|mma|ufc|gaming|non-sport|multi-sport|checklist|cards|card|series|set|complete|base|the|official)$/i.test(w1)) {
          var w2 = (toks[1] || '').replace(/[^A-Za-z0-9&'.-]/g, '');
          if (w2 && /^(co\\.?|company|corp\\.?|inc\\.?|cards?|gum|foods?|bread|entertainment|studios?|games?|comics|enterprises|collectibles|sports|press|mint|trading|bros\\.?|brothers|publishing)$/i.test(w2)) {
            return w1 + ' ' + w2;
          }
          return w1;
        }
      }
      return '';
    }

    var bodyHead = (document.body ? document.body.innerText : '').slice(0, 3500);
    var pubMatch = bodyHead.match(/(?:Manufacturer|Company|Publisher|Brand)\\s*:\\s*([A-Za-z0-9&'.\\- ]{2,45})(?:\\n|$)/i);
    if (pubMatch && pubMatch[1]) {
      publisher = pubMatch[1].trim();
    }
    if (!publisher) {
      publisher = detectPublisherFromTitle(title);
    }
    if (!publisher) {
      var companyAnchor = document.querySelector('a[href*="/Companies.cfm"], a[href*="/Brand/"]');
      if (companyAnchor) {
        var compTxt = txt(companyAnchor);
        if (compTxt && compTxt.length >= 2 && compTxt.length <= 50 && !/^(companies|brands?)$/i.test(compTxt)) {
          publisher = compTxt;
        }
      }
    }

    return Promise.resolve({
      fileName: 'cache-tcdb-checklist.json',
      summaryTitle: title || 'TCDB Checklist',
      cardCount: cards.length,
      payload: {
        source: 'cache-tcdb-bookmarklet',
        kind: 'checklist',
        checklist: {
          title: title || 'TCDB Checklist',
          seriesUrl: location.href,
          publisher: publisher || undefined,
          sport: sport || undefined,
          releaseYear: releaseYear || undefined,
          cards: cards,
        },
      },
    });
  }

  function mountPanel() {
    var root = document.createElement('div');
    root.id = PANEL_ID;
    root.style.cssText =
      'position:fixed;bottom:18px;right:18px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;';

    var minimized = false;
    try { minimized = sessionStorage.getItem(MIN_KEY) === '1'; } catch (e) {}

    var miniBtn = document.createElement('button');
    miniBtn.type = 'button';
    miniBtn.textContent = 'Cache';
    miniBtn.title = 'Open Cache TCDB Importer';
    miniBtn.style.cssText =
      'padding:8px 14px;border-radius:10px;border:1px solid #D99B26;background:#151920;color:#F1F3F5;font:700 12px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.45);';

    var box = document.createElement('div');
    box.style.cssText =
      'width:295px;background:#151920;color:#F1F3F5;border:1px solid #D99B26;border-radius:12px;padding:12px 13px;box-shadow:0 12px 32px rgba(0,0,0,0.55);';

    var header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
    var brand = document.createElement('div');
    brand.style.cssText = 'display:flex;align-items:center;gap:6px;font:700 12px/1 system-ui,sans-serif;color:#D99B26;letter-spacing:0.04em;text-transform:uppercase;';
    brand.textContent = UNIVERSAL_SITE
      ? 'Cache · ' + UNIVERSAL_SITE.label
      : (IS_CARD ? 'Cache · Card' : 'Cache · Checklist');
    var headerRight = document.createElement('div');
    headerRight.style.cssText = 'display:flex;align-items:center;gap:4px;';

    var rescanBtn = document.createElement('button');
    rescanBtn.type = 'button';
    rescanBtn.textContent = 'Rescan';
    rescanBtn.title = 'Re-read page details & artwork';
    rescanBtn.style.cssText =
      'padding:3px 7px;border-radius:6px;border:1px solid #2C3340;background:#1C212A;color:#98A2B3;font:600 10px/1.2 system-ui,sans-serif;cursor:pointer;';

    var minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.textContent = '–';
    minBtn.title = 'Minimize Cache panel';
    minBtn.style.cssText =
      'padding:3px 8px;border-radius:6px;border:1px solid #2C3340;background:#1C212A;color:#98A2B3;font:700 12px/1 system-ui,sans-serif;cursor:pointer;';

    headerRight.appendChild(rescanBtn);
    headerRight.appendChild(minBtn);
    header.appendChild(brand);
    header.appendChild(headerRight);

    var titleEl = document.createElement('div');
    titleEl.style.cssText =
      'font:600 13px/1.35 system-ui,sans-serif;color:#F1F3F5;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    titleEl.textContent = UNIVERSAL_SITE ? ('Reading ' + UNIVERSAL_SITE.label + ' page...') : 'Reading TCDB page...';

    var statusEl = document.createElement('div');
    statusEl.style.cssText = 'font:500 11px/1.4 system-ui,sans-serif;color:#98A2B3;margin-bottom:8px;';
    statusEl.textContent = UNIVERSAL_SITE
      ? 'Extracting metadata...'
      : (IS_CARD ? 'Capturing front & back images...' : 'Scanning checklist rows...');

    var colRow = document.createElement('div');
    colRow.style.cssText = UNIVERSAL_SITE ? 'display:flex;align-items:center;gap:6px;margin-bottom:8px;' : 'display:none;';
    var colLabel = document.createElement('span');
    colLabel.textContent = 'Save to:';
    colLabel.style.cssText = 'font:500 10px/1 system-ui,sans-serif;color:#98A2B3;text-transform:uppercase;letter-spacing:0.04em;flex-shrink:0;';
    var colSelect = document.createElement('select');
    colSelect.style.cssText =
      'flex:1;padding:4px 6px;border-radius:6px;border:1px solid #2C3340;background:#0D0F12;color:#F1F3F5;font:500 11px/1.2 system-ui,sans-serif;';
    [
      ['books', 'Books'],
      ['movies', 'Movies'],
      ['comics', 'Comics'],
      ['music', 'Music'],
      ['games', 'Video Games'],
      ['cards', 'Trading Cards'],
    ].forEach(function (pair) {
      var opt = document.createElement('option');
      opt.value = pair[0];
      opt.textContent = pair[1];
      colSelect.appendChild(opt);
    });
    colSelect.onchange = function () {
      overrideCollectionType = colSelect.value;
      if (latestPayload && latestPayload.kind === 'item' && latestPayload.item) {
        latestPayload.item.collectionType = overrideCollectionType;
      }
    };
    colRow.appendChild(colLabel);
    colRow.appendChild(colSelect);

    var primaryBtn = document.createElement('button');
    primaryBtn.type = 'button';
    primaryBtn.textContent = UNIVERSAL_SITE ? 'Send to Cache' : (IS_CARD ? 'Send to Cache' : 'Send Page to Cache');
    primaryBtn.style.cssText =
      'width:100%;padding:8px 12px;border-radius:8px;border:0;background:#D99B26;color:#0D0F12;font:700 12px/1.2 system-ui,sans-serif;cursor:pointer;margin-bottom:6px;';

    var openTabBtn = document.createElement('button');
    openTabBtn.type = 'button';
    openTabBtn.textContent = 'Open Cache Tab';
    openTabBtn.style.cssText =
      'display:none;width:100%;padding:7px 10px;border-radius:8px;border:1px solid #D99B26;background:#1C212A;color:#F1F3F5;font:600 11px/1.2 system-ui,sans-serif;cursor:pointer;margin-bottom:6px;';

    var subRow = document.createElement('div');
    subRow.style.cssText = 'display:flex;gap:6px;';

    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy JSON';
    copyBtn.style.cssText =
      'flex:1;padding:6px 8px;border-radius:7px;border:1px solid #2C3340;background:#1C212A;color:#F1F3F5;font:600 11px/1.2 system-ui,sans-serif;cursor:pointer;';

    var saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.textContent = 'Save .json';
    saveBtn.style.cssText =
      'flex:1;padding:6px 8px;border-radius:7px;border:1px solid #2C3340;background:#1C212A;color:#F1F3F5;font:600 11px/1.2 system-ui,sans-serif;cursor:pointer;';

    subRow.appendChild(copyBtn);
    subRow.appendChild(saveBtn);

    box.appendChild(header);
    box.appendChild(titleEl);
    box.appendChild(statusEl);
    box.appendChild(colRow);
    box.appendChild(primaryBtn);
    box.appendChild(openTabBtn);
    box.appendChild(subRow);

    function syncVisibility() {
      box.style.display = minimized ? 'none' : 'block';
      miniBtn.style.display = minimized ? 'block' : 'none';
      try { sessionStorage.setItem(MIN_KEY, minimized ? '1' : '0'); } catch (e) {}
    }

    minBtn.onclick = function () { minimized = true; syncVisibility(); };
    miniBtn.onclick = function () { minimized = false; syncVisibility(); };

    var scanSeq = 0;
    var bestReadyScore = -1;
    var lastScannedUrl = location.href;
    var autoRetryTimers = [];
    var domObserver = null;
    var domDebounce = null;
    var isDynamicComicSite = !!(UNIVERSAL_SITE && (UNIVERSAL_SITE.id === 'covrprice' || UNIVERSAL_SITE.id === 'comicvine'));

    function stopAutoRescans() {
      autoRetryTimers.forEach(function (id) { clearTimeout(id); });
      autoRetryTimers = [];
      if (domDebounce) { clearTimeout(domDebounce); domDebounce = null; }
      if (domObserver) {
        try { domObserver.disconnect(); } catch (e) {}
        domObserver = null;
      }
    }

    function refreshData(opts) {
      var isAuto = !!(opts && opts.auto);
      var mySeq = ++scanSeq;
      if (!isAuto) {
        primaryBtn.disabled = true;
        primaryBtn.style.opacity = '0.6';
        openTabBtn.style.display = 'none';
        statusEl.textContent = UNIVERSAL_SITE
          ? 'Extracting metadata...'
          : (IS_CARD ? 'Capturing front & back images...' : 'Scanning checklist rows...');
      }
      var runner = UNIVERSAL_SITE
        ? extractUniversalSitePayload(UNIVERSAL_SITE, overrideCollectionType)
        : (IS_CARD ? extractCardPayload() : extractChecklistPayload());
      return runner.then(function (res) {
        if (mySeq !== scanSeq) return res;
        var nextScore = typeof res.readyScore === 'number' ? res.readyScore : 0;
        // Never replace a richer auto-captured snapshot with a worse mid-render snapshot
        if (isAuto && latestPayload && bestReadyScore > nextScore) {
          return res;
        }
        bestReadyScore = nextScore;
        latestPayload = res.payload;
        latestFileName = res.fileName;
        titleEl.textContent = res.summaryTitle;
        if (UNIVERSAL_SITE) {
          var it = res.item || {};
          colSelect.value = overrideCollectionType || it.collectionType || UNIVERSAL_SITE.defaultCollection;
          var bits = [];
          if (it.releaseYear) bits.push(String(it.releaseYear));
          if (it.estimatedValue) bits.push('$' + Number(it.estimatedValue).toFixed(2));
          if (it.format) bits.push(it.format);
          if (it.barcode) bits.push(it.barcode);
          else if (it.externalId) bits.push(it.externalId);
          if (it.coverUrl) bits.push(res.coverCaptured || String(it.coverUrl).indexOf('data:image/') === 0 ? 'Cover captured' : 'Cover ready');
          var targetScore = typeof res.readyTarget === 'number' ? res.readyTarget : 0;
          var stillLoading = isDynamicComicSite && targetScore > 0 && nextScore < targetScore && res.readyMissing;
          if (stillLoading && isAuto) {
            bits.push('syncing ' + res.readyMissing + '...');
          }
          statusEl.textContent = bits.length > 0 ? bits.join(' · ') : 'Ready to send to Cache';
          statusEl.style.color = stillLoading ? '#D99B26' : '#34D399';
          primaryBtn.disabled = false;
          primaryBtn.style.opacity = '1';
          if (isDynamicComicSite && targetScore > 0 && nextScore >= targetScore) {
            stopAutoRescans();
          }
        } else if (IS_CARD) {
          var badges = [];
          badges.push(res.frontCaptured ? 'Front ready' : 'Front URL only');
          if (res.backCaptured) badges.push('Back ready');
          else if (res.payload.card.backImageUrl) badges.push('Back URL only');
          statusEl.textContent = badges.join(' · ');
          statusEl.style.color = res.frontCaptured || res.backCaptured ? '#34D399' : '#D99B26';
          primaryBtn.disabled = false;
          primaryBtn.style.opacity = '1';
        } else {
          if (res.cardCount > 0) {
            statusEl.textContent = res.cardCount + ' cards found on this page';
            statusEl.style.color = '#34D399';
            primaryBtn.disabled = false;
            primaryBtn.style.opacity = '1';
          } else {
            statusEl.textContent = 'No card rows found on this page yet';
            statusEl.style.color = '#D99B26';
            primaryBtn.disabled = true;
            primaryBtn.style.opacity = '0.5';
          }
        }
        return res;
      });
    }

    function scheduleHydrationRescans() {
      stopAutoRescans();
      if (!isDynamicComicSite) return;
      [700, 1600, 3000, 5000].forEach(function (ms) {
        autoRetryTimers.push(setTimeout(function () { refreshData({ auto: true }); }, ms));
      });
      if (typeof MutationObserver === 'function' && document.body) {
        domObserver = new MutationObserver(function () {
          if (domDebounce) clearTimeout(domDebounce);
          domDebounce = setTimeout(function () {
            refreshData({ auto: true });
          }, 450);
        });
        try {
          domObserver.observe(document.body, { childList: true, subtree: true });
        } catch (e) {}
        autoRetryTimers.push(setTimeout(stopAutoRescans, 10000));
      }
    }

    rescanBtn.onclick = function () {
      bestReadyScore = -1;
      refreshData({ auto: false });
    };

    function openCacheWindowFallback() {
      if (!latestPayload) return;
      clearBridgeTimers();
      pendingSend = {
        payload: latestPayload,
        onAck: function () {
          statusEl.textContent = 'Sent to Cache!';
          statusEl.style.color = '#34D399';
          primaryBtn.textContent = 'Sent ✓ (Send Again)';
          openTabBtn.style.display = 'none';
        },
      };
      var w = window.open(CACHE_APP_URL + '/?tcdb_import=1', 'cache_tcdb_bridge');
      if (!w) {
        pendingSend = null;
        statusEl.textContent = 'Popup blocked — already copied! Switch to Cache & click Paste.';
        statusEl.style.color = '#D99B26';
        return;
      }
      bridgeWin = w;
      try { bridgeWin.focus(); } catch (e) {}
      statusEl.textContent = 'Opened Cache tab...';
      statusEl.style.color = '#D99B26';
      [250, 800, 1800, 3500].forEach(function (ms) {
        bridgeTimers.push(setTimeout(postPayloadToCache, ms));
      });
    }

    openTabBtn.onclick = openCacheWindowFallback;

    primaryBtn.onclick = function () {
      var ensure = latestPayload ? Promise.resolve() : refreshData();
      ensure.then(function () {
        if (!latestPayload) return;
        var jsonStr = JSON.stringify(latestPayload);
        // Always copy to clipboard silently as a zero-effort backup
        copyString(jsonStr);

        openTabBtn.style.display = 'none';
        statusEl.textContent = 'Sending to your open Cache tab...';
        statusEl.style.color = '#D99B26';

        // Primary path: push straight into the already-open Cache tab (no new window, no re-login!)
        pushToOpenCacheTab(
          latestPayload,
          function () {
            statusEl.textContent = 'Sent to open Cache tab! Switch tabs to review & save.';
            statusEl.style.color = '#34D399';
            primaryBtn.textContent = 'Sent ✓ (Send Again)';
          },
          function () {
            statusEl.textContent = 'No open Cache tab found — copied to clipboard (or open Cache below).';
            statusEl.style.color = '#D99B26';
            openTabBtn.style.display = 'block';
          }
        );
      });
    };

    copyBtn.onclick = function () {
      var ensure = latestPayload ? Promise.resolve() : refreshData();
      ensure.then(function () {
        if (!latestPayload) return;
        copyString(JSON.stringify(latestPayload)).then(function (ok) {
          statusEl.textContent = ok
            ? 'Copied! Switch to Cache and click Paste.'
            : 'Clipboard blocked — use Save .json instead.';
          statusEl.style.color = ok ? '#34D399' : '#D99B26';
        });
      });
    };

    saveBtn.onclick = function () {
      var ensure = latestPayload ? Promise.resolve() : refreshData();
      ensure.then(function () {
        if (!latestPayload) return;
        downloadJson(JSON.stringify(latestPayload), latestFileName);
        statusEl.textContent = 'Saved ' + latestFileName + ' — open via Import HTML / JSON.';
        statusEl.style.color = '#34D399';
      });
    };

    root.appendChild(miniBtn);
    root.appendChild(box);
    document.body.appendChild(root);
    syncVisibility();

    refreshData({ auto: isDynamicComicSite });
    if (IS_CARD || isDynamicComicSite) {
      window.addEventListener('load', function () {
        refreshData({ auto: isDynamicComicSite });
      }, { once: true });
    }
    if (isDynamicComicSite) {
      scheduleHydrationRescans();
      setInterval(function () {
        if (location.href !== lastScannedUrl) {
          lastScannedUrl = location.href;
          bestReadyScore = -1;
          latestPayload = null;
          primaryBtn.textContent = 'Send to Cache';
          var detected = detectUniversalSite();
          if (detected) {
            UNIVERSAL_SITE = detected;
            refreshData({ auto: true });
            scheduleHydrationRescans();
          }
        }
      }, 1000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountPanel, { once: true });
  } else {
    mountPanel();
  }
})();
`;
}

export function buildUniversalConsoleScript(cacheAppUrl: string): string {
  return buildTcdbCompanionScript(normalizeCacheAppUrl(cacheAppUrl), 'extension');
}

export function buildTcdbUserscript(cacheAppUrl: string): string {
  const safeUrl = normalizeCacheAppUrl(cacheAppUrl);
  const cacheMatch = toBrowserMatchPattern(safeUrl);
  const matchLines = [...UNIVERSAL_SITE_MATCH_PATTERNS, cacheMatch]
    .map((p) => `// @match        ${p}`)
    .join('\n');
  const header = `// ==UserScript==
// @name         Cache — Universal Auto-Importer
// @namespace    cache-collection-manager
// @version      ${AUTO_IMPORTER_VERSION}
// @description  Opens a floating Cache bar on TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, CovrPrice, and TCDB pages and sends items directly into your already-open Cache tab.
${matchLines}
// @grant        GM_setClipboard
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

// Target Cache app: ${safeUrl}
`;
  return header + buildTcdbCompanionScript(safeUrl, 'userscript');
}

export function buildTcdbExtensionFiles(cacheAppUrl: string): Array<{ name: string; content: string }> {
  const safeUrl = normalizeCacheAppUrl(cacheAppUrl);
  const cacheMatch = toBrowserMatchPattern(safeUrl);
  const manifest = JSON.stringify(
    {
      manifest_version: 3,
      name: 'Cache Universal Auto-Importer',
      version: AUTO_IMPORTER_VERSION,
      description:
        'Adds a floating Cache bar to TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, CovrPrice, and TCDB pages and sends items straight into your already-open Cache tab.',
      permissions: ['storage'],
      content_scripts: [
        {
          matches: [...UNIVERSAL_SITE_MATCH_PATTERNS],
          js: ['content.js'],
          run_at: 'document_idle',
        },
        {
          matches: [cacheMatch],
          js: ['cache-bridge.js'],
          run_at: 'document_start',
          all_frames: true,
        },
      ],
    },
    null,
    2
  );

  const readme = `Cache — Universal Auto-Importer v${AUTO_IMPORTER_VERSION} (Chrome / Edge / Brave Extension)
Target Cache URL: ${safeUrl}

Supported Sites:
- TMDB (themoviedb.org/movie/*, /tv/*)
- IMDb (imdb.com/title/tt*)
- Amazon (amazon.*/dp/*, /gp/product/*)
- Discogs (discogs.com/release/*, /master/*)
- Google Books & Google Play Books
- Comic Vine (issue 4000-* & volume 4050-* pages)
- Open Library (openlibrary.org/books/*, /works/*, /isbn/*)
- IGDB (igdb.com/games/*)
- CovrPrice (covrprice.com/issue/*)
- TCDB (tcdb.com/ViewCard.cfm*, Checklist.cfm*)

Quick 3-step install (or update):
1. Unzip this archive so you have the "cache-auto-importer-extension" folder.
2. Open chrome://extensions (or edge://extensions / brave://extensions) and turn ON "Developer mode" (top-right).
3. Click "Load unpacked" and select the "cache-auto-importer-extension" folder (if updating, remove the old version first or replace the files and click Reload).

How to use:
- Keep Cache open and signed in in one browser tab.
- Visit any supported item page.
- Click "Send to Cache" on the floating Cache bar — it pushes the item (cover, details, barcode/ID, and source URL) straight into your ALREADY-OPEN Cache tab without opening a new window or asking you to log in again.
`;

  return [
    { name: 'cache-auto-importer-extension/manifest.json', content: manifest },
    { name: 'cache-auto-importer-extension/content.js', content: buildTcdbCompanionScript(safeUrl, 'extension') },
    { name: 'cache-auto-importer-extension/cache-bridge.js', content: buildChromeCacheBridgeScript(safeUrl) },
    { name: 'cache-auto-importer-extension/README.txt', content: readme },
  ];
}

// ---- Minimal standards-compliant uncompressed PKZIP builder (zero dependencies) ----

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildUncompressedZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadTcdbUserscript(cacheAppUrl: string) {
  const script = buildTcdbUserscript(cacheAppUrl);
  triggerBlobDownload(new Blob([script], { type: 'text/javascript;charset=utf-8' }), 'cache-auto-importer.user.js');
}

export function downloadTcdbChromeExtensionZip(cacheAppUrl: string) {
  const files = buildTcdbExtensionFiles(cacheAppUrl);
  const zipBytes = buildUncompressedZip(files);
  const arrayBuf = zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength) as ArrayBuffer;
  triggerBlobDownload(new Blob([arrayBuf], { type: 'application/zip' }), 'cache-auto-importer-extension.zip');
}
