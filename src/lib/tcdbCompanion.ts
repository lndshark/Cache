/**
 * Generates an auto-loading TCDB browser companion packaged as either:
 *  1) A Tampermonkey / Violentmonkey userscript (.user.js)
 *  2) A Manifest V3 Chrome / Edge / Brave extension (.zip)
 *
 * The companion activates automatically on tcdb.com ViewCard.cfm and Checklist.cfm
 * pages, captures front & back card images locally via same-origin canvas, and pushes
 * the card or checklist straight into Cache with one click via an origin-locked
 * postMessage handshake (plus 1-click Copy and Save .json fallbacks).
 */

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

export function buildTcdbCompanionScript(
  cacheAppUrl: string,
  mode: 'userscript' | 'extension'
): string {
  const safeAppUrl = normalizeCacheAppUrl(cacheAppUrl);
  const safeOrigin = new URL(safeAppUrl).origin;
  const serializedAppUrl = JSON.stringify(safeAppUrl);
  const serializedOrigin = JSON.stringify(safeOrigin);
  const isUserscript = mode === 'userscript';

  return `(function () {
  'use strict';

  var CACHE_APP_URL = ${serializedAppUrl};
  var CACHE_ORIGIN = ${serializedOrigin};
  var HOST = location.hostname.toLowerCase();
  if (HOST !== 'tcdb.com' && HOST !== 'www.tcdb.com') return;

  var PATH = location.pathname;
  var IS_CARD = /\\/ViewCard\\.cfm/i.test(PATH);
  var IS_CHECKLIST = /\\/Checklist\\.cfm/i.test(PATH);
  if (!IS_CARD && !IS_CHECKLIST) return;
  if (document.getElementById('cache-tcdb-companion')) return;

  var PANEL_ID = 'cache-tcdb-companion';
  var MIN_KEY = 'cache_tcdb_companion_min';
  var pendingSend = null;
  var bridgeWin = null;
  var bridgeTimers = [];
  var latestPayload = null;
  var latestFileName = 'cache-tcdb.json';

  function txt(el) {
    return el ? (el.textContent || '').replace(/\\s+/g, ' ').trim() : '';
  }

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

  function parsePrice(str) {
    var m = (str || '').match(/\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)/);
    return m ? parseFloat(m[1].replace(/,/g, '')) || 0 : 0;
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
    var pm = bodyText.match(/(?:Median|Average|Avg|Est\\.?\\s*Value|Price)[^\\n$]{0,40}\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/i);
    var estimatedValue = pm ? parsePrice(pm[0]) : 0;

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

    var title = (txt(document.querySelector('h1')) || document.title || 'TCDB Checklist')
      .replace(/\\s*\\|\\s*Trading Card Database.*$/i, '')
      .replace(/\\s*-?\\s*Checklist\\s*$/i, '')
      .trim();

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
      'width:290px;background:#151920;color:#F1F3F5;border:1px solid #D99B26;border-radius:12px;padding:12px 13px;box-shadow:0 12px 32px rgba(0,0,0,0.55);';

    var header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
    var brand = document.createElement('div');
    brand.style.cssText = 'display:flex;align-items:center;gap:6px;font:700 12px/1 system-ui,sans-serif;color:#D99B26;letter-spacing:0.04em;text-transform:uppercase;';
    brand.textContent = IS_CARD ? 'Cache · Card' : 'Cache · Checklist';
    var headerRight = document.createElement('div');
    headerRight.style.cssText = 'display:flex;align-items:center;gap:4px;';

    var rescanBtn = document.createElement('button');
    rescanBtn.type = 'button';
    rescanBtn.textContent = 'Rescan';
    rescanBtn.title = 'Re-read card details & images';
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
    titleEl.textContent = 'Reading TCDB page...';

    var statusEl = document.createElement('div');
    statusEl.style.cssText = 'font:500 11px/1.4 system-ui,sans-serif;color:#98A2B3;margin-bottom:10px;';
    statusEl.textContent = IS_CARD ? 'Capturing front & back images...' : 'Scanning checklist rows...';

    var primaryBtn = document.createElement('button');
    primaryBtn.type = 'button';
    primaryBtn.textContent = IS_CARD ? 'Send to Cache' : 'Send Page to Cache';
    primaryBtn.style.cssText =
      'width:100%;padding:8px 12px;border-radius:8px;border:0;background:#D99B26;color:#0D0F12;font:700 12px/1.2 system-ui,sans-serif;cursor:pointer;margin-bottom:6px;';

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
    box.appendChild(primaryBtn);
    box.appendChild(subRow);

    function syncVisibility() {
      box.style.display = minimized ? 'none' : 'block';
      miniBtn.style.display = minimized ? 'block' : 'none';
      try { sessionStorage.setItem(MIN_KEY, minimized ? '1' : '0'); } catch (e) {}
    }

    minBtn.onclick = function () { minimized = true; syncVisibility(); };
    miniBtn.onclick = function () { minimized = false; syncVisibility(); };

    function refreshData() {
      primaryBtn.disabled = true;
      primaryBtn.style.opacity = '0.6';
      statusEl.textContent = IS_CARD ? 'Capturing front & back images...' : 'Scanning checklist rows...';
      var runner = IS_CARD ? extractCardPayload() : extractChecklistPayload();
      return runner.then(function (res) {
        latestPayload = res.payload;
        latestFileName = res.fileName;
        titleEl.textContent = res.summaryTitle;
        if (IS_CARD) {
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

    rescanBtn.onclick = function () { refreshData(); };

    primaryBtn.onclick = function () {
      var ensure = latestPayload ? Promise.resolve() : refreshData();
      ensure.then(function () {
        if (!latestPayload) return;
        var jsonStr = JSON.stringify(latestPayload);
        // Copy to clipboard in parallel as an effortless fallback
        copyString(jsonStr);

        clearBridgeTimers();
        pendingSend = {
          payload: latestPayload,
          onAck: function () {
            statusEl.textContent = 'Sent to Cache!';
            statusEl.style.color = '#34D399';
            primaryBtn.textContent = 'Sent ✓ (Send Again)';
          },
        };

        var targetUrl = CACHE_APP_URL + '/?tcdb_import=1';
        var w = window.open(targetUrl, 'cache_tcdb_bridge');
        if (!w) {
          pendingSend = null;
          statusEl.textContent = 'Popup blocked — copied to clipboard! Click Paste in Cache.';
          statusEl.style.color = '#D99B26';
          return;
        }
        bridgeWin = w;
        try { bridgeWin.focus(); } catch (e) {}
        statusEl.textContent = 'Sending to Cache... (also copied to clipboard)';
        statusEl.style.color = '#D99B26';

        [250, 800, 1800, 3500].forEach(function (ms) {
          bridgeTimers.push(setTimeout(postPayloadToCache, ms));
        });
        bridgeTimers.push(setTimeout(function () {
          if (pendingSend) {
            pendingSend = null;
            statusEl.textContent = 'Opened Cache (copied to clipboard as backup).';
          }
        }, 12000));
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

    // Give TCDB images a moment if still finishing load, then scan automatically
    refreshData();
    if (IS_CARD) {
      window.addEventListener('load', function () { refreshData(); }, { once: true });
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

export function buildTcdbUserscript(cacheAppUrl: string): string {
  const safeUrl = normalizeCacheAppUrl(cacheAppUrl);
  const header = `// ==UserScript==
// @name         Cache — TCDB Card & Checklist Importer
// @namespace    cache-collection-manager
// @version      1.0.0
// @description  Opens a floating Cache bar on tcdb.com card and checklist pages for 1-click Send to Cache with local front & back scan capture.
// @match        https://www.tcdb.com/ViewCard.cfm*
// @match        https://tcdb.com/ViewCard.cfm*
// @match        https://www.tcdb.com/Checklist.cfm*
// @match        https://tcdb.com/Checklist.cfm*
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==

// Target Cache app: ${safeUrl}
`;
  return header + buildTcdbCompanionScript(safeUrl, 'userscript');
}

export function buildTcdbExtensionFiles(cacheAppUrl: string): Array<{ name: string; content: string }> {
  const safeUrl = normalizeCacheAppUrl(cacheAppUrl);
  const manifest = JSON.stringify(
    {
      manifest_version: 3,
      name: 'Cache TCDB Importer',
      version: '1.0.0',
      description:
        'Adds a floating Cache import panel to tcdb.com card and checklist pages for 1-click Send to Cache with front & back image capture.',
      content_scripts: [
        {
          matches: [
            'https://www.tcdb.com/ViewCard.cfm*',
            'https://tcdb.com/ViewCard.cfm*',
            'https://www.tcdb.com/Checklist.cfm*',
            'https://tcdb.com/Checklist.cfm*',
          ],
          js: ['content.js'],
          run_at: 'document_idle',
        },
      ],
    },
    null,
    2
  );

  const readme = `Cache — TCDB Card & Checklist Importer (Chrome / Edge / Brave Extension)
Target Cache URL: ${safeUrl}

Quick 3-step install:
1. Unzip this archive so you have the "cache-tcdb-extension" folder.
2. Open chrome://extensions (or edge://extensions / brave://extensions) and turn ON "Developer mode" (top-right).
3. Click "Load unpacked" and select the "cache-tcdb-extension" folder.

How to use:
- Visit any card (ViewCard.cfm) or set checklist (Checklist.cfm) on tcdb.com.
- The floating Cache bar opens automatically in the bottom-right corner and captures front & back card scans.
- Click "Send to Cache" to open/focus Cache with the card or checklist pre-filled automatically.
- Or click "Copy JSON" / "Save .json" anytime.
`;

  return [
    { name: 'cache-tcdb-extension/manifest.json', content: manifest },
    { name: 'cache-tcdb-extension/content.js', content: buildTcdbCompanionScript(safeUrl, 'extension') },
    { name: 'cache-tcdb-extension/README.txt', content: readme },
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

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression: 0 (STORE)
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5421, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central dir signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // Extra len
    cv.setUint16(32, 0, true); // Comment len
    cv.setUint16(34, 0, true); // Disk start
    cv.setUint16(36, 0, true); // Internal attrs
    cv.setUint32(38, 0, true); // External attrs
    cv.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);

  // End of central directory record (22 bytes)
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
  triggerBlobDownload(new Blob([script], { type: 'text/javascript;charset=utf-8' }), 'cache-tcdb-importer.user.js');
}

export function downloadTcdbChromeExtensionZip(cacheAppUrl: string) {
  const files = buildTcdbExtensionFiles(cacheAppUrl);
  const zipBytes = buildUncompressedZip(files);
  const arrayBuf = zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength) as ArrayBuffer;
  triggerBlobDownload(new Blob([arrayBuf], { type: 'application/zip' }), 'cache-tcdb-extension.zip');
}
