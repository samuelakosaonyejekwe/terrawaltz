/* NISAR data layer: live NASA CMR search, granule parsing, browse-image georeferencing,
   Web-Mercator reprojection and in-browser change detection. */
(function (g) {
  'use strict';
  var TW = g.TW, S = g.TWS;

  TW.PRODUCTS = {
    GCOV: { name: 'Backscatter (GCOV)', short: 'Backscatter', color: '#b5e853',
      what: 'Geocoded polarimetric covariance — how strongly the ground echoes L-band radar. Reveals floods, deforestation, burn scars, crops, ice and new construction.' },
    GUNW: { name: 'Interferogram (GUNW)', short: 'Deformation', color: '#c084fc',
      what: 'Geocoded unwrapped interferogram — phase difference between two passes. Colour bands (fringes) map ground motion from earthquakes, volcanoes, subsidence and landslides.' },
    GOFF: { name: 'Pixel offsets (GOFF)', short: 'Motion', color: '#38bdf8',
      what: 'Geocoded pixel offsets — how far each patch of ground moved between passes. Ideal for fast motion such as glaciers, ice streams and large landslides.' },
    UR: { name: 'Urgent Response (L2)', short: 'Rapid', color: '#ff9f43',
      what: 'Urgent-response NISAR products processed rapidly for disasters and emergencies.' }
  };
  TW.PRODUCT_KEYS = S.PRODUCT_KEYS;
  TW.LAMBDA_CM = 23.84; /* NISAR L-band wavelength: c / 1.257 GHz */
  TW.REPEAT_DAYS = S.REPEAT_DAYS;
  TW.parseGranule = S.parseGranule;
  TW.cmrUrl = S.cmrUrl;
  TW.groupStacks = S.groupStacks;
  TW.predictPasses = S.predictPasses;
  TW.latencyHours = S.latencyHours;

  /* ---------- CMR queries (live from NASA, from each visitor's browser) ---------- */
  TW.search = function (q) {
    return TW.getJSON(S.cmrUrl(q), { key: q.key }).then(function (r) {
      var list = (r.data.feed && r.data.feed.entry || []).map(S.parseGranule);
      return { granules: list, hits: r.hits, stale: r.stale, time: r.time };
    });
  };
  TW.count = function (products, from, to, key) {
    return TW.getJSON(S.cmrUrl({ products: products, limit: 0, from: from, to: to }), { key: key }).then(function (r) { return { n: r.hits, stale: r.stale, time: r.time }; });
  };

  /* ---------- browse images ---------- */
  /* Decoded images are large (a 1.6k×1.6k browse PNG is ~11 MB as pixels), so only a few are kept in
     memory; the service worker keeps the compressed files for instant re-use. */
  var imgCache = [], IMG_MAX = 3;
  /* Load a NISAR browse PNG (public, CORS-enabled) and decode it to ImageData. */
  TW.loadImage = function (url) {
    for (var i = 0; i < imgCache.length; i++) if (imgCache[i].url === url) return imgCache[i].p;
    var p = TW.fetchT(url, 60000, { mode: 'cors', credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('Browse image unavailable (HTTP ' + r.status + ')');
      return r.blob();
    }).then(function (blob) {
      return new Promise(function (res, rej) {
        var u = URL.createObjectURL(blob), im = new Image();
        im.onload = function () {
          var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
          var ctx = c.getContext('2d'), data;
          ctx.drawImage(im, 0, 0);
          try { data = ctx.getImageData(0, 0, c.width, c.height); } catch (e) { URL.revokeObjectURL(u); rej(e); return; }
          URL.revokeObjectURL(u);
          c.width = c.height = 0; /* release the canvas backing store; only the pixels are kept */
          res({ data: data, w: data.width, h: data.height });
        };
        im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('Could not decode browse image')); };
        im.src = u;
      });
    });
    p.catch(function () { imgCache = imgCache.filter(function (x) { return x.p !== p; }); });
    imgCache.unshift({ url: url, p: p });
    if (imgCache.length > IMG_MAX) imgCache.length = IMG_MAX;
    return p;
  };

  /* Georeference a LATLON browse image: the opaque-pixel extent is matched to the CMR footprint extent
     (both describe the same valid-data area on an equal-angle lat/lon grid). */
  TW.georef = function (img, gr) {
    if (img.geo) return img.geo;
    var d = img.data.data, W = img.w, H = img.h, x0 = W, x1 = -1, y0 = H, y1 = -1;
    for (var y = 0; y < H; y++) {
      var row = y * W * 4, any = false;
      for (var x = 0; x < W; x++) if (d[row + x * 4 + 3] > 8) { any = true; if (x < x0) x0 = x; break; }
      if (!any) continue;
      for (var x2 = W - 1; x2 >= 0; x2--) if (d[row + x2 * 4 + 3] > 8) { if (x2 > x1) x1 = x2; break; }
      if (y < y0) y0 = y; y1 = y;
    }
    if (x1 < 0 || !gr.bbox) return null;
    var b = gr.bbox, dx = (b.e - b.w) / (x1 + 1 - x0), dy = (b.n - b.s) / (y1 + 1 - y0);
    var west = b.w - x0 * dx, north = b.n + y0 * dy;
    img.geo = { west: west, north: north, east: west + W * dx, south: north - H * dy, dx: dx, dy: dy, W: W, H: H };
    return img.geo;
  };

  function mercY(lat) { lat = Math.max(-85, Math.min(85, lat)) * Math.PI / 180; return Math.log(Math.tan(Math.PI / 4 + lat / 2)); }
  function invMerc(y) { return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI; }
  /* Re-project rows from equal-angle latitude to Web-Mercator so the overlay sits exactly on the basemap. */
  TW.mercatorOverlay = function (img, geo) {
    var n = Math.min(85, geo.north), s = Math.max(-85, geo.south);
    var src = img.data.data, W = img.w, out = new ImageData(W, img.h), o = out.data, yN = mercY(n), yS = mercY(s);
    for (var j = 0; j < img.h; j++) {
      var lat = invMerc(yN - (j + 0.5) / img.h * (yN - yS));
      var sr = Math.floor((geo.north - lat) / geo.dy);
      if (sr < 0 || sr >= img.h) continue;
      o.set(src.subarray(sr * W * 4, (sr + 1) * W * 4), j * W * 4);
    }
    var c = document.createElement('canvas'); c.width = W; c.height = img.h;
    c.getContext('2d').putImageData(out, 0, 0);
    return { canvas: c, bounds: [[s, geo.west], [n, geo.east]] };
  };
  TW.overlayUrl = function (canvas) {
    return new Promise(function (res) {
      if (canvas.toBlob) canvas.toBlob(function (b) { res(b ? URL.createObjectURL(b) : canvas.toDataURL()); }, 'image/png');
      else res(canvas.toDataURL());
    });
  };

  /* AOI: square box (km) around a point, in degrees. */
  TW.aoi = function (lat, lon, km) {
    var dLat = km / 2 / 110.574, dLon = km / 2 / (111.32 * Math.max(0.05, Math.cos(lat * Math.PI / 180)));
    return { n: lat + dLat, s: lat - dLat, w: lon - dLon, e: lon + dLon };
  };
  /* Bilinear resample of a georeferenced browse image onto an AOI grid. Returns luminance (NaN = no data) and RGBA. */
  TW.sample = function (img, geo, box, N) {
    var d = img.data.data, W = img.w, H = img.h, lum = new Float32Array(N * N), rgba = new Uint8ClampedArray(N * N * 4), valid = 0;
    for (var j = 0; j < N; j++) {
      var lat = box.n - (j + 0.5) / N * (box.n - box.s), fy = (geo.north - lat) / geo.dy - 0.5;
      for (var i = 0; i < N; i++) {
        var lon = box.w + (i + 0.5) / N * (box.e - box.w), fx = (lon - geo.west) / geo.dx - 0.5;
        var k = j * N + i, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
        if (x0 < 0 || y0 < 0 || x0 + 1 >= W || y0 + 1 >= H) { lum[k] = NaN; continue; }
        var r = 0, gg = 0, b = 0, wsum = 0, ok = true;
        for (var q = 0; q < 4; q++) {
          var xx = x0 + (q & 1), yy = y0 + (q >> 1), o = (yy * W + xx) * 4;
          var w = ((q & 1) ? tx : 1 - tx) * ((q >> 1) ? ty : 1 - ty);
          if (d[o + 3] < 128) { if (w > 0.25) ok = false; continue; }
          r += d[o] * w; gg += d[o + 1] * w; b += d[o + 2] * w; wsum += w;
        }
        if (!ok || wsum === 0) { lum[k] = NaN; continue; }
        r /= wsum; gg /= wsum; b /= wsum;
        lum[k] = 0.299 * r + 0.587 * gg + 0.114 * b;
        rgba[k * 4] = r; rgba[k * 4 + 1] = gg; rgba[k * 4 + 2] = b; rgba[k * 4 + 3] = 255; valid++;
      }
    }
    return { lum: lum, rgba: rgba, N: N, valid: valid / (N * N) };
  };
  /* NaN-aware box filter (speckle reduction) using summed-area tables. */
  TW.boxFilter = function (a, N, rad) {
    var S = new Float64Array((N + 1) * (N + 1)), C = new Float64Array((N + 1) * (N + 1)), out = new Float32Array(N * N);
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var v = a[y * N + x], ok = v === v, I = (y + 1) * (N + 1) + x + 1;
      S[I] = (ok ? v : 0) + S[I - 1] + S[I - N - 1] - S[I - N - 2];
      C[I] = (ok ? 1 : 0) + C[I - 1] + C[I - N - 1] - C[I - N - 2];
    }
    for (var y2 = 0; y2 < N; y2++) for (var x2 = 0; x2 < N; x2++) {
      if (a[y2 * N + x2] !== a[y2 * N + x2]) { out[y2 * N + x2] = NaN; continue; }
      var ya = Math.max(0, y2 - rad), yb = Math.min(N, y2 + rad + 1), xa = Math.max(0, x2 - rad), xb = Math.min(N, x2 + rad + 1);
      var A = ya * (N + 1), B = yb * (N + 1);
      var s = S[B + xb] - S[A + xb] - S[B + xa] + S[A + xa], c = C[B + xb] - C[A + xb] - C[B + xa] + C[A + xa];
      out[y2 * N + x2] = c ? s / c : NaN;
    }
    return out;
  };
  /* Change between two dates. Browse DN is log-scaled backscatter, so a difference ≈ a log-ratio.
     1) Relative radiometric normalisation: fit B → A on pseudo-invariant pixels (iteratively re-weighted,
        reduced-major-axis), removing per-image contrast stretch differences.
     2) CFAR threshold: noise σ estimated robustly (MAD) from the data; threshold = z·σ for the chosen
        false-alarm rate, so "change" means statistically significant change, not an arbitrary cut-off. */
  function median(arr) { var a = Float32Array.from(arr).sort(); return a.length ? a[a.length >> 1] : 0; }
  function mad(arr, m) { var b = new Float32Array(arr.length); for (var i = 0; i < arr.length; i++) b[i] = Math.abs(arr[i] - m); return median(b); }
  TW.Z = { '90': 1.645, '95': 1.96, '99': 2.576, '99.9': 3.291 };
  TW.changeDetect = function (A, B, N, o) {
    o = o || {};
    var fa = TW.boxFilter(A.lum, N, o.rad || 0), fb = TW.boxFilter(B.lum, N, o.rad || 0), n2 = N * N;
    var idx = [];
    for (var k = 0; k < n2; k++) if (fa[k] === fa[k] && fb[k] === fb[k]) idx.push(k);
    var step = Math.max(1, Math.floor(idx.length / 40000)), xa = [], xb = [];
    for (var s = 0; s < idx.length; s += step) { xa.push(fa[idx[s]]); xb.push(fb[idx[s]]); }
    var gain = 1, off = 0, invFrac = 1;
    if (o.normalize !== false && xa.length > 50) {
      var mA = median(xa), mB = median(xb), sA = mad(xa, mA) || 1, sB = mad(xb, mB) || 1;
      gain = Math.max(0.5, Math.min(2, sA / sB)); off = mA - gain * mB;
      for (var it = 0; it < 4; it++) {
        var r = xa.map(function (v, i) { return gain * xb[i] + off - v; }), mr = median(r), sr = 1.4826 * mad(r, mr) || 1;
        var sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, c = 0;
        for (var i = 0; i < r.length; i++) if (Math.abs(r[i] - mr) < 2 * sr) { var a = xa[i], b = xb[i]; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; c++; }
        if (c < 30) break;
        var ma = sa / c, mb = sb / c, va = saa / c - ma * ma, vb = sbb / c - mb * mb, cov = sab / c - ma * mb;
        if (vb <= 0 || va <= 0) break;
        gain = Math.max(0.5, Math.min(2, (cov >= 0 ? 1 : -1) * Math.sqrt(va / vb))); off = ma - gain * mb; invFrac = c / r.length;
      }
    }
    var diff = new Float32Array(n2), samp = [];
    for (var k2 = 0; k2 < n2; k2++) diff[k2] = gain * fb[k2] + off - fa[k2];
    for (var s2 = 0; s2 < idx.length; s2 += step) samp.push(diff[idx[s2]]);
    var md = median(samp), sigma = Math.max(0.5, 1.4826 * mad(samp, md));
    var z = TW.Z[o.far || '99'] || 2.576, thr = o.auto === false ? o.thr : Math.max(3, z * sigma);
    var up = 0, down = 0, n = 0, sum = 0, hist = [], bw = Math.max(1, thr / 4);
    for (var h0 = 0; h0 < 41; h0++) hist.push(0);
    for (var k3 = 0; k3 < n2; k3++) {
      var v = diff[k3]; if (v !== v) continue;
      n++; sum += v;
      if (v > thr) up++; else if (v < -thr) down++;
      hist[Math.max(0, Math.min(40, Math.round(v / bw) + 20))]++;
    }
    return { diff: diff, n: n, up: n ? up / n : 0, down: n ? down / n : 0, mean: n ? sum / n : 0, hist: hist, bw: bw, thr: thr, sigma: sigma, z: z, gain: gain, off: off, inv: invFrac };
  };
  /* Temporal baseline: per-pixel median of several earlier passes — suppresses speckle and one-off anomalies. */
  TW.medianSample = function (list) {
    var N = list[0].N, n2 = N * N, lum = new Float32Array(n2), vals = [], valid = 0;
    for (var k = 0; k < n2; k++) {
      vals.length = 0;
      for (var j = 0; j < list.length; j++) { var v = list[j].lum[k]; if (v === v) vals.push(v); }
      if (!vals.length) { lum[k] = NaN; continue; }
      vals.sort(function (a, b) { return a - b; });
      lum[k] = vals.length % 2 ? vals[vals.length >> 1] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2; valid++;
    }
    var rgba = new Uint8ClampedArray(n2 * 4);
    for (var q = 0; q < n2; q++) { var L2 = lum[q]; if (L2 === L2) { rgba[q * 4] = rgba[q * 4 + 1] = rgba[q * 4 + 2] = L2; rgba[q * 4 + 3] = 255; } }
    return { lum: lum, rgba: rgba, N: N, valid: valid / n2 };
  };
  TW.paintChange = function (canvas, res, N, thr, baseRgba) {
    canvas.width = N; canvas.height = N;
    var ctx = canvas.getContext('2d'), id = ctx.createImageData(N, N), o = id.data;
    for (var k = 0; k < N * N; k++) {
      var v = res.diff[k], p = k * 4, base = baseRgba ? (baseRgba[p] * 0.299 + baseRgba[p + 1] * 0.587 + baseRgba[p + 2] * 0.114) * 0.45 : 20;
      if (v !== v) { o[p] = o[p + 1] = o[p + 2] = 12; o[p + 3] = 255; continue; }
      var a = Math.min(1, Math.max(0, (Math.abs(v) - thr * 0.5) / (thr * 1.5)));
      var c = v > 0 ? [255, 159, 67] : [63, 167, 255];
      if (Math.abs(v) < thr) a *= 0.35;
      o[p] = base * (1 - a) + c[0] * a; o[p + 1] = base * (1 - a) + c[1] * a; o[p + 2] = base * (1 - a) + c[2] * a; o[p + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
  };
  TW.paintRGBA = function (canvas, s) {
    canvas.width = s.N; canvas.height = s.N;
    var ctx = canvas.getContext('2d'), id = ctx.createImageData(s.N, s.N);
    id.data.set(s.rgba);
    for (var k = 3; k < id.data.length; k += 4) if (!id.data[k]) { id.data[k - 3] = id.data[k - 2] = id.data[k - 1] = 10; id.data[k] = 255; }
    ctx.putImageData(id, 0, 0);
  };
  TW.meanLum = function (s) {
    var t = 0, n = 0; for (var k = 0; k < s.lum.length; k++) if (s.lum[k] === s.lum[k]) { t += s.lum[k]; n++; }
    return n ? t / n : null;
  };


  /* ---------- calendar export: native alerts on any phone/computer, even with the app closed ---------- */
  function icsDate(d) { return new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
  /* RFC 5545: escape \\ ; , and newlines in text values */
  function icsText(t) { return String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function utf8Len(ch) { var c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  /* RFC 5545: lines are at most 75 octets; fold on whole characters (never inside a UTF-8 sequence or emoji) */
  function fold(line) {
    var out = [], cur = '', n = 0;
    Array.from(line).forEach(function (ch) {
      var l = utf8Len(ch);
      if (n + l > 75) { out.push(cur); cur = ' '; n = 1; }
      cur += ch; n += l;
    });
    out.push(cur);
    return out.join('\r\n');
  }
  TW.makeICS = function (places) {
    var L2 = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TerraWaltz//NISAR passes//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:NISAR passes (TerraWaltz)'];
    var stamp = icsDate(Date.now()), base = location.href.split('#')[0];
    places.forEach(function (pl) {
      (pl.passes || []).forEach(function (p) {
        var lat = pl.latencyH || S.DEFAULT_LATENCY_H;
        var link = base + TW.buildHash('change', { lat: pl.lat.toFixed(4), lon: pl.lon.toFixed(4), name: pl.name });
        var what = 'NISAR T' + p.track + ' ' + p.dir + ' F' + p.frame;
        [['pass', p.next, '🛰 NISAR pass over ' + pl.name, 'Predicted ' + what + ' radar acquisition (12-day repeat orbit).'],
         ['data', new Date(new Date(p.next).getTime() + lat * 36e5).toISOString(), '📡 New NISAR data likely ready: ' + pl.name, 'Typical publication delay ≈ ' + Math.round(lat / 24 * 10) / 10 + ' days. Open TerraWaltz to see what changed.']
        ].forEach(function (ev) {
          L2.push('BEGIN:VEVENT', 'UID:tw-' + ev[0] + '-' + p.stack + '-' + pl.lat.toFixed(3) + '_' + pl.lon.toFixed(3) + '@terrawaltz', 'DTSTAMP:' + stamp,
            'DTSTART:' + icsDate(ev[1]), 'DTEND:' + icsDate(new Date(ev[1]).getTime() + 15 * 60000), 'RRULE:FREQ=DAILY;INTERVAL=' + TW.REPEAT_DAYS + ';COUNT=30',
            fold('SUMMARY:' + icsText(ev[2])), fold('DESCRIPTION:' + icsText(ev[3] + ' ' + link)), 'GEO:' + pl.lat.toFixed(4) + ';' + pl.lon.toFixed(4), fold('URL;VALUE=URI:' + link));
          if (ev[0] === 'data') L2.push('BEGIN:VALARM', 'ACTION:DISPLAY', fold('DESCRIPTION:' + icsText(ev[2])), 'TRIGGER:PT0M', 'END:VALARM');
          L2.push('END:VEVENT');
        });
      });
    });
    L2.push('END:VCALENDAR');
    return L2.join('\r\n') + '\r\n';
  };
  TW.saveFile = function (name, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };

  /* ---------- calibrated analysis kit (full-resolution HDF5 via NASA's official earthaccess login) ---------- */
  function pyStr(s) { return JSON.stringify(String(s)); }
  TW.makeCalibratedKit = function (o) {
    return [
      '#!/usr/bin/env python3',
      '"""TerraWaltz calibrated NISAR change kit',
      '',
      'Measures calibrated radar backscatter change (gamma-0, in dB) between two NISAR GCOV',
      'products over ' + o.name.replace(/"/g, "'") + ' — the full-resolution counterpart of the TerraWaltz change map.',
      '',
      'Setup (once):   pip install earthaccess h5py numpy pyproj matplotlib',
      'Run:            python ' + o.file,
      'Login:          a free NASA Earthdata account (https://urs.earthdata.nasa.gov/users/new);',
      '                earthaccess asks for it once, or reads ~/.netrc / EARTHDATA_USERNAME + EARTHDATA_PASSWORD.',
      '"""',
      'import sys, os',
      'import numpy as np',
      'import h5py, earthaccess',
      'from pyproj import Transformer',
      '',
      'BEFORE_URL = ' + pyStr(o.a),
      'AFTER_URL = ' + pyStr(o.b),
      'LAT, LON, BOX_KM = ' + o.lat.toFixed(5) + ', ' + o.lon.toFixed(5) + ', ' + o.km,
      'LOOKS = 5          # boxcar window (pixels) to suppress speckle before the ratio',
      'THRESH_DB = 3.0    # |change| above this is reported as significant',
      '',
      'def find_grid(f):',
      '    for band in ("LSAR", "SSAR"):',
      '        for freq in ("frequencyA", "frequencyB"):',
      '            p = f"/science/{band}/GCOV/grids/{freq}"',
      '            if p in f:',
      '                return f[p]',
      '    f.visit(print)',
      '    sys.exit("GCOV grid group not found - see the file layout printed above")',
      '',
      'def crop(path, pol=None):',
      '    with h5py.File(path, "r") as f:',
      '        g = find_grid(f)',
      '        pols = [p for p in ("HHHH", "VVVV", "HVHV", "VHVH") if p in g]',
      '        pol = pol if pol in pols else pols[0]',
      '        x, y = g["xCoordinates"][:], g["yCoordinates"][:]',
      '        proj = g["projection"]',
      '        epsg = int(proj.attrs.get("epsg_code", proj[()]))',
      '        tr = Transformer.from_crs(4326, epsg, always_xy=True)',
      '        dlat = BOX_KM / 2 / 110.574',
      '        dlon = BOX_KM / 2 / (111.32 * np.cos(np.radians(LAT)))',
      '        xs, ys = tr.transform([LON - dlon, LON + dlon, LON - dlon, LON + dlon], [LAT - dlat, LAT - dlat, LAT + dlat, LAT + dlat])',
      '        ix = np.where((x >= min(xs)) & (x <= max(xs)))[0]',
      '        iy = np.where((y >= min(ys)) & (y <= max(ys)))[0]',
      '        if ix.size == 0 or iy.size == 0:',
      '            sys.exit("The box does not overlap " + os.path.basename(path))',
      '        data = g[pol][iy.min():iy.max() + 1, ix.min():ix.max() + 1].astype("float64")',
      '        return data, x[ix.min():ix.max() + 1], y[iy.min():iy.max() + 1], pol, epsg',
      '',
      'def boxcar(a, n):',
      '    m = np.isfinite(a) & (a > 0)',
      '    v = np.where(m, a, 0.0)',
      '    k = np.ones(n) / n',
      '    sm = lambda z: np.apply_along_axis(lambda r: np.convolve(r, k, "same"), 0, np.apply_along_axis(lambda r: np.convolve(r, k, "same"), 1, z))',
      '    num, den = sm(v), sm(m.astype(float))',
      '    with np.errstate(invalid="ignore", divide="ignore"):',
      '        return np.where(den > 0.5, num / den, np.nan)',
      '',
      'earthaccess.login()',
      'files = earthaccess.download([BEFORE_URL, AFTER_URL], local_path="nisar_data")',
      'local = {os.path.basename(str(p)): str(p) for p in files}',
      'try:',
      '    path_a, path_b = (local[os.path.basename(u)] for u in (BEFORE_URL, AFTER_URL))',
      'except KeyError:',
      '    sys.exit("Download failed - check your Earthdata login and try again")',
      'A, xa, ya, pol, epsg = crop(path_a)',
      'B, xb, yb, _, _ = crop(path_b, pol)',
      '# put B on A\'s grid by nearest coordinate; pixels B does not cover become NaN instead of edge copies',
      'iy = np.abs(yb[None, :] - ya[:, None]).argmin(1)',
      'ix = np.abs(xb[None, :] - xa[:, None]).argmin(1)',
      'dy, dx = abs(ya[1] - ya[0]) if len(ya) > 1 else 1.0, abs(xa[1] - xa[0]) if len(xa) > 1 else 1.0',
      'B = B[iy][:, ix]',
      'B[np.abs(yb[iy] - ya) > dy / 2, :] = np.nan',
      'B[:, np.abs(xb[ix] - xa) > dx / 2] = np.nan',
      'with np.errstate(invalid="ignore", divide="ignore"):',
      '    ratio_db = 10 * np.log10(boxcar(B, LOOKS) / boxcar(A, LOOKS))',
      'ok = np.isfinite(ratio_db)',
      'print(f"Polarisation {pol}, EPSG:{epsg}, {ok.sum()} valid pixels")',
      'print(f"Median gamma0 before: {10*np.log10(np.nanmedian(A[A>0])):.2f} dB   after: {10*np.log10(np.nanmedian(B[np.isfinite(B) & (B>0)])):.2f} dB")',
      'print(f"Brighter by > {THRESH_DB} dB: {100*np.mean(ratio_db[ok] > THRESH_DB):.2f} %")',
      'print(f"Darker  by > {THRESH_DB} dB: {100*np.mean(ratio_db[ok] < -THRESH_DB):.2f} %")',
      'np.savez_compressed("terrawaltz_change.npz", ratio_db=ratio_db, x=xa, y=ya, epsg=epsg)',
      'try:',
      '    import matplotlib.pyplot as plt',
      '    ext = [xa.min(), xa.max(), ya.min(), ya.max()]',
      '    fig, ax = plt.subplots(1, 3, figsize=(15, 5))',
      '    with np.errstate(invalid="ignore", divide="ignore"):',
      '        db_a, db_b = 10 * np.log10(A), 10 * np.log10(B)',
      '    for a, img, t in ((ax[0], db_a, "Before γ0 (dB)"), (ax[1], db_b, "After γ0 (dB)")):',
      '        im = a.imshow(img, cmap="gray", vmin=-25, vmax=0, extent=ext); a.set_title(t); fig.colorbar(im, ax=a)',
      '    im = ax[2].imshow(ratio_db, cmap="RdBu_r", vmin=-6, vmax=6, extent=ext); ax[2].set_title("Change (dB)"); fig.colorbar(im, ax=ax[2])',
      '    fig.suptitle(' + pyStr('NISAR change at ' + o.name) + ')',
      '    fig.savefig("terrawaltz_change.png", dpi=150, bbox_inches="tight")',
      '    print("Saved terrawaltz_change.png and terrawaltz_change.npz")',
      'except ImportError:',
      '    print("Saved terrawaltz_change.npz (install matplotlib for the PNG)")',
      ''].join('\n');
  };
  TW.makeDownloadScript = function (granules, label) {
    var urls = granules.filter(function (g2) { return g2.h5; }).map(function (g2) { return g2.h5; });
    return ['#!/usr/bin/env python3', '"""Download ' + urls.length + ' NISAR products (' + label.replace(/"/g, "'") + ') with NASA earthaccess.', '',
      'pip install earthaccess   ·   python this_file.py   ·   free Earthdata login asked once', '"""', 'import earthaccess', 'URLS = [',
      urls.map(function (u) { return '    ' + pyStr(u) + ','; }).join('\n'), ']', 'earthaccess.login()', 'earthaccess.download(URLS, local_path="nisar_data")', ''].join('\n');
  };

  /* ---------- curated places where Earth "dances" ---------- */
  TW.HOTSPOTS = [
    { n: 'Kīlauea volcano, Hawaiʻi', lat: 19.406, lon: -155.283, k: 'Volcano' },
    { n: 'Mount Etna, Italy', lat: 37.751, lon: 14.993, k: 'Volcano' },
    { n: 'Reykjanes Peninsula, Iceland', lat: 63.88, lon: -22.43, k: 'Volcano' },
    { n: 'Sermeq Kujalleq (Jakobshavn), Greenland', lat: 69.17, lon: -49.6, k: 'Glacier' },
    { n: 'Mexico City subsidence', lat: 19.43, lon: -99.13, k: 'Subsidence' },
    { n: 'Central Valley, California', lat: 36.3, lon: -119.6, k: 'Farming' },
    { n: 'Punjab farmland, India', lat: 30.9, lon: 75.85, k: 'Farming' },
    { n: 'Rondônia, Amazon forest', lat: -9.9, lon: -63.0, k: 'Forest' },
    { n: 'Sundarbans mangroves', lat: 21.95, lon: 89.18, k: 'Wetland' },
    { n: 'Okavango Delta, Botswana', lat: -19.3, lon: 22.9, k: 'Wetland' },
    { n: 'Lagos coast, Nigeria', lat: 6.45, lon: 3.4, k: 'Coast' },
    { n: 'Niger Delta, Nigeria', lat: 5.0, lon: 6.3, k: 'Wetland' },
    { n: 'Brahmaputra floodplain, Bangladesh', lat: 25.0, lon: 89.7, k: 'Flood' },
    { n: 'Groningen gas field, Netherlands', lat: 53.3, lon: 6.8, k: 'Subsidence' },
    { n: 'Kathmandu, Nepal', lat: 27.7, lon: 85.32, k: 'Earthquake' },
    { n: 'Jakarta, Indonesia', lat: -6.2, lon: 106.82, k: 'Subsidence' },
    { n: 'Lake Chad', lat: 13.3, lon: 14.1, k: 'Wetland' },
    { n: 'Mississippi Delta, USA', lat: 29.2, lon: -89.6, k: 'Wetland' }
  ];
  TW.searchPlace = function (q) {
    q = (q || '').trim();
    var m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) return Promise.resolve([{ n: TW.fmtLL(+m[1], +m[2]), lat: +m[1], lon: +m[2] }]);
    var lq = q.toLowerCase(), local = TW.HOTSPOTS.filter(function (h) { return h.n.toLowerCase().indexOf(lq) >= 0; });
    if (!TW.online()) return Promise.resolve(local);
    return TW.getJSON('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=' + encodeURIComponent(q), { key: 'geo:' + lq })
      .then(function (r) {
        return local.concat((r.data || []).map(function (x) { return { n: x.display_name, lat: +x.lat, lon: +x.lon }; }));
      }).catch(function () { return local; });
  };

  /* ---------- live hazards to correlate with NISAR passes ---------- */
  TW.EVENT_ICONS = { wildfires: '🔥', volcanoes: '🌋', floods: '🌊', severeStorms: '🌀', earthquakes: '⚠️', landslides: '⛰️', seaLakeIce: '🧊', snow: '❄️', drought: '☀️', dustHaze: '🌫️', tempExtremes: '🌡️', manmade: '🏭', waterColor: '💧' };
  TW.fetchEvents = function () {
    var eo = TW.getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=all&days=60&limit=300').then(function (r) {
      return { stale: r.stale, time: r.time, list: (r.data.events || []).map(function (e) {
        var gm = e.geometry && e.geometry.length ? e.geometry[e.geometry.length - 1] : null, c = gm && gm.coordinates;
        if (!c) return null;
        if (gm.type === 'Polygon') { var ring = c[0], sx = 0, sy = 0; ring.forEach(function (p) { sx += p[0]; sy += p[1]; }); c = [sx / ring.length, sy / ring.length]; }
        var cat = e.categories && e.categories[0] ? e.categories[0].id : 'other';
        return { id: e.id, title: e.title, cat: cat, catTitle: e.categories && e.categories[0] ? e.categories[0].title : cat, date: gm.date, start: e.geometry[0].date, lon: +c[0], lat: +c[1], src: 'NASA EONET', link: e.link, closed: e.closed };
      }).filter(Boolean) };
    }).catch(function () { return { list: [], err: true }; });
    var eq = TW.getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson').then(function (r) {
      return { stale: r.stale, time: r.time, list: (r.data.features || []).filter(function (f) { return f.properties.mag >= 5.5; }).map(function (f) {
        return { id: f.id, title: 'M' + f.properties.mag.toFixed(1) + ' earthquake — ' + f.properties.place, cat: 'earthquakes', catTitle: 'Earthquakes', date: new Date(f.properties.time).toISOString(), start: new Date(f.properties.time).toISOString(), lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], src: 'USGS', link: f.properties.url, mag: f.properties.mag };
      }) };
    }).catch(function () { return { list: [], err: true }; });
    return Promise.all([eo, eq]).then(function (a) {
      var all = a[0].list.concat(a[1].list).filter(function (e) { return isFinite(e.lat) && isFinite(e.lon); });
      all.sort(function (x, y) { return x.date < y.date ? 1 : -1; });
      var times = [a[0], a[1]].filter(function (x) { return x.stale; }).map(function (x) { return x.time; });
      return { list: all, stale: times.length > 0, time: times.length ? Math.min.apply(null, times) : Date.now(), err: a[0].err && a[1].err };
    });
  };
})(window);
