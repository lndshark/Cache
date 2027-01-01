/**
 * Match patterns and browser-side DOM/JSON-LD extractors for the Universal Cache Auto-Importer.
 * Supports: TCDB, TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, and CovrPrice.
 *
 * The extractor code is emitted directly inside the Tampermonkey userscript and Chrome MV3
 * extension content script so it runs inside the user's own signed-in browser tab with zero
 * server-side scraping of protected sites like Amazon, IMDb, or CovrPrice.
 */

export const AUTO_IMPORTER_VERSION = '2.3.0';

export const UNIVERSAL_SITE_MATCH_PATTERNS: readonly string[] = [
  // TCDB (existing card & checklist support)
  'https://www.tcdb.com/ViewCard.cfm*',
  'https://tcdb.com/ViewCard.cfm*',
  'https://www.tcdb.com/Checklist.cfm*',
  'https://tcdb.com/Checklist.cfm*',
  // TMDB
  'https://www.themoviedb.org/movie/*',
  'https://themoviedb.org/movie/*',
  'https://www.themoviedb.org/tv/*',
  'https://themoviedb.org/tv/*',
  // IMDb
  'https://www.imdb.com/title/tt*',
  'https://imdb.com/title/tt*',
  'https://m.imdb.com/title/tt*',
  // Amazon (major global storefronts)
  'https://www.amazon.com/dp/*',
  'https://www.amazon.com/*/dp/*',
  'https://www.amazon.com/gp/product/*',
  'https://amazon.com/dp/*',
  'https://amazon.com/*/dp/*',
  'https://www.amazon.co.uk/dp/*',
  'https://www.amazon.co.uk/*/dp/*',
  'https://www.amazon.co.uk/gp/product/*',
  'https://www.amazon.ca/dp/*',
  'https://www.amazon.ca/*/dp/*',
  'https://www.amazon.ca/gp/product/*',
  'https://www.amazon.de/dp/*',
  'https://www.amazon.de/*/dp/*',
  'https://www.amazon.fr/dp/*',
  'https://www.amazon.fr/*/dp/*',
  'https://www.amazon.co.jp/dp/*',
  'https://www.amazon.co.jp/*/dp/*',
  'https://www.amazon.com.au/dp/*',
  'https://www.amazon.com.au/*/dp/*',
  'https://www.amazon.es/dp/*',
  'https://www.amazon.es/*/dp/*',
  'https://www.amazon.it/dp/*',
  'https://www.amazon.it/*/dp/*',
  'https://www.amazon.com.mx/dp/*',
  'https://www.amazon.com.mx/*/dp/*',
  'https://www.amazon.in/dp/*',
  'https://www.amazon.in/*/dp/*',
  // Discogs
  'https://www.discogs.com/release/*',
  'https://www.discogs.com/*/release/*',
  'https://discogs.com/release/*',
  'https://www.discogs.com/master/*',
  'https://www.discogs.com/*/master/*',
  'https://discogs.com/master/*',
  // Google Books & Play Books
  'https://books.google.com/books*',
  'https://books.google.co.uk/books*',
  'https://books.google.ca/books*',
  'https://books.google.com.au/books*',
  'https://books.google.de/books*',
  'https://books.google.fr/books*',
  'https://books.google.es/books*',
  'https://books.google.it/books*',
  'https://books.google.co.jp/books*',
  'https://play.google.com/store/books/*',
  // Comic Vine (runtime checks for 4000- / 4050- IDs in pathname)
  'https://comicvine.gamespot.com/*',
  // Open Library
  'https://openlibrary.org/books/*',
  'https://openlibrary.org/works/*',
  'https://openlibrary.org/isbn/*',
  'https://www.openlibrary.org/books/*',
  'https://www.openlibrary.org/works/*',
  'https://www.openlibrary.org/isbn/*',
  // IGDB
  'https://www.igdb.com/games/*',
  'https://igdb.com/games/*',
  // CovrPrice
  'https://covrprice.com/issue/*',
  'https://www.covrprice.com/issue/*',
];

/**
 * Self-contained ES5 JS snippet defining `detectUniversalSite()` and
 * `extractUniversalSitePayload(site)` inside the injected browser companion.
 */
