/* Pure NISAR logic shared by the page and the service worker (no DOM): collections, CMR query URLs,
   granule parsing, repeat-pass grouping, pass prediction and new-pass detection. */
(function (g) {
  'use strict';
  var S = g.TWS = {};
  S.CMR = 'https://cmr.earthdata.nasa.gov/search/granules.json';
  /* NASA CMR concept ids of the NISAR collections archived at the ASF DAAC */
  S.COLLECTIONS = { GCOV: 'C2854338529-ASF', GUNW: 'C2854335566-ASF', GOFF: 'C2854341702-ASF', UR: 'C2887502657-ASF' };
  S.PRODUCT_KEYS = ['GCOV', 'GUNW', 'GOFF', 'UR'];
  S.REPEAT_DAYS = 12;          /* NISAR exact repeat cycle */
  S.DEFAULT_LATENCY_H = 48;    /* used when no recent granules exist to measure publication delay */
  S.STALE_CYCLES = 3;          /* a geometry not seen for this many cycles gets low prediction confidence */
  S.DROP_CYCLES = 10;          /* ...and is no longer predicted after this many */
  var DAY = 864e5, SAME_PASS_MS = 5 * 60 * 1000;

  function parsePoly(entry) {
    var s = entry.polygons && entry.polygons[0] && entry.polygons[0][0];
    if (!s) return null;
    var n = s.trim().split(/\s+/).map(Number), out = [];
    for (var i = 0; i + 1 < n.length; i += 2) if (isFinite(n[i]) && isFinite(n[i + 1])) out.push([n[i], n[i + 1]]);
    return out.length >= 3 ? out : null;
  }
  function toISO(s) { return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) + 'T' + s.slice(9, 11) + ':' + s.slice(11, 13) + ':' + s.slice(13, 15) + '.000Z'; }

  /* NISAR file names: NISAR_<level>_<pipeline>_<product>_<cycle>_<track>_<A|D>_<frame>_... */
  S.parseGranule = function (e) {
    var title = e.title || e.producer_granule_id || '', p = title.split('_');
    var dates = title.match(/\d{8}T\d{6}/g) || [], poly = parsePoly(e);
    var dir = p[6] === 'A' ? 'Ascending' : p[6] === 'D' ? 'Descending' : 'Unknown';
    var g2 = {
      id: e.id, title: title, product: p[3] || '?', urgent: p[2] === 'UR',
      cycle: p[4], track: p[5], dir: dir, frame: p[7],
      stack: (p[5] || '') + '_' + (p[6] || '') + '_' + (p[7] || ''),
      start: e.time_start, updated: e.updated, size: e.granule_size ? +e.granule_size : null,
      poly: poly, browse: null, thumb: null, h5: null, qa: null, pol: null
    };
    if (g2.product === 'GCOV') g2.pol = p[9];
    if ((g2.product === 'GUNW' || g2.product === 'GOFF') && dates.length >= 3) { g2.ref = toISO(dates[0]); g2.sec = toISO(dates[2]); }
    if (poly) {
      var la = poly.map(function (q) { return q[0]; }), lo = poly.map(function (q) { return q[1]; });
      g2.bbox = { s: Math.min.apply(null, la), n: Math.max.apply(null, la), w: Math.min.apply(null, lo), e: Math.max.apply(null, lo) };
      g2.center = [(g2.bbox.s + g2.bbox.n) / 2, (g2.bbox.w + g2.bbox.e) / 2];
      g2.dateline = g2.bbox.e - g2.bbox.w > 180;
    }
    (e.links || []).forEach(function (l) {
      var h = l.href || '';
      if (h.indexOf('https://') !== 0) return;
      if (/_LATLON_thumbnail\.png$/.test(h)) g2.thumb = h;
      else if (/_LATLON\.png$/.test(h)) g2.browse = h;
      else if (/\.h5$/.test(h) && !g2.h5) g2.h5 = h;
      else if (/_QA_REPORT\.pdf$/.test(h)) g2.qa = h;
    });
    return g2;
  };
  /* Time the radar actually looked at the ground (the later date for a pair product). */
  S.acqTime = function (x) { return x.sec || x.start; };

  function iso(d) { return new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z'); }
  S.cmrUrl = function (q) {
    var u = S.CMR + '?' + (q.products || ['GCOV']).map(function (k) { return 'collection_concept_id=' + S.COLLECTIONS[k]; }).join('&') +
      '&sort_key=' + (q.sort || '-start_date') + '&page_size=' + (q.limit == null ? 100 : q.limit);
    if (q.point) u += '&point=' + q.point[1].toFixed(4) + ',' + q.point[0].toFixed(4);
    if (q.from || q.to) u += '&temporal=' + (q.from ? iso(q.from) : '') + ',' + (q.to ? iso(q.to) : '');
    return u;
  };

  /* Keep one granule per pass: the same acquisition can be published as a standard (PR) and an
     urgent-response (UR) product, or twice as partial frames. Prefer standard, then the larger file. */
  function better(a, b) { if (a.urgent !== b.urgent) return a.urgent ? b : a; return (b.size || 0) > (a.size || 0) ? b : a; }
  S.dedupe = function (items) {
    var sorted = items.slice().sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; }), out = [];
    sorted.forEach(function (x) {
      for (var i = out.length - 1; i >= 0; i--) {
        var y = out[i];
        if (new Date(x.start) - new Date(y.start) > SAME_PASS_MS) break;
        if (y.product === x.product && (y.ref || '') === (x.ref || '')) { out[i] = better(y, x); return; }
      }
      out.push(x);
    });
    return out;
  };
  /* Group by repeat-pass stack (same track, direction and frame = same viewing geometry). */
  S.groupStacks = function (list) {
    var m = {};
    list.forEach(function (x) { (m[x.stack] = m[x.stack] || { key: x.stack, track: x.track, dir: x.dir, frame: x.frame, items: [] }).items.push(x); });
    return Object.keys(m).map(function (k) { m[k].items = S.dedupe(m[k].items); return m[k]; })
      .sort(function (a, b) { return b.items.length - a.items.length; });
  };

  /* Predict upcoming passes per geometry from the exact repeat cycle. */
  S.predictPasses = function (granules, now) {
    now = now || Date.now();
    var acq = granules.filter(function (x) { return !x.ref; });
    if (!acq.length) acq = granules.filter(function (x) { return x.sec; }).map(function (x) { return { stack: x.stack, track: x.track, dir: x.dir, frame: x.frame, product: x.product, start: x.sec, urgent: x.urgent, size: x.size }; });
    var rep = S.REPEAT_DAYS * DAY, out = [];
    S.groupStacks(acq).forEach(function (st) {
      var last = new Date(st.items[st.items.length - 1].start).getTime(), age = now - last;
      if (age > S.DROP_CYCLES * rep) return;
      var t = last + Math.max(1, Math.ceil(age / rep)) * rep;
      var gaps = [];
      for (var i = 1; i < st.items.length; i++) gaps.push(Math.round((new Date(st.items[i].start) - new Date(st.items[i - 1].start)) / DAY));
      var regular = gaps.filter(function (d) { return d > 0 && d % S.REPEAT_DAYS === 0; }).length;
      var conf = st.items.length < 2 || age > S.STALE_CYCLES * rep ? 'low' : regular / gaps.length > 0.8 ? 'high' : 'medium';
      out.push({ stack: st.key, track: st.track, dir: st.dir, frame: st.frame, last: new Date(last).toISOString(), next: new Date(t).toISOString(), count: st.items.length, confidence: conf });
    });
    out.sort(function (a, b) { return a.next < b.next ? -1 : 1; });
    return out;
  };
  /* Typical delay from acquisition to publication, measured from recent granules ("updated" moves when
     older granules are re-processed, so only the last 30 days are used). */
  S.latencyHours = function (granules, now) {
    now = now || Date.now();
    var l = granules.filter(function (x) { return x.updated && x.start && now - new Date(x.start) < 30 * DAY; })
      .map(function (x) { return (new Date(x.updated) - new Date(x.start)) / 36e5; })
      .filter(function (h) { return h > 0 && h < 24 * 14; }).sort(function (a, b) { return a - b; });
    return l.length ? Math.round(l[l.length >> 1]) : S.DEFAULT_LATENCY_H;
  };

  /* A pass = one geometry seen at one time (10-minute bucket). Tracking keys rather than a "last seen"
     timestamp catches passes that NASA publishes later than newer ones. */
  function passKey(x) { return x.stack + '@' + Math.floor(new Date(S.acqTime(x)).getTime() / 6e5); }
  S.checkPlace = function (place, granules) {
    var keys = {}, fresh = 0, seen = place.seen || null, known = {};
    granules.forEach(function (x) { keys[passKey(x)] = S.acqTime(x); });
    if (seen) seen.forEach(function (k) { known[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      if (seen ? !known[k] : place.lastSeen && keys[k] > place.lastSeen) fresh++; /* lastSeen: places saved by v1.1 */
    });
    var merged = (seen || []).concat(Object.keys(keys).filter(function (k) { return !known[k]; }));
    place.seen = merged.slice(-300);
    var newest = granules.reduce(function (m, x) { var t = S.acqTime(x); return t > m ? t : m; }, place.lastSeen || '');
    place.lastSeen = newest || place.lastSeen || null;
    place.passes = S.predictPasses(granules);
    place.latencyH = S.latencyHours(granules);
    place.newCount = (place.newCount || 0) + fresh;
    place.checked = Date.now();
    return fresh;
  };
})(typeof self !== 'undefined' ? self : this);