export const UNIVERSAL_EXTRACTORS_JS = `
  function metaContent(selector) {
    var el = document.querySelector(selector);
    return el ? (el.getAttribute('content') || '').replace(/\\s+/g, ' ').trim() : '';
  }

  function cleanYearStr(raw) {
    if (!raw) return 0;
    var m = String(raw).match(/\\b(18\\d{2}|19\\d{2}|20[0-3]\\d)\\b/);
    return m ? parseInt(m[1], 10) || 0 : 0;
  }

  function safeAbsUrl(raw) {
    if (!raw) return '';
    try {
      var u = new URL(String(raw), location.origin);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      return u.toString();
    } catch (e) {
      return '';
    }
  }

  function readJsonLdObjects() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('script[type="application/ld+json"]'), function (s) {
      try {
        var parsed = JSON.parse(s.textContent || '');
        if (Array.isArray(parsed)) {
          parsed.forEach(function (x) { if (x && typeof x === 'object') out.push(x); });
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed['@graph'])) {
            parsed['@graph'].forEach(function (x) { if (x && typeof x === 'object') out.push(x); });
          } else {
            out.push(parsed);
          }
        }
      } catch (e) {}
    });
    return out;
  }

  function listNames(val, max) {
    if (!val) return '';
    var arr = Array.isArray(val) ? val : [val];
    var out = [];
    for (var i = 0; i < arr.length && out.length < (max || 4); i++) {
      var x = arr[i];
      var name = typeof x === 'string' ? x : (x && x.name ? String(x.name) : '');
      name = name.replace(/\\s+/g, ' ').trim();
      if (name && out.indexOf(name) < 0) out.push(name);
    }
    return out.join(', ');
  }

  function detectUniversalSite() {
    var h = location.hostname.toLowerCase();
    var p = location.pathname;
    if ((h === 'themoviedb.org' || h === 'www.themoviedb.org') && /^\\/(movie|tv)\\/\\d+/i.test(p)) {
      return { id: 'tmdb', label: 'TMDB', defaultCollection: 'movies' };
    }
    if ((h === 'imdb.com' || h === 'www.imdb.com' || h === 'm.imdb.com') && /^\\/title\\/tt\\d+/i.test(p)) {
      return { id: 'imdb', label: 'IMDb', defaultCollection: 'movies' };
    }
    if (/^(?:www\\.|smile\\.)?amazon\\.(?:com|co\\.uk|ca|de|fr|co\\.jp|com\\.au|es|it|com\\.mx|in)$/.test(h) &&
        (/\\/(?:dp|gp\\/product)\\/[A-Z0-9]{10}\\b/i.test(p))) {
      return { id: 'amazon', label: 'Amazon', defaultCollection: 'books' };
    }
    if ((h === 'discogs.com' || h === 'www.discogs.com') && /\\/(?:release|master)\\/\\d+/i.test(p)) {
      return { id: 'discogs', label: 'Discogs', defaultCollection: 'music' };
    }
    if (/^(?:books\\.google\\.(?:com|co\\.uk|ca|com\\.au|de|fr|es|it|co\\.jp)|play\\.google\\.com)$/.test(h) &&
        (/\\/books/i.test(p) || /\\/store\\/books\\//i.test(p))) {
      return { id: 'googlebooks', label: 'Google Books', defaultCollection: 'books' };
    }
    if (h === 'comicvine.gamespot.com' && /\\b(?:4000|4050)-\\d+\\b/.test(p)) {
      return { id: 'comicvine', label: 'Comic Vine', defaultCollection: 'comics' };
    }
    if ((h === 'openlibrary.org' || h === 'www.openlibrary.org') && /^\\/(?:books\\/OL\\d+M|works\\/OL\\d+W|isbn\\/[0-9Xx\\-]+)/i.test(p)) {
      return { id: 'openlibrary', label: 'Open Library', defaultCollection: 'books' };
    }
    if ((h === 'igdb.com' || h === 'www.igdb.com') && /^\\/games\\/[a-z0-9-]+(?:\\/|$)/i.test(p)) {
      return { id: 'igdb', label: 'IGDB', defaultCollection: 'games' };
    }
    if ((h === 'covrprice.com' || h === 'www.covrprice.com') && /^\\/issue\\/[a-z0-9-]+(?:\\/|$)/i.test(p)) {
      return { id: 'covrprice', label: 'CovrPrice', defaultCollection: 'comics' };
    }
    return null;
  }

  function extractTmdb() {
    var m = location.pathname.match(/^\\/(movie|tv)\\/(\\d+)/i);
    var mediaType = m && m[1].toLowerCase() === 'tv' ? 'tv' : 'movie';
    var id = m ? m[2] : '';
    var titleEl = document.querySelector('h2 a') || document.querySelector('h1');
    var title = (txt(titleEl) || metaContent('meta[property="og:title"]') || document.title)
      .replace(/\\s*\\(\\d{4}\\)\\s*$/, '')
      .replace(/\\s*[\\u2014\\-\\|]\\s*The Movie Database.*$/i, '')
      .trim();
    var releaseYear = cleanYearStr(txt(document.querySelector('.release_date, .tag.release_date')) || document.title);
    var genres = Array.prototype.map.call(document.querySelectorAll('.genres a'), txt).filter(Boolean).slice(0, 5).join(', ');
    var creatorNames = [];
    Array.prototype.forEach.call(document.querySelectorAll('ol.people.no_image li.profile'), function (li) {
      var role = txt(li.querySelector('.character')).toLowerCase();
      if (/director|creator|showrunner/.test(role)) {
        var nm = txt(li.querySelector('a'));
        if (nm && creatorNames.indexOf(nm) < 0) creatorNames.push(nm);
      }
    });
    var studio = txt(document.querySelector('.network img[alt]')) || '';
    var netImg = document.querySelector('img.network, .network img');
    if (netImg && netImg.getAttribute('alt')) studio = netImg.getAttribute('alt').trim();
    var overview = txt(document.querySelector('.overview p')) || metaContent('meta[property="og:description"]');
    var posterEl = document.querySelector('.poster img.poster, .image_content img');
    var coverUrl = safeAbsUrl(
      (posterEl ? (posterEl.currentSrc || posterEl.getAttribute('src') || posterEl.getAttribute('data-src')) : '') ||
      metaContent('meta[property="og:image"]')
    );
    var scoreEl = document.querySelector('.user_score_chart[data-percent]');
    var pct = scoreEl ? parseFloat(scoreEl.getAttribute('data-percent') || '') : 0;
    var rating = pct > 0 ? Math.min(5, Math.max(0.5, Math.round((pct / 20) * 2) / 2)) : 0;
    var tagline = txt(document.querySelector('h3.tagline'));
    return {
      collectionType: 'movies',
      title: title || 'Untitled Movie',
      subtitle: tagline || undefined,
      creator: creatorNames.slice(0, 3).join(', ') || undefined,
      publisher: studio || undefined,
      releaseYear: releaseYear || undefined,
      format: mediaType === 'tv' ? 'TV Series' : 'Feature Film',
      genre: genres || undefined,
      rating: rating || undefined,
      coverUrl: coverUrl || undefined,
      notes: overview ? overview.slice(0, 1500) : undefined,
      sourceUrl: location.href,
      externalId: id ? mediaType + ':' + id : undefined,
      externalIdSource: 'TMDB',
      metadataSource: 'TMDB Auto-Importer',
    };
  }

  function extractImdb() {
    var lds = readJsonLdObjects();
    var ld = lds.find(function (x) { return /^(Movie|TVSeries|TVMiniSeries|VideoObject)$/i.test(String(x['@type'] || '')); }) || {};
    var m = location.pathname.match(/\\/title\\/(tt\\d+)/i);
    var imdbId = m ? m[1] : '';
    var title = String(ld.name || '').trim() ||
      txt(document.querySelector('[data-testid="hero__pageTitle"], h1')) ||
      metaContent('meta[property="og:title"]').replace(/\\s*\\([^)]*\\)\\s*[\\u2b50|].*$/, '').trim();
    var isTv = /TVSeries|TVMiniSeries/i.test(String(ld['@type'] || ''));
    var releaseYear = cleanYearStr(ld.datePublished || txt(document.querySelector('a[href*="/releaseinfo"]')) || document.title);
    var creator = listNames(isTv ? (ld.creator || ld.director) : (ld.director || ld.creator), 3);
    var genres = listNames(ld.genre, 5);
    var ratingVal = ld.aggregateRating && ld.aggregateRating.ratingValue ? parseFloat(ld.aggregateRating.ratingValue) : 0;
    var rating = ratingVal > 0 ? Math.min(5, Math.max(0.5, Math.round((ratingVal / 2) * 2) / 2)) : 0;
    var coverUrl = safeAbsUrl(ld.image || metaContent('meta[property="og:image"]'));
    var overview = String(ld.description || '').trim() || metaContent('meta[name="description"]');
    return {
      collectionType: 'movies',
      title: title || 'Untitled Title',
      creator: creator || undefined,
      releaseYear: releaseYear || undefined,
      format: isTv ? 'TV Series' : 'Feature Film',
      genre: genres || undefined,
      rating: rating || undefined,
      coverUrl: coverUrl || undefined,
      notes: overview ? overview.slice(0, 1500) : undefined,
      sourceUrl: imdbId ? 'https://www.imdb.com/title/' + imdbId + '/' : location.href,
      externalId: imdbId || undefined,
      externalIdSource: 'IMDb',
      metadataSource: 'IMDb Auto-Importer',
    };
  }

  function extractAmazon() {
    var asinM = location.pathname.match(/\\/(?:dp|gp\\/product)\\/([A-Z0-9]{10})\\b/i);
    var asin = asinM ? asinM[1].toUpperCase() : '';
    var title = txt(document.getElementById('productTitle')) ||
      txt(document.getElementById('ebooksProductTitle')) ||
      metaContent('meta[property="og:title"]').replace(/\\s*:\\s*Amazon\\..*$/i, '').trim();
    var subtitle = txt(document.getElementById('productSubtitle'));
    var bylineEl = document.getElementById('bylineInfo');
    var creator = '';
    if (bylineEl) {
      var authorLinks = bylineEl.querySelectorAll('.author a.a-link-normal, a.contributorNameID');
      if (authorLinks.length > 0) {
        creator = Array.prototype.map.call(authorLinks, txt).filter(Boolean).slice(0, 3).join(', ');
      } else {
        creator = txt(bylineEl).replace(/^(?:by|visit the|brand:|store)\\s+/i, '').replace(/\\s+store$/i, '').trim();
      }
    }

    var details = {};
    function recordDetail(k, v) {
      var key = (k || '').replace(/[\\u200E\\u200F\\u202A-\\u202E:]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
      var val = (v || '').replace(/[\\u200E\\u200F\\u202A-\\u202E]/g, '').replace(/\\s+/g, ' ').trim();
      if (key && val && !details[key]) details[key] = val;
    }
    Array.prototype.forEach.call(document.querySelectorAll('#detailBullets_feature_div li, #detailBulletsWrapper_feature_div li'), function (li) {
      var spans = li.querySelectorAll('span.a-list-item > span');
      if (spans.length >= 2) recordDetail(txt(spans[0]), txt(spans[1]));
    });
    Array.prototype.forEach.call(document.querySelectorAll('#productDetails_techSpec_section_1 tr, #productDetails_detailBullets_sections1 tr, .prodDetTable tr'), function (tr) {
      recordDetail(txt(tr.querySelector('th')), txt(tr.querySelector('td')));
    });

    function findDetail(re) {
      var keys = Object.keys(details);
      for (var i = 0; i < keys.length; i++) {
        if (re.test(keys[i])) return details[keys[i]];
      }
      return '';
    }

    var isbn13 = (findDetail(/isbn-?13/i) || '').replace(/[^0-9Xx]/g, '');
    var isbn10 = (findDetail(/isbn-?10/i) || '').replace(/[^0-9Xx]/g, '');
    var upcRaw = (findDetail(/\\b(upc|ean|gtin)\\b/i) || '').split(/[\\s,;]+/)[0] || '';
    var upc = upcRaw.replace(/[^0-9]/g, '');
    var barcode = isbn13 || isbn10 || upc || '';

    var publisherRaw = findDetail(/publisher|label|studio|manufacturer|imprint/i);
    var releaseYear = cleanYearStr(publisherRaw) || cleanYearStr(findDetail(/release date|publication date|date first available/i)) || cleanYearStr(subtitle);
    var publisher = publisherRaw.replace(/\\s*\\([^)]*\\)\\s*$/, '').replace(/;.*$/, '').trim();

    var breadcrumbs = txt(document.getElementById('wayfinding-breadcrumbs_feature_div')).toLowerCase();
    var bodyHint = (breadcrumbs + ' ' + subtitle + ' ' + title + ' ' + findDetail(/binding|format|media format|platform/i)).toLowerCase();
    var collectionType = 'books';
    if (/video games?|nintendo|playstation|xbox|ps[345]|switch|gamecube|wii|dreamcast|sega|steam/.test(breadcrumbs) ||
        /\\b(ps5|ps4|xbox series|nintendo switch|switch cartridge)\\b/.test(bodyHint)) {
      collectionType = 'games';
    } else if (/\\b(cds? & vinyl|vinyl|music|audio cd|cassette)\\b/.test(breadcrumbs)) {
      collectionType = 'music';
    } else if (/\\b(movies? & tv|blu-ray|4k|ultra hd|dvd|steelbook)\\b/.test(breadcrumbs) || /\\b(4k uhd|blu-ray|dvd)\\b/.test(bodyHint)) {
      collectionType = 'movies';
    } else if (/\\b(comics? & graphic novels?|comic book|manga|graphic novel)\\b/.test(bodyHint)) {
      collectionType = 'comics';
    } else if (/\\b(trading cards?|sports cards?|pokemon cards?|magic the gathering)\\b/.test(bodyHint)) {
      collectionType = 'cards';
    } else if (isbn13 || isbn10 || /books|kindle/.test(breadcrumbs)) {
      collectionType = 'books';
    }

    var formatRaw = findDetail(/media format|binding|format/i);
    var format = formatRaw || '';
    if (!format) {
      if (collectionType === 'books') {
        var fm = subtitle.match(/^(Hardcover|Paperback|Mass Market Paperback|Board book|Kindle Edition|Spiral-bound)/i);
        if (fm) format = fm[1];
      } else if (collectionType === 'movies') {
        var mf = (title + ' ' + subtitle).match(/(4K Ultra HD|4K UHD|Blu-ray|DVD|Steelbook)/i);
        if (mf) format = mf[1];
      } else if (collectionType === 'music') {
        var muf = (title + ' ' + subtitle).match(/(Vinyl|LP|Audio CD|CD|Cassette)/i);
        if (muf) format = muf[1];
      }
    }

    var imgEl = document.getElementById('landingImage') ||
      document.getElementById('imgBlkFront') ||
      document.getElementById('ebooksImgBlkFront');
    var coverUrl = '';
    if (imgEl) {
      coverUrl = imgEl.getAttribute('data-old-hires') || '';
      if (!coverUrl) {
        var dynRaw = imgEl.getAttribute('data-a-dynamic-image') || '';
        if (dynRaw) {
          try {
            var dyn = JSON.parse(dynRaw);
            var bestKey = '';
            var bestArea = 0;
            Object.keys(dyn).forEach(function (k) {
              var dims = dyn[k];
              var area = Array.isArray(dims) ? (dims[0] || 0) * (dims[1] || 0) : 0;
              if (area > bestArea) { bestArea = area; bestKey = k; }
            });
            if (bestKey) coverUrl = bestKey;
          } catch (e) {}
        }
      }
      if (!coverUrl) coverUrl = imgEl.currentSrc || imgEl.getAttribute('src') || '';
    }
    if (!coverUrl) coverUrl = metaContent('meta[property="og:image"]');
    coverUrl = safeAbsUrl(coverUrl);

    var priceEl = document.querySelector('#corePrice_feature_div .a-offscreen, #price_inside_buybox, #newBuyBoxPrice, #price, .a-price .a-offscreen');
    var estimatedValue = priceEl ? parsePrice(txt(priceEl)) : 0;
    var descEl = document.getElementById('bookDescription_feature_div') || document.getElementById('feature-bullets');
    var notes = descEl ? txt(descEl).slice(0, 1400) : '';

    return {
      collectionType: collectionType,
      title: title || 'Amazon Product',
      subtitle: subtitle && subtitle.length <= 140 ? subtitle : undefined,
      creator: creator || undefined,
      publisher: publisher || undefined,
      releaseYear: releaseYear || undefined,
      barcode: barcode || undefined,
      format: format || undefined,
      platform: collectionType === 'games' ? (findDetail(/platform/i) || undefined) : undefined,
      estimatedValue: estimatedValue || 0,
      coverUrl: coverUrl || undefined,
      notes: notes || undefined,
      sourceUrl: asin ? location.origin + '/dp/' + asin : location.href,
      externalId: asin || undefined,
      externalIdSource: 'Amazon',
      asin: asin || undefined,
      metadataSource: 'Amazon Auto-Importer',
    };
  }

  function extractDiscogs() {
    var m = location.pathname.match(/\\/(release|master)\\/(\\d+)/i);
    var kind = m ? m[1].toLowerCase() : 'release';
    var id = m ? m[2] : '';
    var h1 = txt(document.querySelector('h1'));
    var artist = '';
    var title = h1;
    var dashParts = h1.split(/\\s+[\\u2013\\u2014\\-]\\s+/);
    if (dashParts.length >= 2) {
      artist = dashParts[0].trim();
      title = dashParts.slice(1).join(' - ').trim();
    }
    var fields = {};
    Array.prototype.forEach.call(document.querySelectorAll('table tr, .profile_data div'), function (row) {
      var th = row.querySelector('th, .head');
      var td = row.querySelector('td, .content');
      if (th && td) {
        var k = txt(th).replace(/:$/, '').toLowerCase();
        var v = txt(td);
        if (k && v && !fields[k]) fields[k] = v;
      }
    });
    var barcode = '';
    var bodyText = document.body ? document.body.innerText : '';
    var bm = bodyText.match(/Barcode(?:\\s*\\([^)]*\\))?\\s*[:\\-]\\s*([0-9][0-9\\s\\-]{6,22})/i);
    if (bm && bm[1]) barcode = bm[1].replace(/[^0-9]/g, '');
    var priceMatch = bodyText.match(/(?:Median|Lowest|Low)\\s*:\\s*\\$?([\\d,]+(?:\\.\\d{1,2})?)/i);
    var estimatedValue = priceMatch ? parseFloat(priceMatch[1].replace(/,/g, '')) || 0 : 0;
    var tracks = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-track-position]'), function (tr) {
      if (tracks.length >= 12) return;
      var t = txt(tr);
      if (t && t.length <= 100) tracks.push(t);
    });
    return {
      collectionType: 'music',
      title: title || 'Discogs Release',
      creator: artist || undefined,
      publisher: (fields.label || '').split(/\\s*[\\u2013\\u2014\\-]/)[0].trim() || undefined,
      releaseYear: cleanYearStr(fields.released || fields.year || ''),
      barcode: barcode || undefined,
      format: fields.format || undefined,
      genre: fields.genre || undefined,
      style: fields.style || undefined,
      estimatedValue: estimatedValue || 0,
      coverUrl: safeAbsUrl(metaContent('meta[property="og:image"]')) || undefined,
      notes: tracks.length > 0 ? 'Tracklist:\\n' + tracks.join('\\n') : undefined,
      sourceUrl: id ? 'https://www.discogs.com/' + kind + '/' + id : location.href,
      externalId: id ? kind + ':' + id : undefined,
      externalIdSource: 'Discogs',
      metadataSource: 'Discogs Auto-Importer',
    };
  }

  function extractGoogleBooks() {
    var urlObj;
    try { urlObj = new URL(location.href); } catch (e) { urlObj = null; }
    var volId = urlObj ? (urlObj.searchParams.get('id') || '') : '';
    var title = txt(document.querySelector('h1')) ||
      metaContent('meta[property="og:title"]').replace(/\\s*-\\s*Google Books.*$/i, '').trim();
    var bodyText = document.body ? document.body.innerText : '';
    var isbnM = bodyText.match(/ISBN\\s*[:\\-]?\\s*(97[89][0-9\\-]{10,16}|[0-9]{9}[0-9Xx])/i);
    var barcode = isbnM ? isbnM[1].replace(/[^0-9Xx]/g, '') : '';
    var pubM = bodyText.match(/Publisher\\s*[:\\-]\\s*([^\\n,]{2,60})/i);
    var pubDateM = bodyText.match(/(?:Published|Release date)\\s*[:\\-]?\\s*([^\\n]{0,40})/i);
    var authorEl = document.querySelector('a[href*="inauthor:"], [itemprop="author"]');
    var coverRaw = metaContent('meta[property="og:image"]').replace(/&edge=curl/gi, '').replace(/^http:/i, 'https:');
    var overview = metaContent('meta[property="og:description"]') || metaContent('meta[name="description"]');
    return {
      collectionType: 'books',
      title: title || 'Google Books Volume',
      creator: txt(authorEl) || undefined,
      publisher: pubM ? pubM[1].trim() : undefined,
      releaseYear: cleanYearStr(pubDateM ? pubDateM[1] : ''),
      barcode: barcode || undefined,
      coverUrl: safeAbsUrl(coverRaw) || undefined,
      notes: overview ? overview.slice(0, 1500) : undefined,
      sourceUrl: volId ? 'https://books.google.com/books?id=' + volId : location.href,
      externalId: volId || undefined,
      externalIdSource: 'Google Books',
      metadataSource: 'Google Books Auto-Importer',
    };
  }

  function extractComicVine() {
    var cvM = location.pathname.match(/\\b((?:4000|4050)-\\d+)\\b/);
    var cvId = cvM ? cvM[1] : '';
    var isIssue = cvId.indexOf('4000-') === 0;
    var h1 = txt(document.querySelector('h1.wiki-item-display, h1'));
    var series = txt(document.querySelector('.wiki-title a, .volume-name a'));
    var issueMatch = h1.match(/#([A-Za-z0-9.\\-]+)/);
    var issueNumber = issueMatch ? issueMatch[1] : '';
    var pubEl = document.querySelector('[data-field="publisher"] a, .publisher a');
    var bodyText = document.body ? document.body.innerText : '';
    var yearM = bodyText.match(/(?:Cover Date|In Store Date|Start Year)\\s*[:\\-]?\\s*([^\\n]{0,40})/i);
    var creators = Array.prototype.map.call(document.querySelectorAll('#credits a, .wiki-details .person a'), txt)
      .filter(Boolean).slice(0, 4).join(', ');
    var desc = metaContent('meta[property="og:description"]') || metaContent('meta[name="description"]');
    return {
      collectionType: 'comics',
      title: h1 || (series && issueNumber ? series + ' #' + issueNumber : 'Comic Vine Entry'),
      creator: creators || undefined,
      publisher: txt(pubEl) || undefined,
      releaseYear: cleanYearStr(yearM ? yearM[1] : '') || undefined,
      format: isIssue ? 'Single Issue' : 'Volume / Series',
      series: series || undefined,
      issueNumber: issueNumber || undefined,
      coverUrl: safeAbsUrl(metaContent('meta[property="og:image"]')) || undefined,
      notes: desc ? desc.slice(0, 1500) : undefined,
      sourceUrl: cvId ? 'https://comicvine.gamespot.com/c/' + cvId + '/' : location.href,
      externalId: cvId || undefined,
      externalIdSource: 'Comic Vine',
      metadataSource: 'Comic Vine Auto-Importer',
    };
  }

  function extractOpenLibrary() {
    var isbnM = location.pathname.match(/\\/isbn\\/([0-9Xx\\-]{10,17})/i);
    var olM = location.pathname.match(/\\/(?:books|works)\\/(OL\\d+[MW])/i);
    var extId = olM ? olM[1].toUpperCase() : (isbnM ? isbnM[1].replace(/[^0-9Xx]/g, '').toUpperCase() : '');
    var title = txt(document.querySelector('h1.work-title, h1[itemprop="name"], h1'));
    var subtitle = txt(document.querySelector('.work-subtitle, h2.edition-subtitle'));
    var authors = Array.prototype.map.call(document.querySelectorAll('[itemprop="author"] a, h2.edition-byline a'), txt)
      .filter(Boolean).slice(0, 3).join(', ');
    var publisher = txt(document.querySelector('[itemprop="publisher"]'));
    var yearText = txt(document.querySelector('[itemprop="datePublished"], .edition-published'));
    var isbnEl = document.querySelector('[itemprop="isbn"]');
    var barcode = (txt(isbnEl) || (isbnM ? isbnM[1] : '')).replace(/[^0-9Xx]/g, '');
    var subjects = Array.prototype.map.call(document.querySelectorAll('.subjects a, [itemprop="genre"]'), txt)
      .filter(Boolean).slice(0, 4).join(', ');
    var imgEl = document.querySelector('img.cover, [itemprop="image"]');
    var coverUrl = safeAbsUrl(
      (imgEl ? (imgEl.currentSrc || imgEl.getAttribute('src')) : '') ||
      metaContent('meta[property="og:image"]')
    );
    if (coverUrl) coverUrl = coverUrl.replace(/-[SM]\\.jpg/i, '-L.jpg');
    var desc = txt(document.querySelector('.book-description, [itemprop="description"]')) || metaContent('meta[property="og:description"]');
    return {
      collectionType: 'books',
      title: title || 'Open Library Book',
      subtitle: subtitle || undefined,
      creator: authors || undefined,
      publisher: publisher || undefined,
      releaseYear: cleanYearStr(yearText) || undefined,
      barcode: barcode || undefined,
      genre: subjects || undefined,
      coverUrl: coverUrl || undefined,
      notes: desc ? desc.slice(0, 1500) : undefined,
      sourceUrl: location.href,
      externalId: extId || undefined,
      externalIdSource: 'Open Library',
      metadataSource: 'Open Library Auto-Importer',
    };
  }

  function extractIgdb() {
    var lds = readJsonLdObjects();
    var ld = lds.find(function (x) { return /VideoGame/i.test(String(x['@type'] || '')); }) || {};
    var slugM = location.pathname.match(/^\\/games\\/([a-z0-9-]+)/i);
    var slug = slugM ? slugM[1].toLowerCase() : '';
    var title = String(ld.name || '').trim() ||
      txt(document.querySelector('h1.banner-title, h1')) ||
      metaContent('meta[property="og:title"]').replace(/\\s*\\|\\s*IGDB.*$/i, '').trim();
    var releaseYear = cleanYearStr(
      ld.datePublished ||
      txt(document.querySelector('h2.banner-subheading, [class*="release"]')) ||
      document.title
    );
    var genres = listNames(ld.genre, 4) ||
      Array.prototype.map.call(document.querySelectorAll('a[href*="/genres/"]'), txt).filter(Boolean).slice(0, 4).join(', ');
    var platform = listNames(ld.gamePlatform, 1) ||
      txt(document.querySelector('a[href*="/platforms/"]')) || '';
    var creator = listNames(ld.author, 2) ||
      Array.prototype.map.call(document.querySelectorAll('a[href*="/companies/"]'), txt).filter(Boolean).slice(0, 2).join(', ');
    var publisher = listNames(ld.publisher, 2);
    var seriesEl = document.querySelector('a[href*="/collections/"], a[href*="/franchises/"]');
    var coverRaw = String(ld.image || metaContent('meta[property="og:image"]') || '');
    if (coverRaw.indexOf('//') === 0) coverRaw = 'https:' + coverRaw;
    if (/images\\.igdb\\.com/i.test(coverRaw)) {
      coverRaw = coverRaw.replace(/\\/t_[a-z0-9_]+\\//i, '/t_cover_big/');
    }
    var desc = String(ld.description || '').trim() ||
      metaContent('meta[property="og:description"]') ||
      metaContent('meta[name="description"]');
    var ratingVal = ld.aggregateRating && ld.aggregateRating.ratingValue ? parseFloat(ld.aggregateRating.ratingValue) : 0;
    var rating = ratingVal > 0
      ? Math.min(5, Math.max(0.5, Math.round((ratingVal > 10 ? ratingVal / 20 : ratingVal / 2) * 2) / 2))
      : 0;
    return {
      collectionType: 'games',
      title: title || 'IGDB Game',
      creator: creator || undefined,
      publisher: publisher || undefined,
      releaseYear: releaseYear || undefined,
      format: 'Physical Edition',
      genre: genres || undefined,
      platform: platform || undefined,
      series: txt(seriesEl) || undefined,
      rating: rating || undefined,
      coverUrl: safeAbsUrl(coverRaw) || undefined,
      notes: desc ? desc.slice(0, 1500) : undefined,
      sourceUrl: slug ? 'https://www.igdb.com/games/' + slug : location.href,
      externalId: slug || undefined,
      externalIdSource: 'IGDB',
      metadataSource: 'IGDB Auto-Importer',
    };
  }

  function extractCovrPrice() {
    var lds = readJsonLdObjects();
    var ld = lds.find(function (x) { return /Product|ComicIssue|Book/i.test(String(x['@type'] || '')); }) || {};
    var slugM = location.pathname.match(/^\\/issue\\/([a-z0-9-]+)/i);
    var slug = slugM ? slugM[1].toLowerCase() : '';
    var bodyText = document.body ? document.body.innerText : '';

    function findLabeled(re) {
      var m = bodyText.match(re);
      return m && m[1] ? m[1].replace(/\\s+/g, ' ').trim() : '';
    }

    var h1 = txt(document.querySelector('h1.issue-title, h1.entry-title, h1'));
    var ogTitle = metaContent('meta[property="og:title"]')
      .replace(/\\s*[\\|\\u2014\\-]\\s*CovrPrice.*$/i, '')
      .trim();
    var rawTitle = h1 || String(ld.name || '').trim() || ogTitle || '';

    var series = '';
    var issueNumber = '';
    var seriesMatch = rawTitle.match(/^(.+?)\\s+#([A-Za-z0-9.\\-]+)/);
    if (seriesMatch) {
      series = seriesMatch[1].trim();
      issueNumber = seriesMatch[2].trim();
    }
    var breadcrumbLinks = Array.prototype.slice.call(
      document.querySelectorAll('.breadcrumb a, nav[aria-label*="breadcrumb" i] a, a[href*="/series/"]')
    ).map(txt).filter(Boolean);
    if (!series && breadcrumbLinks.length > 0) {
      for (var bi = breadcrumbLinks.length - 1; bi >= 0; bi--) {
        var b = breadcrumbLinks[bi];
        if (!/^home$/i.test(b) && !/^comics?$/i.test(b) && !/^issues?$/i.test(b)) {
          series = b;
          break;
        }
      }
    }
    if (!issueNumber) {
      var issueLab = findLabeled(/(?:^|\\n)\\s*Issue(?:\\s*#)?\\s*[:\\-]?\\s*#?([A-Za-z0-9.\\-]{1,20})/i);
      if (issueLab) issueNumber = issueLab;
    }
    if (!series && slug) {
      var slugParts = slug.match(/^(.+?)(?:-vol-\\d+)?-(\\d+[a-z]?)(?:-|$)/i);
      if (slugParts) {
        series = slugParts[1].replace(/-/g, ' ').replace(/\\b\\w/g, function (c) { return c.toUpperCase(); });
        if (!issueNumber) issueNumber = slugParts[2];
      }
    }

    var publisher = (
      txt(document.querySelector('a[href*="/publisher/"], .publisher a, [itemprop="publisher"]')) ||
      findLabeled(/(?:^|\\n)\\s*Publisher\\s*[:\\-]?\\s*([^\\n]{2,60})/i)
    );
    var coverDateRaw = (
      findLabeled(/(?:^|\\n)\\s*(?:Cover Date|Release Date|Publication Date|Street Date)\\s*[:\\-]?\\s*([^\\n]{4,40})/i) ||
      String(ld.datePublished || '')
    );
    var releaseYear = cleanYearStr(coverDateRaw) || cleanYearStr(rawTitle);

    var upcRaw = (
      findLabeled(/(?:^|\\n)\\s*(?:UPC|Barcode|ISBN)\\s*[:\\-]?\\s*([0-9Xx\\-\\s]{10,24})/i) ||
      String(ld.gtin13 || ld.gtin12 || ld.gtin || '')
    );
    var barcode = upcRaw.replace(/[^0-9Xx]/g, '').slice(0, 17);
    if (barcode.length < 10) barcode = '';

    var variantText = (
      txt(document.querySelector('.variant-description, .variant-title, .issue-subtitle, h2.variant')) ||
      findLabeled(/(?:^|\\n)\\s*Variant(?:\\s+Description)?\\s*[:\\-]?\\s*([^\\n]{2,120})/i)
    );
    var formatHint = (rawTitle + ' ' + variantText + ' ' + slug).toLowerCase();
    var format = 'Single Issue';
    if (/facsimile/.test(formatHint)) format = 'Facsimile Edition';
    else if (/trade paperback|\\btpb\\b/.test(formatHint)) format = 'Trade Paperback';
    else if (/hardcover|\\bhc\\b|omnibus/.test(formatHint)) format = 'Hardcover';
    else if (/graded|\\bcgc\\b|\\bcbcs\\b/.test(formatHint)) format = 'Graded Slab';
    else if (/newsstand/.test(formatHint)) format = 'Newsstand Edition';
    else if (/foil|virgin|ratio|1:\\d+|incentive|variant/.test(formatHint)) format = 'Variant Cover';

    var creatorNames = [];
    Array.prototype.forEach.call(
      document.querySelectorAll('a[href*="/creator/"], a[href*="/writer/"], a[href*="/artist/"]'),
      function (a) {
        var name = txt(a);
        if (name && creatorNames.indexOf(name) < 0) creatorNames.push(name);
      }
    );
    var creator = creatorNames.slice(0, 4).join(', ');

    // Prefer Raw / Near Mint FMV over graded slab prices when visible
    var estVal = 0;
    var ldPrice = ld.offers && (Array.isArray(ld.offers) ? ld.offers[0] : ld.offers);
    var rawPriceM =
      bodyText.match(/(?:Raw(?:\\s+Value|\\s+FMV)?|NM\\s*(?:9\\.[0-8])?\\s*(?:FMV|Value)?|Fair Market Value|Est\\.?\\s*Value|FMV)\\s*[:\\-\\n\\s]{0,16}\\$\\s*([0-9,]+(?:\\.\\d{1,2})?)/i);
    if (rawPriceM) {
      estVal = parseFloat(rawPriceM[1].replace(/,/g, '')) || 0;
    } else if (ldPrice && ldPrice.price) {
      estVal = parseFloat(String(ldPrice.price).replace(/[^0-9.]/g, '')) || 0;
    }
    if (estVal < 0 || estVal > 10000000) estVal = 0;

    function pickImgSrc(img) {
      if (!img) return '';
      var srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset') || '';
      var bestFromSrcset = '';
      var bestW = 0;
      if (srcset) {
        srcset.split(',').forEach(function (part) {
          var tokens = part.trim().split(/\\s+/);
          var candUrl = tokens[0] || '';
          var desc = tokens[1] || '';
          var w = /w$/i.test(desc) ? parseInt(desc, 10) || 0 : (/x$/i.test(desc) ? (parseFloat(desc) || 1) * 500 : 100);
          if (candUrl && w >= bestW) {
            bestW = w;
            bestFromSrcset = candUrl;
          }
        });
      }
      var raw =
        img.currentSrc ||
        img.getAttribute('data-src') ||
        img.getAttribute('data-lazy-src') ||
        img.getAttribute('data-original') ||
        bestFromSrcset ||
        img.getAttribute('src') ||
        '';
      if (!raw || /^data:image\\/svg/i.test(raw)) return '';
      return safeAbsUrl(raw);
    }

    function isLikelyNonCover(url, alt, cls) {
      var hint = (url + ' ' + alt + ' ' + cls).toLowerCase();
      if (/\\.svg(?:\\?|$)/i.test(url)) return true;
      return /(?:\\blogo\\b|\\bavatar\\b|\\bicon\\b|\\bbadge\\b|\\bspinner\\b|\\bplaceholder\\b|\\bfavicon\\b|\\bbanner\\b|\\bpromo\\b|\\bsocial\\b|\\bpaypal\\b|\\bstripe\\b|cgc-logo|cbcs-logo|no-cover|missing-cover)/.test(hint);
    }

    var bestCoverEl = null;
    var bestCoverUrl = '';
    var titleWords = (series || rawTitle || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\\s+/).filter(function (w) { return w.length >= 3; });

    var explicitImgs = document.querySelectorAll(
      'img.issue-cover, .cover-image img, .issue-image img, .comic-cover img, [data-cover] img, [itemprop="image"]'
    );
    for (var ei = 0; ei < explicitImgs.length; ei++) {
      var ex = explicitImgs[ei];
      var exUrl = pickImgSrc(ex);
      if (exUrl && !isLikelyNonCover(exUrl, ex.alt || '', ex.className || '')) {
        bestCoverEl = ex;
        bestCoverUrl = exUrl;
        break;
      }
    }

    if (!bestCoverUrl) {
      var bestScore = -1;
      var allImgs = document.querySelectorAll('img');
      for (var ii = 0; ii < allImgs.length; ii++) {
        var im = allImgs[ii];
        var imUrl = pickImgSrc(im);
        if (!imUrl) continue;
        var alt = String(im.alt || '');
        var cls = String(im.className || '');
        if (isLikelyNonCover(imUrl, alt, cls)) continue;
        var rect = im.getBoundingClientRect ? im.getBoundingClientRect() : { width: 0, height: 0, top: 9999 };
        var w = Math.max(im.naturalWidth || 0, Math.round(rect.width || 0));
        var h = Math.max(im.naturalHeight || 0, Math.round(rect.height || 0));
        if (w > 0 && h > 0 && (w < 100 || h < 130)) continue;
        var ratio = w > 0 ? h / w : 0;
        var score = 0;
        if (ratio >= 1.2 && ratio <= 1.95) score += 45;
        else if (ratio >= 1.0 && ratio <= 2.2) score += 15;
        else if (ratio > 0 && (ratio < 0.75 || ratio > 2.6)) continue;
        if (w >= 200 && h >= 260) score += 30;
        else if (w >= 140 && h >= 190) score += 15;
        if (rect.top >= 0 && rect.top < 900) score += 15;
        if (/cover|issue|comic/i.test(cls + ' ' + alt + ' ' + imUrl)) score += 20;
        var altLower = alt.toLowerCase();
        var hits = 0;
        for (var tw = 0; tw < titleWords.length; tw++) {
          if (altLower.indexOf(titleWords[tw]) >= 0) hits++;
        }
        if (hits > 0) score += Math.min(25, hits * 8);
        if (im.closest && im.closest('header, nav, footer')) score -= 50;
        if (score > bestScore && score >= 35) {
          bestScore = score;
          bestCoverEl = im;
          bestCoverUrl = imUrl;
        }
      }
    }

    var ldImg = Array.isArray(ld.image) ? ld.image[0] : (ld.image && typeof ld.image === 'object' ? ld.image.url : ld.image);
    var metaCover = safeAbsUrl(ldImg || metaContent('meta[property="og:image"]') || metaContent('meta[name="twitter:image"]') || '');
    if (metaCover && isLikelyNonCover(metaCover, '', '')) metaCover = '';
    var coverRaw = bestCoverUrl || metaCover || '';

    var keyInfo = findLabeled(/(?:^|\\n)\\s*Key(?:\\s+Info|\\s+Notes|\\s+Issue)?\\s*[:\\-]?\\s*([^\\n]{4,300})/i);
    var desc = String(ld.description || '').trim() ||
      metaContent('meta[property="og:description"]') ||
      metaContent('meta[name="description"]');
    var noteParts = [];
    if (keyInfo) noteParts.push('Key Info: ' + keyInfo);
    if (variantText && variantText !== rawTitle) noteParts.push('Variant: ' + variantText);
    if (coverDateRaw && coverDateRaw.length < 40) noteParts.push('Cover Date: ' + coverDateRaw);
    if (desc && desc !== keyInfo) noteParts.push(desc);
    var notes = noteParts.join(' · ').slice(0, 1500);

    var displayTitle = rawTitle || (series && issueNumber ? series + ' #' + issueNumber : 'CovrPrice Comic');
    return {
      __coverEl: bestCoverEl,
      collectionType: 'comics',
      title: displayTitle,
      subtitle: variantText && variantText !== displayTitle ? variantText.slice(0, 200) : undefined,
      creator: creator || undefined,
      publisher: publisher || undefined,
      releaseYear: releaseYear || undefined,
      barcode: barcode || undefined,
      format: format,
      series: series || undefined,
      issueNumber: issueNumber || undefined,
      estimatedValue: estVal > 0 ? Math.round(estVal * 100) / 100 : undefined,
      coverUrl: safeAbsUrl(coverRaw) || undefined,
      notes: notes || undefined,
      sourceUrl: slug ? 'https://covrprice.com/issue/' + slug + '/' : location.href,
      externalId: slug || undefined,
      externalIdSource: 'CovrPrice',
      metadataSource: 'CovrPrice Auto-Importer',
    };
  }

  function extractUniversalSitePayload(site, overrideCollectionType) {
    var item;
    if (site.id === 'tmdb') item = extractTmdb();
    else if (site.id === 'imdb') item = extractImdb();
    else if (site.id === 'amazon') item = extractAmazon();
    else if (site.id === 'discogs') item = extractDiscogs();
    else if (site.id === 'googlebooks') item = extractGoogleBooks();
    else if (site.id === 'comicvine') item = extractComicVine();
    else if (site.id === 'igdb') item = extractIgdb();
    else if (site.id === 'covrprice') item = extractCovrPrice();
    else item = extractOpenLibrary();

    var coverEl = item.__coverEl || null;
    if ('__coverEl' in item) delete item.__coverEl;

    if (overrideCollectionType) {
      item.collectionType = overrideCollectionType;
    }

    var shouldCapture = site.id === 'covrprice' && !!(item.coverUrl || coverEl);
    var capturePromise = shouldCapture && typeof captureCoverData === 'function'
      ? captureCoverData(item.coverUrl || '', coverEl)
      : Promise.resolve('');

    return capturePromise.then(function (dataUrl) {
      var coverCaptured = false;
      if (dataUrl && /^data:image\\//i.test(dataUrl)) {
        item.coverUrl = dataUrl;
        coverCaptured = true;
      }
      var safeFile = 'cache-' + site.id + '-' + String(item.externalId || 'item').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) + '.json';
      return {
        fileName: safeFile,
        summaryTitle: item.title || site.label,
        coverCaptured: coverCaptured,
        item: item,
        payload: {
          source: 'cache-auto-importer',
          kind: 'item',
          provider: site.id,
          item: item,
        },
      };
    });
  }
`;
