/* TerraWaltz views: Live, Explore, Change Lab, Events, Watch, Install, About, More. */
(function (g) {
  'use strict';
  var TW = g.TW, $ = TW.$, esc = TW.esc;

  /* ================= shared map helpers ================= */
  function gibs(layer, time, level, ext, max) {
    return L.tileLayer('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' + layer + '/default/' + time + '/GoogleMapsCompatible_Level' + level + '/{z}/{y}/{x}.' + ext,
      { maxNativeZoom: level, maxZoom: max || 18, attribution: 'Imagery: <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>', crossOrigin: true });
  }
  TW.gibs = gibs;
  TW.makeMap = function (el, o) {
    o = o || {};
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    var esri = function (path, attr) {
      return L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/' + path + '/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, crossOrigin: true, attribution: attr || 'Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors' });
    };
    var bases = {
      'Map': L.layerGroup([esri(light ? 'Canvas/World_Light_Gray_Base' : 'Canvas/World_Dark_Gray_Base'), esri(light ? 'Canvas/World_Light_Gray_Reference' : 'Canvas/World_Dark_Gray_Reference')]),
      'Satellite': L.layerGroup([
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, crossOrigin: true, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }),
        esri('Reference/World_Boundaries_and_Places')]),
      'NASA Blue Marble': gibs('BlueMarble_ShadedRelief_Bathymetry', '2004-08-01', 8, 'jpeg'),
      'NASA Night Lights': gibs('VIIRS_Black_Marble', '2016-01-01', 8, 'png'),
      'Streets (OSM)': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, crossOrigin: true, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' })
    };
    var map = L.map(el, { worldCopyJump: true, minZoom: 2, zoomSnap: 0.5, preferCanvas: false, tap: true }).setView(o.center || [20, 10], o.zoom || 2);
    var chosen = TW.pref.get('basemap', 'Map');
    (bases[chosen] || bases.Map).addTo(map);
    map._twControl = L.control.layers(bases, o.overlays || {}, { position: 'topright', collapsed: true }).addTo(map);
    map.on('baselayerchange', function (e) { TW.pref.set('basemap', e.name); });
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
    setTimeout(function () { map.invalidateSize(); }, 60);
    return map;
  };
  TW.pinIcon = function () { return L.divIcon({ className: '', html: '<div class="pin-pulse"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }); };
  TW.footprint = function (gr, opts) {
    if (!gr.poly || gr.dateline) return null;
    var col = (TW.PRODUCTS[gr.urgent ? 'UR' : gr.product] || TW.PRODUCTS.GCOV).color;
    return L.polygon(gr.poly, L.extend({ color: col, weight: 1.4, fillOpacity: 0.12, opacity: 0.9 }, opts || {}));
  };
  /* Put a georeferenced NISAR browse image on a map; returns a handle to remove it. */
  TW.showOverlay = function (map, gr, opacity) {
    var h = { layer: null, url: null, gone: false, remove: function () { h.gone = true; if (h.layer) map.removeLayer(h.layer); if (h.url && h.url.indexOf('blob:') === 0) URL.revokeObjectURL(h.url); } };
    if (!gr.browse) return Promise.reject(new Error('No browse image for this granule'));
    if (gr.dateline) return Promise.reject(new Error('Footprint crosses the antimeridian — overlay not supported'));
    h.ready = TW.loadImage(gr.browse).then(function (img) {
      var geo = TW.georef(img, gr);
      if (!geo) throw new Error('Image has no valid pixels');
      var m = TW.mercatorOverlay(img, geo);
      return TW.overlayUrl(m.canvas).then(function (url) {
        h.url = url;
        if (h.gone) { h.remove(); return h; }
        h.layer = L.imageOverlay(url, m.bounds, { opacity: opacity == null ? 0.85 : opacity, interactive: false, className: 'nisar-overlay' }).addTo(map);
        h.bounds = m.bounds;
        return h;
      });
    });
    return Promise.resolve(h);
  };
  function prodTag(gr) { return '<span class="tag ' + (gr.urgent ? 'UR' : gr.product) + '">' + (gr.urgent ? 'UR·' : '') + esc(gr.product) + '</span>'; }
  TW.prodTag = prodTag;
  function thumbHtml(gr) {
    return gr.thumb ? '<img loading="lazy" decoding="async" crossorigin="anonymous" alt="" src="' + esc(gr.thumb) + '">' : '<span class="faint small">—</span>';
  }
  TW.thumbHtml = thumbHtml;
  function granuleLine(gr) {
    if (gr.ref) return TW.fmtShort(gr.ref) + ' → ' + TW.fmtShort(gr.sec) + ' · ' + TW.days(gr.ref, gr.sec) + ' d';
    return TW.fmtDT(gr.start);
  }
  TW.granuleLine = granuleLine;
  function staleBanner(r) {
    return r && r.stale ? '<div class="banner">Offline — showing NISAR data saved ' + esc(TW.ago(r.time)) + '. It refreshes automatically when you reconnect.</div>' : '';
  }
  TW.staleBanner = staleBanner;
  function placePicker(onPick, opts) {
    opts = opts || {};
    var box = TW.el('div', 'card tight');
    box.innerHTML = '<form class="search" role="search"><label class="sr" for="plq">Search a place</label>' +
      '<input id="plq" class="input" type="search" placeholder="Search a place or type lat, lon (e.g. 19.41, -155.28)" autocomplete="off" enterkeyhint="search">' +
      '<button class="btn btn-primary" type="submit">Search</button><button class="btn" type="button" data-geo title="Use my location" aria-label="Use my location">📍</button></form>' +
      '<div class="results list" style="max-height:220px;margin-top:8px"></div>' +
      '<div class="small muted" style="margin-top:8px">Or try a place where Earth is dancing:</div><div class="suggest">' +
      TW.HOTSPOTS.slice(0, opts.n || 12).map(function (h, i) { return '<button type="button" class="chip" data-hs="' + i + '">' + esc(h.n.split(',')[0]) + ' <span class="faint">· ' + esc(h.k) + '</span></button>'; }).join('') + '</div>';
    var res = $('.results', box), found = [];
    TW.on(res, 'click', '[data-r]', function (ev, t) { res.innerHTML = ''; onPick(found[+t.getAttribute('data-r')]); });
    $('form', box).addEventListener('submit', function (e) {
      e.preventDefault();
      var q = $('#plq', box).value; if (!q.trim()) return;
      res.innerHTML = '<div class="small muted"><span class="spinner"></span> Searching…</div>';
      TW.searchPlace(q).then(function (list) {
        if (!list.length) { res.innerHTML = '<div class="empty small">No places found' + (TW.online() ? '' : ' (offline: try a suggested place or lat, lon)') + '.</div>'; return; }
        found = list;
        res.innerHTML = list.map(function (p, i) { return '<button type="button" class="item" data-r="' + i + '"><div class="meta"><div class="t">' + esc(p.n) + '</div><div class="d">' + TW.fmtLL(p.lat, p.lon) + '</div></div></button>'; }).join('');
      });
    });
    TW.on(box, 'click', '[data-hs]', function (e, t) { onPick(TW.HOTSPOTS[+t.getAttribute('data-hs')]); });
    $('[data-geo]', box).addEventListener('click', function () {
      if (!navigator.geolocation) { TW.toast('Location is not available on this device', 'err'); return; }
      navigator.geolocation.getCurrentPosition(function (p) { onPick({ n: 'My location', lat: p.coords.latitude, lon: p.coords.longitude }); },
        function () { TW.toast('Could not get your location — permission denied or unavailable.', 'err'); }, { timeout: 12000, maximumAge: 600000 });
    });
    return box;
  }
  TW.placePicker = placePicker;

  /* ---------- watchlist (IndexedDB so the service worker can check it in the background) ---------- */
  TW.watch = {
    list: function () { return KV.get('watch').then(function (w) { return w || []; }); },
    add: function (p) {
      return TW.watch.list().then(function (w) {
        if (w.some(function (x) { return Math.abs(x.lat - p.lat) < 1e-3 && Math.abs(x.lon - p.lon) < 1e-3; })) { TW.toast('Already on your watchlist'); return w; }
        w.push({ id: 'w' + Date.now(), name: p.n || TW.fmtLL(p.lat, p.lon), lat: +p.lat, lon: +p.lon, added: Date.now(), lastSeen: null, newCount: 0 });
        return KV.set('watch', w).then(function () { TW.toast('★ Added to Watch — TerraWaltz will flag new NISAR passes here'); return w; });
      });
    },
    save: function (w) { return KV.set('watch', w); }
  };

  /* ================= LIVE ================= */
  TW.views.live = { title: 'Live', render: function (page) {
    var lastLoad = 0, timers = [], map, layer = L.layerGroup(), overlay = null, data = [], prods = TW.pref.get('liveProds', ['GCOV', 'GUNW', 'GOFF', 'UR']);
    page.innerHTML =
      '<section class="hero"><div class="kicker">NASA-ISRO Synthetic Aperture Radar · live</div>' +
      '<h1>Watch Earth\'s surface <span>dance</span> — in radar.</h1>' +
      '<p class="muted" style="max-width:760px">TerraWaltz pulls the newest NISAR radar acquisitions straight from NASA every time you open it, then lets you see what changed: floods, fires, earthquakes, volcanoes, glaciers, forests and farms — day or night, through clouds, anywhere on Earth.</p>' +
      '<div class="steps"><span class="step"><b>1</b>Pick a place</span><span class="step"><b>2</b>Choose two dates</span><span class="step"><b>3</b>See &amp; measure the change</span></div>' +
      '<div class="btn-row" style="margin-top:14px"><a class="btn btn-lime" href="#/explore">⌖ Explore a place</a><a class="btn btn-primary" href="#/change">◐ Open Change Lab</a><a class="btn" href="#/events">⚑ Disasters seen by NISAR</a><a class="btn" href="#/learn">? How radar sees change</a></div></section>' +
      '<div id="liveBanner"></div>' +
      '<div class="grid g4" id="stats">' + ['GCOV', 'GUNW', 'GOFF', 'UR'].map(function (k) {
        return '<div class="stat" style="--c:' + TW.PRODUCTS[k].color + '"><div class="l">' + esc(TW.PRODUCTS[k].short) + ' · ' + k + '</div><div class="v" data-hit="' + k + '"><span class="skel" style="display:inline-block;width:90px;height:26px"></span></div><div class="s" data-24="' + k + '">granules in NASA archive</div></div>';
      }).join('') + '</div>' +
      '<div class="split" style="margin-top:14px"><div class="card tight"><div class="page-head" style="margin:2px 4px 10px"><div><h2 style="margin:0"><span class="live-dot"></span>Newest NISAR acquisitions</h2><div class="small muted" id="liveTime">Connecting to NASA CMR…</div></div>' +
      '<div class="chips" id="prodChips">' + TW.PRODUCT_KEYS.map(function (k) { return '<button class="chip" aria-pressed="' + (prods.indexOf(k) >= 0) + '" data-p="' + k + '"><span class="sw" style="--c:' + TW.PRODUCTS[k].color + '"></span>' + k + '</button>'; }).join('') +
      '<button class="btn btn-sm" id="refresh" title="Refresh now">↻ Refresh</button></div></div><div id="liveMap" class="map"></div></div>' +
      '<div class="card tight"><h2 style="margin:4px 4px 10px">Latest passes <span class="badge" id="liveCount"></span></h2><div class="list" id="liveList"><div class="skel" style="height:64px"></div><div class="skel" style="height:64px"></div><div class="skel" style="height:64px"></div></div></div></div>' +
      '<div class="grid g2" style="margin-top:14px"><div class="card"><h2>NISAR activity · last 14 days</h2><p class="small muted">GCOV + GUNW + GOFF granules by acquisition date (UTC), counted live from NASA\'s Common Metadata Repository. The most recent days keep filling in for ≈2 days while NASA processes new passes.</p><div class="bars" id="bars"></div><div class="bars-l" id="barsL"></div></div>' +
      '<div class="card"><h2>What each NISAR product reveals</h2>' + TW.PRODUCT_KEYS.map(function (k) { return '<p class="small"><span class="tag ' + k + '">' + k + '</span> ' + esc(TW.PRODUCTS[k].what) + '</p>'; }).join('') + '</div></div>';

    map = TW.makeMap($('#liveMap', page), { center: [20, 0], zoom: 2 });
    layer.addTo(map);
    var legend = L.control({ position: 'bottomright' });
    legend.onAdd = function () { var d = L.DomUtil.create('div', 'map-legend'); d.innerHTML = TW.PRODUCT_KEYS.map(function (k) { return '<div><i style="background:' + TW.PRODUCTS[k].color + '"></i>' + esc(TW.PRODUCTS[k].short) + '</div>'; }).join(''); return d; };
    legend.addTo(map);

    function popupHtml(gr) {
      return '<div style="min-width:200px">' + prodTag(gr) + ' <b>' + esc(gr.dir) + '</b> · track ' + esc(gr.track) + ' · frame ' + esc(gr.frame) +
        '<div class="small muted" style="margin:4px 0">' + granuleLine(gr) + '</div>' +
        (gr.thumb ? '<img crossorigin="anonymous" src="' + esc(gr.thumb) + '" alt="" style="width:100px;height:100px;object-fit:contain;background:#0a0820;border-radius:8px">' : '') +
        '<div class="btn-row" style="margin-top:6px"><button class="btn btn-sm btn-lime" data-ov="' + esc(gr.id) + '">Show radar image</button>' +
        '<a class="btn btn-sm" href="' + TW.buildHash('explore', { lat: gr.center[0].toFixed(4), lon: gr.center[1].toFixed(4) }) + '">Explore here</a></div></div>';
    }
    function select(gr) {
      if (!gr || !gr.center) return;
      TW.$$('.item', page).forEach(function (x) { x.classList.toggle('sel', x.getAttribute('data-id') === gr.id); });
      map.flyTo(gr.center, Math.max(map.getZoom(), 6), { duration: 0.8 });
      L.popup({ maxWidth: 280 }).setLatLng(gr.center).setContent(popupHtml(gr)).openOn(map);
    }
    function draw() {
      layer.clearLayers();
      var shown = data.filter(function (x) { return prods.indexOf(x.urgent ? 'UR' : x.product) >= 0; });
      shown.forEach(function (gr) {
        var fp = TW.footprint(gr); if (!fp) return;
        fp.on('click', function () { select(gr); });
        layer.addLayer(fp);
      });
      $('#liveCount', page).textContent = shown.length;
      var list = $('#liveList', page);
      list.innerHTML = shown.length ? shown.slice(0, 80).map(function (gr) {
        return '<button class="item" data-id="' + esc(gr.id) + '"><div class="th">' + thumbHtml(gr) + '</div><div class="meta"><div class="t">' + prodTag(gr) + ' ' + esc(gr.dir) + ' · T' + esc(gr.track) + ' F' + esc(gr.frame) + '</div><div class="d">' + granuleLine(gr) + ' · ' + esc(TW.ago(gr.start)) + '</div></div></button>';
      }).join('') : '<div class="empty">No granules for the selected products.</div>';
    }
    TW.on($('#liveList', page), 'click', '.item', function (e, t) { select(data.filter(function (x) { return x.id === t.getAttribute('data-id'); })[0]); });
    map.on('popupopen', function (e) {
      var b = e.popup.getElement().querySelector('[data-ov]'); if (!b) return;
      b.addEventListener('click', function () {
        var gr = data.filter(function (x) { return x.id === b.getAttribute('data-ov'); })[0];
        b.disabled = true; b.innerHTML = '<span class="spinner"></span> Loading…';
        if (overlay) overlay.remove();
        TW.showOverlay(map, gr, 0.9).then(function (h) { overlay = h; return h.ready; }).then(function (h) {
          b.textContent = 'Shown ✓'; if (h.bounds) map.fitBounds(h.bounds, { maxZoom: 9 });
        }).catch(function (err) { b.textContent = 'Unavailable'; TW.toast(err.message, 'err'); });
      });
    });
    TW.on($('#prodChips', page), 'click', '[data-p]', function (e, t) {
      var k = t.getAttribute('data-p'), i = prods.indexOf(k);
      if (i >= 0) { if (prods.length > 1) prods.splice(i, 1); } else prods.push(k);
      TW.pref.set('liveProds', prods);
      TW.$$('[data-p]', page).forEach(function (c) { c.setAttribute('aria-pressed', prods.indexOf(c.getAttribute('data-p')) >= 0); });
      draw();
    });

    function load() {
      $('#liveTime', page).innerHTML = '<span class="spinner"></span> Fetching live from NASA…';
      TW.search({ products: TW.PRODUCT_KEYS, limit: 250, key: 'live' }).then(function (r) {
        data = r.granules; draw();
        $('#liveBanner', page).innerHTML = staleBanner(r);
        var newest = data[0];
        lastLoad = Date.now();
        $('#liveTime', page).textContent = (r.stale ? 'Offline · saved ' + TW.ago(r.time) : 'Live · updated ' + TW.fmtDT(r.time).slice(-9)) + (newest ? ' · newest pass acquired ' + TW.ago(newest.start) : '');
      }).catch(function () {
        $('#liveTime', page).textContent = 'Could not reach NASA right now — will retry.';
        $('#liveList', page).innerHTML = '<div class="empty">NASA CMR is unreachable and nothing is saved yet. Check your connection.</div>';
      });
      TW.PRODUCT_KEYS.forEach(function (k) {
        TW.count([k], null, null, 'hits:' + k).then(function (c) { var e = $('[data-hit="' + k + '"]', page); if (e) e.textContent = TW.num(c.n); }).catch(function () { var e = $('[data-hit="' + k + '"]', page); if (e) e.textContent = '—'; });
        var since = new Date(Date.now() - 3 * 864e5); since.setUTCMinutes(0, 0, 0);
        TW.count([k], since, null, 'h72:' + k).then(function (c) { var e = $('[data-24="' + k + '"]', page); if (e) e.textContent = 'in archive · +' + TW.num(c.n) + ' acquired in the last 3 days' + (c.stale ? ' (saved ' + TW.ago(c.time) + ')' : ''); }).catch(function () { /* keep label */ });
      });
      loadBars();
    }
    function loadBars() {
      var days = [], today = new Date(); today.setUTCHours(0, 0, 0, 0);
      for (var i = 13; i >= 0; i--) days.push(new Date(today.getTime() - i * 864e5));
      Promise.all(days.map(function (d) {
        var key = 'day:' + d.toISOString().slice(0, 10);
        return TW.count(['GCOV', 'GUNW', 'GOFF'], d, new Date(d.getTime() + 864e5 - 1000), key).then(function (c) { return c.n || 0; }).catch(function () { return 0; });
      })).then(function (counts) {
        var mx = Math.max.apply(null, counts.concat([1])), bars = $('#bars', page), lbl = $('#barsL', page);
        if (!bars) return;
        bars.innerHTML = counts.map(function (c, i) { return '<div style="height:' + Math.max(2, c / mx * 100) + '%" title="' + TW.fmtDate(days[i]) + ': ' + TW.num(c) + ' granules"></div>'; }).join('');
        lbl.innerHTML = days.map(function (d, i) { return '<span>' + (i % 2 ? '' : d.getUTCDate()) + '</span>'; }).join('');
      });
    }
    $('#refresh', page).addEventListener('click', load);
    load();
    timers.push(setInterval(function () { if (TW.online() && document.visibilityState === 'visible') load(); }, 5 * 60 * 1000));
    TW.onReconnect = load;
    var onVis = function () { if (document.visibilityState === 'visible' && TW.online() && Date.now() - lastLoad > 3 * 60 * 1000) load(); };
    document.addEventListener('visibilitychange', onVis);
    return function () { timers.forEach(clearInterval); TW.onReconnect = null; document.removeEventListener('visibilitychange', onVis); if (overlay) overlay.remove(); map.remove(); };
  } };

  /* ================= EXPLORE ================= */
  TW.views.explore = { title: 'Explore', render: function (page, params) {
    var map, marker = null, overlay = null, optical = null, all = [], stacks = [], prod = params.p || 'GCOV', stackKey = params.stack || null, sel = null, here = null;
    page.innerHTML = '<div class="page-head"><div><div class="kicker">Explore</div><h1>Every NISAR pass over any place</h1><p>Search or tap the map. TerraWaltz asks NASA for every NISAR radar acquisition covering that point, groups them by orbit geometry, and lets you lay each radar image on the map.</p></div></div>' +
      '<div class="split"><div><div id="exMap" class="map tall"></div></div><div class="grid" id="side"></div></div>';
    var side = $('#side', page);
    side.appendChild(placePicker(function (p) { setPoint(p.lat, p.lon, p.n); }));
    var panel = TW.el('div', 'card'); panel.innerHTML = '<div class="empty">📍 Tap anywhere on the map or search a place to list NISAR acquisitions there.</div>';
    side.appendChild(panel);
    map = TW.makeMap($('#exMap', page), { center: [20, 0], zoom: 2 });
    map.on('click', function (e) { setPoint(e.latlng.lat, L.Util.wrapNum(e.latlng.lng, [-180, 180], true)); });
    var lastR = null;
    TW.on(panel, 'click', '[data-prod]', function (e, t) { prod = t.getAttribute('data-prod'); stackKey = null; TW.setParams({ lat: here.lat.toFixed(4), lon: here.lon.toFixed(4), name: here.n, p: prod }); renderPanel(lastR); });
    TW.on(panel, 'click', '[data-stack]', function (e, t) { stackKey = t.getAttribute('data-stack'); renderPanel(lastR); });
    TW.on(panel, 'click', '[data-g]', function (e, t) { pick(t.getAttribute('data-g')); });
    TW.on(panel, 'click', '[data-cal]', function () { TW.calendarFor([{ name: here.n, lat: here.lat, lon: here.lon, passes: here.passes, latencyH: here.latencyH }]); });
    TW.on(panel, 'click', '[data-script]', function () {
      var st = stacks.filter(function (x) { return x.key === stackKey; })[0]; if (!st) return;
      TW.saveFile('nisar_download_' + prod + '_' + st.key + '.py', TW.makeDownloadScript(st.items, prod + ' T' + st.track + ' ' + st.dir + ' F' + st.frame + ' over ' + here.n), 'text/x-python');
      TW.earthdataHelp('kit');
    });
    TW.on(panel, 'click', '[data-edl]', function () { TW.earthdataHelp('file'); });
    TW.on(panel, 'click', '[data-h5]', function (e, t) { if (!TW.pref.get('edlSeen', false)) { e.preventDefault(); TW.earthdataHelp('file', t.getAttribute('href')); } });

    function setPoint(lat, lon, name) {
      here = { lat: +lat, lon: +lon, n: name || TW.fmtLL(+lat, +lon) };
      if (marker) map.removeLayer(marker);
      marker = L.marker([lat, lon], { icon: TW.pinIcon() }).addTo(map);
      map.flyTo([lat, lon], Math.max(map.getZoom(), 7), { duration: 0.8 });
      TW.setParams({ lat: (+lat).toFixed(4), lon: (+lon).toFixed(4), name: name || '', p: prod });
      load();
    }
    function load() {
      panel.innerHTML = '<h2>' + esc(here.n) + '</h2><div class="small muted"><span class="spinner"></span> Asking NASA for NISAR passes over ' + TW.fmtLL(here.lat, here.lon) + '…</div>';
      TW.search({ products: TW.PRODUCT_KEYS, point: [here.lat, here.lon], limit: 600, key: 'pt:' + here.lat.toFixed(3) + ',' + here.lon.toFixed(3) }).then(function (r) {
        all = r.granules; renderPanel(r);
      }).catch(function () { panel.innerHTML = '<div class="empty">Could not reach NASA CMR and nothing is saved for this place yet.</div>'; });
    }
    function renderPanel(r) {
      lastR = r;
      var counts = {}; TW.PRODUCT_KEYS.forEach(function (k) { counts[k] = 0; });
      all.forEach(function (x) { counts[x.urgent ? 'UR' : x.product] = (counts[x.urgent ? 'UR' : x.product] || 0) + 1; });
      if (!counts[prod]) prod = TW.PRODUCT_KEYS.filter(function (k) { return counts[k]; })[0] || 'GCOV';
      var items = all.filter(function (x) { return (x.urgent ? 'UR' : x.product) === prod; });
      stacks = TW.groupStacks(items);
      if (!stackKey || !stacks.some(function (s) { return s.key === stackKey; })) stackKey = stacks[0] ? stacks[0].key : null;
      var st = stacks.filter(function (s) { return s.key === stackKey; })[0];
      var gcov = all.filter(function (x) { return x.product === 'GCOV'; });
      var passes = TW.predictPasses(all), latency = TW.latencyHours(all);
      here.passes = passes; here.latencyH = latency;
      var revisit = '';
      if (st && st.items.length > 1) revisit = Math.round(TW.days(st.items[0].start, st.items[st.items.length - 1].start) / (st.items.length - 1)) + '-day average revisit';
      panel.innerHTML = staleBanner(r) + '<h2>' + esc(here.n) + '</h2><div class="small muted">' + TW.fmtLL(here.lat, here.lon) + ' · ' + all.length + ' NISAR granules' +
        (all.length ? ' · ' + TW.fmtShort(all[all.length - 1].start) + ' → ' + TW.fmtShort(all[0].start) : '') + '</div>' +
        '<div class="btn-row" style="margin:10px 0">' + (gcov.length >= 2 ? '<a class="btn btn-lime btn-sm" href="' + TW.buildHash('change', { lat: here.lat.toFixed(4), lon: here.lon.toFixed(4), name: here.n }) + '">◐ Measure change here</a>' : '<button class="btn btn-sm" disabled title="Needs at least two backscatter passes here">◐ Measure change (needs 2 passes)</button>') + '<button class="btn btn-sm" id="watchBtn">★ Watch</button><button class="btn btn-sm" id="shareBtn">⤴ Share</button></div>' +
        TW.nextPassesHtml(passes, latency) +
        (all.length ? '' : '<div class="empty">NISAR has not published data over this exact point yet. It maps nearly all land and ice every 12 days — try a nearby spot or a suggested place.</div>') +
        '<div class="chips" style="margin-bottom:8px">' + TW.PRODUCT_KEYS.map(function (k) { return '<button class="chip" data-prod="' + k + '" aria-pressed="' + (k === prod) + '"' + (counts[k] ? '' : ' disabled') + '><span class="sw" style="--c:' + TW.PRODUCTS[k].color + '"></span>' + k + ' <b>' + counts[k] + '</b></button>'; }).join('') + '</div>' +
        (stacks.length ? '<div class="small muted">' + esc(TW.PRODUCTS[prod].what) + '</div><div class="small" style="margin:8px 0 4px">Viewing geometry (track · direction · frame):</div><div class="stack-tabs">' + stacks.map(function (s) {
          return '<button class="chip" data-stack="' + esc(s.key) + '" aria-pressed="' + (s.key === stackKey) + '">T' + esc(s.track) + ' ' + esc(s.dir.slice(0, 4)) + '. F' + esc(s.frame) + ' <b>' + s.items.length + '</b></button>';
        }).join('') + '</div><div class="small faint">' + esc(revisit) + ' · <button class="btn btn-sm btn-ghost" data-script>⬇ Script: download all ' + st.items.length + ' in this geometry</button></div><div class="timeline" id="tl">' + st.items.slice().reverse().map(function (gr) {
          return '<button class="tl" data-g="' + esc(gr.id) + '">' + (gr.thumb ? '<img loading="lazy" crossorigin="anonymous" alt="" src="' + esc(gr.thumb) + '">' : '<div style="height:80px"></div>') + '<div class="ab">' + (gr.ref ? TW.fmtShort(gr.sec) : TW.fmtShort(gr.start)) + '</div>' + (gr.ref ? '<div>' + TW.days(gr.ref, gr.sec) + '-day pair</div>' : '') + '</button>';
        }).join('') + '</div><div id="detail"></div>' : '');
      $('#watchBtn', panel).addEventListener('click', function () { TW.watch.add(here); });
      $('#shareBtn', panel).addEventListener('click', function () { share(here.n, location.href); });
      if (st) pick(st.items[st.items.length - 1].id);
    }
    function pick(id) {
      sel = all.filter(function (x) { return x.id === id; })[0]; if (!sel) return;
      TW.$$('.tl', panel).forEach(function (x) { x.classList.toggle('b', x.getAttribute('data-g') === id); });
      var det = $('#detail', panel), gr = sel;
      det.innerHTML = '<div class="card tight" style="background:var(--bg2);margin-top:6px">' + prodTag(gr) + ' <b>' + granuleLine(gr) + '</b>' +
        '<div class="small muted" style="margin:4px 0">' + esc(gr.dir) + ' · track ' + esc(gr.track) + ' · frame ' + esc(gr.frame) + ' · cycle ' + esc(gr.cycle) + (gr.pol ? ' · pol ' + esc(gr.pol) : '') + (gr.size ? ' · ' + Math.round(gr.size) + ' MB' : '') + '</div>' +
        (gr.ref ? '<div class="small">Fringes: each full colour cycle ≈ ' + (TW.LAMBDA_CM / 2).toFixed(1) + ' cm of ground motion toward/away from the satellite.</div>' : '') +
        '<label class="field" style="margin-top:8px">Radar image opacity<input type="range" min="0" max="100" value="85" id="op"></label>' +
        '<div class="btn-row"><label class="chip"><input type="checkbox" id="opt"> Optical view that day (NASA MODIS)</label></div>' +
        '<div class="small faint" id="ovs" style="margin-top:6px"><span class="spinner"></span> Loading radar image…</div>' +
        '<div class="btn-row" style="margin-top:8px">' + (gr.h5 ? '<a class="btn btn-sm" data-h5 href="' + esc(gr.h5) + '" target="_blank" rel="noopener">⬇ HDF5 data</a>' : '') + (gr.qa ? '<a class="btn btn-sm" href="' + esc(gr.qa) + '" target="_blank" rel="noopener">QA report</a>' : '') + '<button class="btn btn-sm btn-ghost" type="button" data-edl>How to get full data?</button></div>' +
        '<div class="tiny faint mono" style="margin-top:6px">' + esc(gr.title) + '</div></div>';
      if (overlay) overlay.remove();
      if (optical) { map.removeLayer(optical); optical = null; }
      TW.showOverlay(map, gr, 0.85).then(function (h) { overlay = h; return h.ready; }).then(function (h) {
        var s = $('#ovs', panel); if (s) s.textContent = 'Radar image placed on the map (georeferenced from the NISAR footprint).';
        if (h.bounds && !map.getBounds().contains(L.latLng(here.lat, here.lon))) map.fitBounds(h.bounds);
      }).catch(function (err) { var s = $('#ovs', panel); if (s) s.textContent = err.message; });
      $('#op', panel).addEventListener('input', function (e) { if (overlay && overlay.layer) overlay.layer.setOpacity(e.target.value / 100); });
      $('#opt', panel).addEventListener('change', function (e) {
        if (optical) { map.removeLayer(optical); optical = null; }
        if (e.target.checked) {
          optical = TW.gibs('MODIS_Terra_CorrectedReflectance_TrueColor', (gr.sec || gr.start).slice(0, 10), 9, 'jpg').addTo(map);
          if (overlay && overlay.layer) overlay.layer.bringToFront();
          TW.toast('Optical imagery is often hidden by clouds or darkness — radar is not. Slide the opacity to compare.');
        }
      });
    }
    var ll0 = TW.validLL(params.lat, params.lon);
    if (ll0) setPoint(ll0.lat, ll0.lon, params.name);
    return function () { if (overlay) overlay.remove(); map.remove(); };
  } };

  /* Parse lat/lon from URL parameters; null unless both are valid coordinates. */
  TW.validLL = function (lat, lon) {
    lat = parseFloat(lat); lon = parseFloat(lon);
    return isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat: lat, lon: lon } : null;
  };
  function share(title, url) {
    if (navigator.share) navigator.share({ title: 'TerraWaltz — ' + title, url: url }).catch(function () { /* cancelled */ });
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { TW.toast('Link copied to clipboard'); });
    else TW.toast(url);
  }
  TW.share = share;

  /* Full-resolution data lives behind NASA Earthdata Login (NASA policy; the data server does not accept
     cross-site credentials, so no web app can fetch it for you). Make that one-time step painless. */
  TW.earthdataHelp = function (mode, url) {
    var m = TW.modal('<div class="update-badge">NASA Earthdata · free</div><h2>' + (mode === 'kit' ? 'Your script is downloading' : 'Full-resolution NISAR data') + '</h2>' +
      '<p class="small">NASA serves full NISAR HDF5 files to signed-in users. A free Earthdata account takes about a minute, and you only sign in once per browser.</p>' +
      '<ol class="small"><li><a href="https://urs.earthdata.nasa.gov/users/new" target="_blank" rel="noopener">Create a free Earthdata account</a> (skip if you have one).</li>' +
      (mode === 'kit'
        ? '<li>Install once: <span class="mono">pip install earthaccess h5py numpy pyproj matplotlib</span></li><li>Run the downloaded <span class="mono">.py</span> file. It asks for your login once and downloads the products. The calibrated kit also writes a γ⁰ dB change map (PNG + data). Works on any computer or in Google Colab.</li>'
        : '<li><a href="https://urs.earthdata.nasa.gov/" target="_blank" rel="noopener">Sign in once</a>. After that, every HDF5 button in TerraWaltz downloads directly.</li><li>For many files, use <b>⬇ Script</b>. It downloads a whole geometry with NASA\'s <span class="mono">earthaccess</span> tool.</li>') + '</ol>' +
      '<div class="btn-row">' + (url ? '<a class="btn btn-lime" href="' + esc(url) + '" target="_blank" rel="noopener" id="edlGo">Continue to download</a>' : '') + '<button class="btn" data-close>Close</button></div>');
    var go = $('#edlGo', m.el); if (go) go.addEventListener('click', function () { TW.pref.set('edlSeen', true); setTimeout(m.close, 300); });
  };
  /* Pass schedule → calendar file: the phone's own calendar alerts you even when the app is closed (works on iPhone too). */
  TW.calendarFor = function (places) {
    var ok = places.filter(function (p) { return p.passes && p.passes.length; });
    if (!ok.length) { TW.toast('No pass schedule yet — NISAR needs at least one past pass here.', 'err'); return; }
    TW.saveFile((ok.length === 1 ? 'nisar-passes-' + ok[0].name.replace(/[^a-z0-9]+/gi, '-').slice(0, 40) : 'nisar-passes-watchlist') + '.ics', TW.makeICS(ok), 'text/calendar');
    TW.toast('📅 Open the downloaded file to add NISAR passes to your calendar. Alerts come from your calendar, even with the app closed.', '', 7000);
  };
  TW.nextPassesHtml = function (passes, latencyH) {
    if (!passes.length) return '';
    return '<div class="card tight" style="background:var(--bg2);margin:8px 0"><b>🛰 Next NISAR passes</b> <span class="tiny faint">predicted from the 12-day repeat orbit</span>' +
      passes.slice(0, 4).map(function (p) {
        var d = (new Date(p.next) - Date.now()) / 864e5;
        return '<div class="small" style="margin-top:4px"><b>' + (d < 1 ? 'within 24 h' : 'in ' + Math.round(d) + ' days') + '</b> · ' + TW.fmtDT(p.next) + ' · T' + esc(p.track) + ' ' + esc(p.dir) + (p.confidence !== 'high' ? ' <span class="faint">(' + p.confidence + ' confidence)</span>' : '') + '</div>';
      }).join('') + '<div class="tiny faint" style="margin-top:4px">New data usually appears ≈' + Math.round(latencyH / 24 * 10) / 10 + ' days after a pass.</div>' +
      '<div class="btn-row" style="margin-top:6px"><button class="btn btn-sm btn-lime" data-cal>📅 Add to my calendar</button></div></div>';
  };
  TW.updateBadge = function (w) {
    var n = (w || []).reduce(function (a, p) { return a + (p.newCount || 0); }, 0);
    try { if (n && navigator.setAppBadge) navigator.setAppBadge(n); else if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) { /* unsupported */ }
  };

  /* ================= CHANGE LAB ================= */
  TW.views.change = { title: 'Change Lab', render: function (page, params) {
    var KMS = [6, 12, 24, 48, 96], MODES = ['swipe', 'side', 'flicker', 'change'], ll = TW.validLL(params.lat, params.lon);
    var state = { lat: ll ? ll.lat : null, lon: ll ? ll.lon : null, name: params.name || '', km: KMS.indexOf(+params.km) >= 0 ? +params.km : 24, stack: params.stack || null, a: params.a || null, b: params.b || null,
      thr: 18, rad: 2, mode: MODES.indexOf(params.mode) >= 0 ? params.mode : 'swipe', auto: true, far: '99', norm: true, base: params.base === 'median' ? 'median' : 'single' };
    var N = 288, list = [], stacks = [], defo = [], SA = null, SB = null, res = null, baseInfo = null, flick = null, anim = null, alive = true;
    page.innerHTML = '<div class="page-head"><div><div class="kicker">Change Lab</div><h1>Measure surface change between two NISAR passes</h1><p>Pick two dates from the same orbit geometry. TerraWaltz downloads both radar images from NASA, aligns them on a common grid in your browser, filters speckle and maps where the ground got brighter or darker to radar.</p></div></div><div id="lab"></div>';
    var lab = $('#lab', page), lastR = null;
    TW.on(lab, 'click', '[data-stack]', function (e, t) { state.stack = t.getAttribute('data-stack'); state.a = state.b = null; build(lastR); });
    TW.on(lab, 'click', '[data-g]', function (e, t) {
      var id = t.getAttribute('data-g');
      if (lab._next === 'b') { if (id === state.a) return; state.b = id; lab._next = 'a'; } else { if (id === state.b) return; state.a = id; lab._next = 'b'; }
      orderAB(); markTL(); setURL(); compute();
    });
    TW.on(lab, 'click', '[data-q]', function (e, t) {
      var its = stack().items, q = t.getAttribute('data-q'), ids = its.map(function (x) { return x.id; }), bi = ids.indexOf(state.b);
      if (q === 'prev') state.a = ids[Math.max(0, bi - 1)];
      if (q === 'first') state.a = ids[0];
      if (q === 'month') { var tb = new Date(its[bi].start).getTime(), best = 0, bd = 1e15; its.forEach(function (x, i) { var d = Math.abs(tb - new Date(x.start).getTime() - 30 * 864e5); if (i < bi && d < bd) { bd = d; best = i; } }); state.a = ids[best]; }
      if (state.a === state.b) state.a = ids[Math.max(0, bi - 1)];
      markTL(); setURL(); compute();
    });
    TW.on(lab, 'click', '[data-mode]', function (e, t) { state.mode = t.getAttribute('data-mode'); TW.$$('[data-mode]', lab).forEach(function (b) { b.setAttribute('aria-pressed', b === t); }); setURL(); paint(); });
    function pickPlace() {
      lab.innerHTML = '';
      var c = TW.el('div', 'grid g2'); lab.appendChild(c);
      c.appendChild(placePicker(function (p) { state.lat = p.lat; state.lon = p.lon; state.name = p.n; state.stack = state.a = state.b = null; start(); }, { n: 18 }));
      var info = TW.el('div', 'card'); info.innerHTML = '<h2>How it works</h2><ol class="small"><li><b>Same geometry:</b> only images from the same track, direction and frame are compared, so differences come from the ground, not the viewing angle.</li><li><b>Align:</b> each NISAR browse image is georeferenced from its footprint and resampled onto a common grid around your point.</li><li><b>De-speckle:</b> a moving-window average suppresses radar speckle.</li><li><b>Compare:</b> browse brightness is log-scaled backscatter, so a difference is a log-ratio — <span style="color:var(--up)">orange = brighter</span>, <span style="color:var(--down)">blue = darker</span>.</li><li><b>Interpret:</b> guidance explains what brightening or darkening usually means.</li></ol>';
      c.appendChild(info);
    }
    function setURL() { TW.setParams({ lat: state.lat.toFixed(4), lon: state.lon.toFixed(4), name: state.name, km: state.km, stack: state.stack, a: state.a, b: state.b, mode: state.mode !== 'swipe' ? state.mode : null, base: state.base === 'median' ? 'median' : null }); }
    function start() {
      lab.innerHTML = '<div class="card"><span class="spinner"></span> Finding NISAR backscatter (GCOV) passes over ' + esc(state.name || TW.fmtLL(state.lat, state.lon)) + '…</div>';
      Promise.all([
        TW.search({ products: ['GCOV', 'UR'], point: [state.lat, state.lon], limit: 500, key: 'chg:' + state.lat.toFixed(3) + ',' + state.lon.toFixed(3) }),
        TW.search({ products: ['GUNW', 'GOFF'], point: [state.lat, state.lon], limit: 300, key: 'def:' + state.lat.toFixed(3) + ',' + state.lon.toFixed(3) }).catch(function () { return { granules: [] }; })
      ]).then(function (rs) {
        if (!alive) return;
        list = rs[0].granules.filter(function (x) { return x.product === 'GCOV' && x.browse; });
        defo = rs[1].granules.concat(rs[0].granules.filter(function (x) { return x.product === 'GUNW' || x.product === 'GOFF'; })).filter(function (x) { return x.browse; });
        stacks = TW.groupStacks(list).filter(function (s) { return s.items.length >= 2; });
        if (!stacks.length) {
          lab.innerHTML = staleBanner(rs[0]) + '<div class="empty">Fewer than two NISAR backscatter passes from the same geometry cover this point yet. <br><br><button class="btn" id="again">Choose another place</button></div>';
          $('#again', lab).addEventListener('click', pickPlace); return;
        }
        if (state.a) { var ga = list.filter(function (x) { return x.id === state.a; })[0]; if (ga) state.stack = ga.stack; }
        if (!state.stack || !stacks.some(function (s) { return s.key === state.stack; })) state.stack = stacks[0].key;
        build(rs[0]);
      }).catch(function () { lab.innerHTML = '<div class="empty">Could not reach NASA and nothing is saved for this place yet.</div>'; });
    }
    function stack() { return stacks.filter(function (s) { return s.key === state.stack; })[0]; }
    function build(r) {
      lastR = r;
      var st = stack(), its = st.items;
      if (!its.some(function (x) { return x.id === state.b; })) state.b = its[its.length - 1].id;
      if (!its.some(function (x) { return x.id === state.a; }) || state.a === state.b) {
        var bi = its.map(function (x) { return x.id; }).indexOf(state.b); state.a = its[Math.max(0, bi - 1)].id;
      }
      setURL();
      lab.innerHTML = staleBanner(r) +
        '<div class="card tight"><div class="page-head" style="margin:0 0 8px"><div><h2 style="margin:0">' + esc(state.name || 'Selected point') + '</h2><div class="small muted">' + TW.fmtLL(state.lat, state.lon) + ' · ' + list.length + ' backscatter passes · ' + stacks.length + ' geometries</div></div>' +
        '<div class="btn-row"><button class="btn btn-sm" id="chgPlace">⌖ Change place</button><button class="btn btn-sm" id="chgWatch">★ Watch</button><button class="btn btn-sm" id="chgShare">⤴ Share</button></div></div>' +
        '<div class="stack-tabs">' + stacks.map(function (s) { return '<button class="chip" data-stack="' + esc(s.key) + '" aria-pressed="' + (s.key === state.stack) + '">T' + esc(s.track) + ' ' + esc(s.dir) + ' F' + esc(s.frame) + ' <b>' + s.items.length + '</b></button>'; }).join('') + '</div>' +
        '<div class="small muted">Tap a date to set <b style="color:var(--down)">Before (A)</b>, tap again on another to set <b style="color:var(--up)">After (B)</b>. Quick picks: <button class="chip" data-q="prev">previous pass</button> <button class="chip" data-q="month">~1 month</button> <button class="chip" data-q="first">earliest</button></div>' +
        '<div class="timeline" id="tlc">' + its.map(function (gr) { return '<button class="tl" data-g="' + esc(gr.id) + '">' + (gr.thumb ? '<img loading="lazy" crossorigin="anonymous" alt="" src="' + esc(gr.thumb) + '">' : '') + '<div class="ab">' + TW.fmtShort(gr.start) + '</div><div class="lab"></div></button>'; }).join('') + '</div>' +
        '<div class="btn-row"><label class="field" style="flex-direction:row;align-items:center;gap:8px">Area <select class="input" id="km" style="width:auto">' + KMS.map(function (k) { return '<option value="' + k + '"' + (k === state.km ? ' selected' : '') + '>' + k + ' × ' + k + ' km</option>'; }).join('') + '</select></label>' +
        '<div class="seg" role="group" aria-label="View mode">' + [['swipe', 'Swipe'], ['side', 'Side by side'], ['flicker', 'Flicker'], ['change', 'Change map']].map(function (m) { return '<button data-mode="' + m[0] + '" aria-pressed="' + (state.mode === m[0]) + '">' + m[1] + '</button>'; }).join('') + '</div></div></div>' +
        '<div class="split" style="margin-top:14px"><div class="card tight"><div class="progress" id="prog"><i></i></div><div id="viewers" class="cmp-wrap" style="margin-top:8px"></div><div id="vnote" class="small muted" style="margin-top:8px"></div></div>' +
        '<div class="grid"><div class="card" id="statsCard"><h2>Change summary</h2><div class="small muted">Loading images…</div></div></div></div>' +
        '<div class="grid g2" style="margin-top:14px"><div class="card" id="dance"><h2>💃 The Dance — time-lapse</h2><p class="small muted">Animate every pass in this geometry and chart how the radar brightness of the area evolves.</p><button class="btn btn-primary" id="playTL">▶ Build time-lapse</button><div id="tlOut"></div></div>' +
        '<div class="card" id="defoCard"><h2>〰 Ground motion (interferograms &amp; offsets)</h2><div id="defoOut"></div></div></div>';
      $('#km', lab).addEventListener('change', function (e) { state.km = +e.target.value; setURL(); compute(); });
      $('#chgPlace', lab).addEventListener('click', pickPlace);
      $('#chgWatch', lab).addEventListener('click', function () { TW.watch.add({ n: state.name, lat: state.lat, lon: state.lon }); });
      $('#chgShare', lab).addEventListener('click', function () { share('Change at ' + (state.name || TW.fmtLL(state.lat, state.lon)), location.href); });
      $('#playTL', lab).addEventListener('click', timelapse);
      markTL(); compute(); deformation();
    }
    function orderAB() {
      var its = stack().items, ids = its.map(function (x) { return x.id; });
      if (ids.indexOf(state.a) > ids.indexOf(state.b)) { var t = state.a; state.a = state.b; state.b = t; }
    }
    function markTL() {
      TW.$$('#tlc .tl', lab).forEach(function (x) {
        var id = x.getAttribute('data-g'), l = x.querySelector('.lab');
        x.classList.toggle('a', id === state.a); x.classList.toggle('b', id === state.b);
        l.textContent = id === state.a ? 'A · before' : id === state.b ? 'B · after' : '';
      });
      var el = $('#tlc .tl.b', lab); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    function byId(id) { return list.filter(function (x) { return x.id === id; })[0]; }
    function prog(p) { var i = $('#prog i', lab); if (i) i.style.width = Math.round(p * 100) + '%'; }
    function sampleGr(gr, box) {
      return TW.loadImage(gr.browse).then(function (img) { var geo = TW.georef(img, gr); if (!geo) throw new Error('No valid pixels'); return TW.sample(img, geo, box, N); });
    }
    function detect() { return TW.changeDetect(SA, SB, N, { thr: state.thr, rad: state.rad, auto: state.auto, far: state.far, normalize: state.norm }); }
    function compute() {
      var A = byId(state.a), B = byId(state.b), box = TW.aoi(state.lat, state.lon, state.km), token = {};
      compute.tok = token; SA = SB = res = null; baseInfo = null;
      $('#statsCard', lab).innerHTML = '<h2>Change summary</h2><div class="small muted"><span class="spinner"></span> Downloading radar images from NASA and aligning them…</div>';
      prog(0.1);
      /* "before" is either one date or the per-pixel median of up to 4 passes ending at A (temporal baseline) */
      var its = stack().items, iA = its.indexOf(A), befores = state.base === 'median' ? its.slice(Math.max(0, iA - 3), iA + 1) : [A];
      var total = befores.length + 1, done = 0;
      function step(s) { done++; prog(0.1 + done / total * 0.85); return s; }
      Promise.all(befores.map(function (g2) { return sampleGr(g2, box).then(step).catch(function () { step(); return null; }); }).concat([sampleGr(B, box).then(step)])).then(function (s) {
        if (compute.tok !== token || !alive) return;
        SB = s.pop();
        var ok = s.filter(function (x) { return x && x.valid > 0.05; });
        if (!ok.length || SB.valid < 0.05) {
          $('#statsCard', lab).innerHTML = '<h2>Change summary</h2><div class="banner">One of these passes barely covers the selected area (partial frame). Pick other dates or a larger area.</div>';
          prog(1); paint(); return;
        }
        SA = ok.length > 1 ? TW.medianSample(ok) : ok[0];
        baseInfo = ok.length > 1 ? 'median of ' + ok.length + ' passes (' + TW.fmtShort(befores[0].start) + ' – ' + TW.fmtShort(A.start) + ')' : null;
        res = detect();
        prog(1); paint(); stats();
      }).catch(function (err) {
        if (compute.tok !== token) return;
        prog(0);
        $('#statsCard', lab).innerHTML = '<h2>Change summary</h2><div class="banner">' + esc(err.message || 'Could not load radar images') + (TW.online() ? '' : ' — you are offline and these images were not saved yet.') + '</div>';
      });
    }
    function canvasFor(s) { var c = document.createElement('canvas'); if (s) TW.paintRGBA(c, s); return c; }
    function paint() {
      var v = $('#viewers', lab); if (!v) return;
      if (flick) { clearInterval(flick); flick = null; }
      var A = byId(state.a), B = byId(state.b);
      var la = baseInfo ? 'A · median baseline' : 'A · ' + TW.fmtShort(A.start), lb = 'B · ' + TW.fmtShort(B.start);
      v.innerHTML = '';
      if (!SA || !SB) { v.innerHTML = '<div class="viewer skel"></div>'; return; }
      var note = $('#vnote', lab);
      if (state.mode === 'side') {
        [[SA, la], [SB, lb]].forEach(function (p) { var w = TW.el('div', 'viewer'); w.appendChild(canvasFor(p[0])); w.insertAdjacentHTML('beforeend', '<span class="lbl l">' + esc(p[1]) + '</span><span class="xhair"></span>'); v.appendChild(w); });
        note.textContent = 'Same area, same geometry, ' + TW.days(A.start, B.start) + ' days apart. The ring marks your point.';
      } else if (state.mode === 'swipe') {
        var w = TW.el('div', 'viewer'), ca = canvasFor(SA), cb = canvasFor(SB), hd = TW.el('div', 'swipe-handle');
        w.appendChild(ca); w.appendChild(cb); w.appendChild(hd);
        w.insertAdjacentHTML('beforeend', '<span class="lbl l">' + esc(la) + '</span><span class="lbl r">' + esc(lb) + '</span><span class="xhair"></span>');
        w.setAttribute('aria-label', 'Swipe between before and after'); w.tabIndex = 0;
        var pos = 50;
        var setPos = function (p) { pos = Math.max(0, Math.min(100, p)); cb.style.clipPath = 'inset(0 0 0 ' + pos + '%)'; cb.style.webkitClipPath = 'inset(0 0 0 ' + pos + '%)'; hd.style.left = pos + '%'; };
        var drag = false, mv = function (e) { if (!drag) return; var r = w.getBoundingClientRect(); setPos((e.clientX - r.left) / r.width * 100); };
        w.addEventListener('pointerdown', function (e) { drag = true; if (w.setPointerCapture) w.setPointerCapture(e.pointerId); mv(e); });
        w.addEventListener('pointermove', mv);
        w.addEventListener('pointerup', function () { drag = false; });
        w.addEventListener('pointercancel', function () { drag = false; });
        w.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') setPos(pos - 5); if (e.key === 'ArrowRight') setPos(pos + 5); });
        setPos(50); v.appendChild(w);
        note.textContent = 'Drag the handle (or use ← →) to wipe between before (left) and after (right).';
      } else if (state.mode === 'flicker') {
        var w2 = TW.el('div', 'viewer'), c1 = canvasFor(SA), c2 = canvasFor(SB), lbl = TW.el('span', 'lbl l');
        w2.appendChild(c1); w2.appendChild(c2); w2.appendChild(lbl); w2.insertAdjacentHTML('beforeend', '<span class="xhair"></span>');
        var on = false; var tick = function () { on = !on; c2.style.visibility = on ? 'visible' : 'hidden'; lbl.textContent = on ? lb : la; };
        tick(); flick = setInterval(tick, 750); v.appendChild(w2);
        note.textContent = 'Blinking between the two dates — your eye picks out anything that moves or changes.';
      } else {
        var w3 = TW.el('div', 'viewer'), cc = document.createElement('canvas');
        if (res) TW.paintChange(cc, res, N, res.thr, SB.rgba);
        w3.appendChild(cc); w3.insertAdjacentHTML('beforeend', '<span class="lbl l">Change A → B</span><span class="xhair"></span>');
        v.appendChild(w3);
        note.innerHTML = '<div class="legend-bar" style="margin:4px 0"></div><div class="small" style="display:flex;justify-content:space-between"><span style="color:var(--down)">◀ darker to radar</span><span>no change</span><span style="color:var(--up)">brighter ▶</span></div>';
      }
    }
    function stats() {
      var c = $('#statsCard', lab); if (!res) return;
      var A = byId(state.a), B = byId(state.b), up = res.up * 100, dn = res.down * 100, mx = Math.max.apply(null, res.hist.concat([1]));
      var dom = up > dn * 1.5 && up > 2 ? 'up' : dn > up * 1.5 && dn > 2 ? 'down' : (up + dn > 4 ? 'mixed' : 'stable');
      var verdict = { up: 'Mostly <b style="color:var(--up)">brightening</b>', down: 'Mostly <b style="color:var(--down)">darkening</b>', mixed: '<b>Mixed</b> brightening and darkening', stable: '<b>Little significant change</b> — the surface is stable to radar' }[dom];
      var expect = state.auto ? (100 - +state.far).toFixed(state.far === '99.9' ? 1 : 0) : null;
      var hb = Math.round(res.thr / res.bw);
      c.innerHTML = '<h2>Change summary</h2><div class="small muted">' + (baseInfo ? 'Baseline: ' + esc(baseInfo) : TW.fmtDate(A.start)) + ' → ' + TW.fmtDate(B.start) + ' · ' + TW.days(A.start, B.start) + ' days · ' + state.km + ' km box</div>' +
        '<p style="margin-top:8px">' + verdict + '.' + (state.auto ? ' <span class="small muted">Only changes beyond ' + state.far + '% statistical confidence are counted.</span>' : '') + '</p>' +
        '<div class="grid g3" style="grid-template-columns:repeat(3,1fr)"><div class="stat" style="--c:var(--up)"><div class="v">' + up.toFixed(1) + '%</div><div class="l">brighter</div></div><div class="stat" style="--c:var(--down)"><div class="v">' + dn.toFixed(1) + '%</div><div class="l">darker</div></div><div class="stat"><div class="v">' + (res.mean >= 0 ? '+' : '') + res.mean.toFixed(1) + '</div><div class="l">mean Δ (DN)</div></div></div>' +
        (expect ? '<p class="tiny faint" style="margin:6px 0 0">With no real change, ≈' + expect + '% of pixels would cross the threshold by chance — values well above that are real change.</p>' : '') +
        '<div class="field" style="margin-top:10px">Threshold<div class="seg" role="group"><button data-th="auto" aria-pressed="' + state.auto + '">Auto · statistical</button><button data-th="manual" aria-pressed="' + !state.auto + '">Manual</button></div></div>' +
        (state.auto ? '<label class="field">Confidence <select class="input" id="far">' + ['90', '95', '99', '99.9'].map(function (f) { return '<option value="' + f + '"' + (f === state.far ? ' selected' : '') + '>' + f + '%</option>'; }).join('') + '</select></label>'
          : '<label class="field">Sensitivity threshold: <b>' + state.thr + '</b> (browse DN)<input type="range" id="thr" min="3" max="60" value="' + state.thr + '"></label>') +
        '<label class="field">Speckle smoothing: <b>' + (state.rad * 2 + 1) + '×' + (state.rad * 2 + 1) + '</b><input type="range" id="rad" min="0" max="5" value="' + state.rad + '"></label>' +
        '<div class="field">Before image<div class="seg" role="group"><button data-base="single" aria-pressed="' + (state.base !== 'median') + '">Single date (A)</button><button data-base="median" aria-pressed="' + (state.base === 'median') + '">Median of 4 passes</button></div></div>' +
        '<label class="chip" style="margin-top:8px"><input type="checkbox" id="norm"' + (state.norm ? ' checked' : '') + '> Radiometric normalisation</label>' +
        '<div class="small faint" style="margin-top:6px">Noise σ ≈ ' + res.sigma.toFixed(1) + ' DN · threshold ' + res.thr.toFixed(1) + ' DN' + (state.auto ? ' (' + res.z + 'σ)' : '') + (state.norm ? ' · gain ' + res.gain.toFixed(2) + ', offset ' + res.off.toFixed(1) + ' fitted on ' + Math.round(res.inv * 100) + '% stable pixels' : '') + '</div>' +
        '<div class="small muted" style="margin-top:6px">Distribution of change (darker ◀ ▶ brighter)</div><div class="bars" style="height:60px">' + res.hist.map(function (h, i) { return '<div style="height:' + Math.max(1, h / mx * 100) + '%;background:' + (i < 20 - hb ? 'var(--down)' : i > 20 + hb ? 'var(--up)' : 'var(--faint)') + '"></div>'; }).join('') + '</div>' +
        '<div class="btn-row" style="margin-top:10px"><button class="btn btn-sm btn-lime" id="dl">⬇ Download PNG</button><button class="btn btn-sm btn-primary" id="kit">🧪 Calibrated dB kit</button><a class="btn btn-sm" href="' + TW.buildHash('explore', { lat: state.lat.toFixed(4), lon: state.lon.toFixed(4), name: state.name }) + '">View on map</a></div>' +
        '<h3 style="margin-top:14px">What could this mean?</h3><div class="interp">' +
        '<div style="' + (dom === 'down' ? 'border-color:var(--down)' : '') + '"><b style="color:var(--down)">Darker to radar</b>Open water / flooding (calm water reflects the beam away) · forest clearing or burn scar · drying soil · wet snow · harvested fields</div>' +
        '<div style="' + (dom === 'up' ? 'border-color:var(--up)' : '') + '"><b style="color:var(--up)">Brighter to radar</b>New buildings or structures (double-bounce) · flooded forest (water + trunks) · growing crops · wetter soil · landslide debris, rougher surfaces</div></div>' +
        '<p class="tiny faint" style="margin-top:8px">Fast in-browser analysis of NISAR browse imagery: normalised between dates and thresholded statistically. For calibrated γ⁰ in decibels at full resolution, use the 🧪 Calibrated dB kit.</p>';
      var redo = function () { res = detect(); paint(); stats(); };
      TW.$$('[data-th]', c).forEach(function (b) { b.addEventListener('click', function () { state.auto = b.getAttribute('data-th') === 'auto'; if (!state.auto) state.thr = Math.round(res.thr); redo(); }); });
      TW.$$('[data-base]', c).forEach(function (b) { b.addEventListener('click', function () { var v = b.getAttribute('data-base'); if (v !== state.base) { state.base = v; setURL(); compute(); } }); });
      if ($('#far', c)) $('#far', c).addEventListener('change', function (e) { state.far = e.target.value; redo(); });
      if ($('#thr', c)) $('#thr', c).addEventListener('input', TW.debounce(function (e) { state.thr = +e.target.value; redo(); }, 120));
      $('#rad', c).addEventListener('input', TW.debounce(function (e) { state.rad = +e.target.value; redo(); }, 120));
      $('#norm', c).addEventListener('change', function (e) { state.norm = e.target.checked; redo(); });
      $('#dl', c).addEventListener('click', function () { download(A, B); });
      $('#kit', c).addEventListener('click', function () { calibratedKit(A, B); });
    }
    function calibratedKit(A, B) {
      if (!A.h5 || !B.h5) { TW.toast('Full-resolution links are missing for one of these passes.', 'err'); return; }
      var file = 'terrawaltz_change_' + A.start.slice(0, 10) + '_' + B.start.slice(0, 10) + '.py';
      TW.saveFile(file, TW.makeCalibratedKit({ a: A.h5, b: B.h5, lat: state.lat, lon: state.lon, km: state.km, name: state.name || TW.fmtLL(state.lat, state.lon), file: file }), 'text/x-python');
      TW.earthdataHelp('kit');
    }
    function download(A, B) {
      var pad = 16, top = 46, W = N * 3 + pad * 4, H = N + top + 40, c = document.createElement('canvas'); c.width = W; c.height = H;
      var x = c.getContext('2d'); x.fillStyle = '#0d0a22'; x.fillRect(0, 0, W, H);
      var cc = document.createElement('canvas'); TW.paintChange(cc, res, N, res.thr, SB.rgba);
      [canvasFor(SA), canvasFor(SB), cc].forEach(function (cv, i) { x.drawImage(cv, pad + i * (N + pad), top); });
      x.fillStyle = '#ecebff'; x.font = 'bold 16px system-ui, sans-serif';
      var title = 'TerraWaltz · NISAR change at ' + (state.name || TW.fmtLL(state.lat, state.lon));
      x.fillText(title.length > 90 ? title.slice(0, 89) + '…' : title, pad, 26);
      x.font = '13px system-ui, sans-serif';
      [baseInfo ? 'A: ' + baseInfo : 'A ' + TW.fmtDate(A.start), 'B ' + TW.fmtDate(B.start), 'Change: orange brighter / blue darker'].forEach(function (t, i) { x.fillText(t, pad + i * (N + pad), top + N + 22); });
      c.toBlob(function (b) { var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'terrawaltz-change-' + A.start.slice(0, 10) + '_' + B.start.slice(0, 10) + '.png'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); });
    }
    function timelapse() {
      var out = $('#tlOut', lab), its = stack().items.slice(-14), box = TW.aoi(state.lat, state.lon, state.km), frames = [], i = 0;
      if (anim) { clearInterval(anim); anim = null; }
      out.innerHTML = '<div class="progress" style="margin:10px 0"><i></i></div><div class="small muted" id="tlMsg">Loading 0 / ' + its.length + ' passes…</div>';
      var bar = $('i', out);
      (function next() {
        if (!alive) return;
        if (i >= its.length) return show();
        var gr = its[i++];
        sampleGr(gr, box).then(function (s) { if (s.valid > 0.05) frames.push({ gr: gr, s: s, m: TW.meanLum(s) }); }).catch(function () { /* skip missing */ }).then(function () {
          bar.style.width = Math.round(i / its.length * 100) + '%'; var m = $('#tlMsg', out); if (m) m.textContent = 'Loading ' + i + ' / ' + its.length + ' passes…'; next();
        });
      })();
      function show() {
        if (frames.length < 2) { out.innerHTML = '<div class="empty small">Not enough passes cover this box for a time-lapse.</div>'; return; }
        out.innerHTML = '<div class="viewer" style="max-width:420px;margin:10px auto 6px"><canvas id="tlc2"></canvas><span class="lbl l" id="tlDate"></span><span class="xhair"></span></div>' +
          '<div class="btn-row"><button class="btn btn-sm" id="tlPlay">⏸ Pause</button><input type="range" id="tlPos" min="0" max="' + (frames.length - 1) + '" value="0" style="flex:1" aria-label="Frame"><label class="small muted">speed <input type="range" id="tlSp" min="1" max="8" value="3" style="width:90px"></label></div>' +
          '<div class="small muted" style="margin-top:8px">Mean radar brightness of the box over time</div><div class="chart" id="tlChart"></div>';
        var cv = $('#tlc2', out), k = 0, playing = true, sp = 3;
        function drawF(n) { k = n; TW.paintRGBA(cv, frames[k].s); $('#tlDate', out).textContent = TW.fmtDate(frames[k].gr.start) + ' (' + (k + 1) + '/' + frames.length + ')'; $('#tlPos', out).value = k; chart(k); }
        function loop() { if (anim) clearInterval(anim); anim = setInterval(function () { if (playing) drawF((k + 1) % frames.length); }, 1400 / sp); }
        $('#tlPlay', out).addEventListener('click', function (e) { playing = !playing; e.target.textContent = playing ? '⏸ Pause' : '▶ Play'; });
        $('#tlPos', out).addEventListener('input', function (e) { playing = false; $('#tlPlay', out).textContent = '▶ Play'; drawF(+e.target.value); });
        $('#tlSp', out).addEventListener('input', function (e) { sp = +e.target.value; loop(); });
        function chart(cur) {
          var W = 520, H = 150, p = 30, ms = frames.map(function (f) { return f.m; }), lo = Math.min.apply(null, ms) - 3, hi = Math.max.apply(null, ms) + 3;
          var t0 = new Date(frames[0].gr.start).getTime(), t1 = new Date(frames[frames.length - 1].gr.start).getTime() || t0 + 1;
          var X = function (f) { return p + (new Date(f.gr.start).getTime() - t0) / Math.max(1, t1 - t0) * (W - p * 2); }, Y = function (v) { return H - p + 10 - (v - lo) / (hi - lo) * (H - p - 10); };
          var path = frames.map(function (f, i2) { return (i2 ? 'L' : 'M') + X(f).toFixed(1) + ' ' + Y(f.m).toFixed(1); }).join(' ');
          $('#tlChart', out).innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Brightness over time"><line x1="' + p + '" x2="' + (W - p) + '" y1="' + (H - p + 10) + '" y2="' + (H - p + 10) + '" stroke="currentColor" opacity=".2"/>' +
            '<path d="' + path + '" fill="none" stroke="#b5e853" stroke-width="2.5" stroke-linejoin="round"/>' +
            frames.map(function (f, i2) { return '<circle cx="' + X(f).toFixed(1) + '" cy="' + Y(f.m).toFixed(1) + '" r="' + (i2 === cur ? 6 : 3.5) + '" fill="' + (i2 === cur ? '#ff9f43' : '#7b5cff') + '"><title>' + TW.fmtDate(f.gr.start) + ': ' + f.m.toFixed(1) + '</title></circle>'; }).join('') +
            '<text x="' + p + '" y="' + (H - 4) + '" fill="currentColor" font-size="11" opacity=".7">' + TW.fmtShort(frames[0].gr.start) + '</text><text x="' + (W - p) + '" y="' + (H - 4) + '" text-anchor="end" fill="currentColor" font-size="11" opacity=".7">' + TW.fmtShort(frames[frames.length - 1].gr.start) + '</text></svg>';
        }
        drawF(0); loop();
      }
    }
    function deformation() {
      var out = $('#defoOut', lab);
      if (!defo.length) { out.innerHTML = '<p class="small muted">No interferograms (GUNW) or offset maps (GOFF) published over this point yet. They appear as NISAR builds repeat pairs.</p>'; return; }
      defo.sort(function (a, b) { return (b.sec || b.start) < (a.sec || a.start) ? -1 : 1; });
      out.innerHTML = '<p class="small muted">Interferogram colours cycle once per ≈' + (TW.LAMBDA_CM / 2).toFixed(1) + ' cm of motion along the radar line of sight. Tight, concentric fringes = strong localized deformation (quake, volcano, subsidence bowl). Offsets show large motion such as glaciers.</p>' +
        '<div class="list" style="max-height:260px">' + defo.slice(0, 40).map(function (gr) { return '<button class="item" data-d="' + esc(gr.id) + '"><div class="th">' + thumbHtml(gr) + '</div><div class="meta"><div class="t">' + prodTag(gr) + ' ' + esc(granuleLine(gr)) + '</div><div class="d">T' + esc(gr.track) + ' ' + esc(gr.dir) + ' F' + esc(gr.frame) + '</div></div></button>'; }).join('') + '</div><div id="defoView"></div>';
      TW.on(out, 'click', '[data-d]', function (e, t) {
        var gr = defo.filter(function (x) { return x.id === t.getAttribute('data-d'); })[0], v = $('#defoView', out);
        TW.$$('[data-d]', out).forEach(function (x) { x.classList.toggle('sel', x === t); });
        v.innerHTML = '<div class="small muted" style="margin-top:8px"><span class="spinner"></span> Loading…</div>';
        sampleGr(gr, TW.aoi(state.lat, state.lon, Math.max(state.km, 48))).then(function (s) {
          v.innerHTML = '<div class="viewer" style="max-width:360px;margin:10px auto"><canvas></canvas><span class="lbl l">' + esc(gr.product) + ' ' + esc(granuleLine(gr)) + '</span><span class="xhair"></span></div>';
          TW.paintRGBA($('canvas', v), s);
        }).catch(function (err) { v.innerHTML = '<div class="banner">' + esc(err.message) + '</div>'; });
      });
    }
    if (state.lat != null && state.lon != null) start(); else pickPlace();
    return function () { alive = false; if (flick) clearInterval(flick); if (anim) clearInterval(anim); };
  } };

  /* ================= EVENTS ================= */
  TW.views.events = { title: 'Events', render: function (page) {
    var map, events = [], cat = 'all', layer = L.layerGroup(), alive = true, cov = {};
    page.innerHTML = '<div class="page-head"><div><div class="kicker">Event Radar</div><h1>Disasters &amp; hazards — did NISAR see them?</h1><p>Live natural events from NASA EONET and strong earthquakes from USGS, each cross-checked against NISAR passes before and after the event. Open any match in the Change Lab to see what changed.</p></div></div>' +
      '<div id="evBanner"></div><div class="chips" id="cats" style="margin-bottom:12px"></div><div class="split"><div id="evMap" class="map tall"></div><div class="card tight"><div class="list" id="evList" style="max-height:calc(100vh - 260px)"><div class="skel" style="height:64px"></div><div class="skel" style="height:64px"></div></div></div></div><div id="evDetail" style="margin-top:14px"></div>';
    map = TW.makeMap($('#evMap', page)); layer.addTo(map);
    function catsUI() {
      var c = {}; events.forEach(function (e) { c[e.cat] = (c[e.cat] || 0) + 1; });
      $('#cats', page).innerHTML = '<button class="chip" data-c="all" aria-pressed="' + (cat === 'all') + '">All <b>' + events.length + '</b></button>' + Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).map(function (k) {
        return '<button class="chip" data-c="' + esc(k) + '" aria-pressed="' + (cat === k) + '">' + (TW.EVENT_ICONS[k] || '•') + ' ' + esc(k) + ' <b>' + c[k] + '</b></button>';
      }).join('');
    }
    function shown() { return events.filter(function (e) { return cat === 'all' || e.cat === cat; }); }
    var selId = null;
    function badge(id) {
      var c = cov[id];
      return c ? '<span class="badge' + (c.after ? ' hot' : '') + '">NISAR: ' + c.before + ' before / ' + c.after + ' after</span>' : '';
    }
    /* Coverage results arrive one by one: patch the row's badge instead of rebuilding the list,
       so scroll position and the current selection survive. */
    function updateBadge(id) {
      TW.$$('#evList [data-e]', page).forEach(function (row) {
        if (row.getAttribute('data-e') !== id) return;
        var b = row.querySelector('.cov'); if (b) b.innerHTML = badge(id) ? ' · ' + badge(id) : '';
      });
    }
    function draw() {
      layer.clearLayers();
      var s = shown();
      s.forEach(function (e) {
        var m = L.marker([e.lat, e.lon], { icon: L.divIcon({ className: '', html: '<div style="font-size:20px;filter:drop-shadow(0 1px 3px #000)">' + (TW.EVENT_ICONS[e.cat] || '•') + '</div>', iconSize: [24, 24], iconAnchor: [12, 12] }), title: e.title });
        m.on('click', function () { detail(e); }); layer.addLayer(m);
      });
      $('#evList', page).innerHTML = s.length ? s.map(function (e) {
        var c = cov[e.id];
        return '<button class="item' + (e.id === selId ? ' sel' : '') + '" data-e="' + esc(e.id) + '"><div class="ev-cat">' + (TW.EVENT_ICONS[e.cat] || '•') + '</div><div class="meta"><div class="t">' + esc(e.title) + '</div><div class="d">' + esc(e.src) + ' · ' + TW.fmtDate(e.date) + '<span class="cov">' + (c ? ' · ' + badge(e.id) : '') + '</span></div></div></button>';
      }).join('') : '<div class="empty">No events in this category.</div>';
    }
    TW.on($('#cats', page), 'click', '[data-c]', function (e, t) { cat = t.getAttribute('data-c'); catsUI(); draw(); });
    TW.on($('#evList', page), 'click', '[data-e]', function (e, t) { detail(events.filter(function (x) { return x.id === t.getAttribute('data-e'); })[0]); });
    function coverage(e) {
      var d = new Date(e.date).getTime();
      return TW.search({ products: ['GCOV', 'GUNW', 'GOFF', 'UR'], point: [e.lat, e.lon], from: new Date(d - 48 * 864e5), limit: 300, key: 'ev:' + e.id }).then(function (r) {
        var g2 = r.granules, gc = g2.filter(function (x) { return x.product === 'GCOV' && x.browse; });
        var before = gc.filter(function (x) { return new Date(x.start).getTime() < d; }), after = gc.filter(function (x) { return new Date(x.start).getTime() >= d; });
        var pair = null;
        TW.groupStacks(gc).forEach(function (s) {
          var b = s.items.filter(function (x) { return new Date(x.start).getTime() < d; }).pop(), a = s.items.filter(function (x) { return new Date(x.start).getTime() >= d; })[0];
          if (b && a && (!pair || TW.days(b.start, a.start) < TW.days(pair.a.start, pair.b.start))) pair = { a: b, b: a };
        });
        var co = g2.filter(function (x) { return x.product === 'GUNW' && x.ref && new Date(x.ref).getTime() < d && new Date(x.sec).getTime() >= d; });
        cov[e.id] = { before: before.length, after: after.length, pair: pair, co: co, all: g2 };
        return cov[e.id];
      });
    }
    function detail(e) {
      if (!e) return;
      selId = e.id;
      TW.$$('#evList .item', page).forEach(function (x) { x.classList.toggle('sel', x.getAttribute('data-e') === e.id); });
      map.flyTo([e.lat, e.lon], 6, { duration: 0.8 });
      var box = $('#evDetail', page);
      box.innerHTML = '<div class="card"><h2>' + (TW.EVENT_ICONS[e.cat] || '') + ' ' + esc(e.title) + '</h2><div class="small muted">' + esc(e.catTitle) + ' · ' + esc(e.src) + ' · ' + TW.fmtDT(e.date) + ' · ' + TW.fmtLL(e.lat, e.lon) + (e.link ? ' · <a href="' + esc(e.link) + '" target="_blank" rel="noopener">source</a>' : '') + '</div><div id="covOut" style="margin-top:10px"><span class="spinner"></span> Checking NISAR passes around the event…</div></div>';
      if (box.scrollIntoView && window.innerWidth < 980) box.scrollIntoView({ behavior: 'smooth' });
      (cov[e.id] ? Promise.resolve(cov[e.id]) : coverage(e)).then(function (c) {
        updateBadge(e.id);
        if (selId !== e.id) return;
        var o = $('#covOut', page); if (!o) return;
        o.innerHTML = '<div class="grid g3"><div class="stat"><div class="v">' + c.before + '</div><div class="l">backscatter passes before</div></div><div class="stat" style="--c:var(--lime)"><div class="v">' + c.after + '</div><div class="l">passes after</div></div><div class="stat" style="--c:var(--gunw)"><div class="v">' + c.co.length + '</div><div class="l">interferograms spanning event</div></div></div>' +
          (c.pair ? '<div class="banner info" style="margin-top:12px">Best before/after pair: <b>' + TW.fmtDate(c.pair.a.start) + '</b> → <b>' + TW.fmtDate(c.pair.b.start) + '</b> (track ' + esc(c.pair.a.track) + ', ' + esc(c.pair.a.dir) + ').</div><a class="btn btn-lime" href="' + TW.buildHash('change', { lat: e.lat.toFixed(4), lon: e.lon.toFixed(4), name: e.title.slice(0, 80), a: c.pair.a.id, b: c.pair.b.id, km: 24 }) + '">◐ See the change in Change Lab</a> ' :
            '<p class="small muted" style="margin-top:10px">No same-geometry before/after pair yet' + (c.before && !c.after ? ' — NISAR has not revisited since the event (12-day repeat). Add it to Watch to be alerted.' : '.') + '</p>') +
          ' <a class="btn" href="' + TW.buildHash('explore', { lat: e.lat.toFixed(4), lon: e.lon.toFixed(4), name: e.title.slice(0, 80) }) + '">⌖ All passes here</a> <button class="btn" id="evWatch">★ Watch</button>' +
          (c.co.length ? '<h3 style="margin-top:14px">Co-event interferograms</h3><div class="list" style="max-height:220px">' + c.co.map(function (gr) { return '<a class="item" href="' + TW.buildHash('explore', { lat: e.lat.toFixed(4), lon: e.lon.toFixed(4), p: 'GUNW', stack: gr.stack }) + '"><div class="th">' + thumbHtml(gr) + '</div><div class="meta"><div class="t">' + prodTag(gr) + ' ' + esc(granuleLine(gr)) + '</div><div class="d">Fringes here can map ground motion caused by the event.</div></div></a>'; }).join('') + '</div>' : '');
        $('#evWatch', page).addEventListener('click', function () { TW.watch.add({ n: e.title.slice(0, 80), lat: e.lat, lon: e.lon }); });
      }).catch(function () { var o = $('#covOut', page); if (o) o.innerHTML = '<div class="banner">Could not check NISAR coverage right now.</div>'; });
    }
    TW.fetchEvents().then(function (r) {
      if (!alive) return;
      events = r.list;
      if (r.stale) $('#evBanner', page).innerHTML = staleBanner(r);
      if (r.err) $('#evBanner', page).innerHTML = '<div class="banner">Could not reach NASA EONET / USGS right now.</div>';
      catsUI(); draw();
      /* background coverage checks for the most recent events (gentle on NASA servers) */
      var q = events.slice(0, 16), i = 0;
      (function worker() {
        if (!alive || i >= q.length) return;
        var e = q[i++];
        (cov[e.id] ? Promise.resolve() : coverage(e)).catch(function () { /* ignore */ }).then(function () { if (alive) { updateBadge(e.id); setTimeout(worker, 250); } });
      })();
    });
    return function () { alive = false; map.remove(); };
  } };

  /* ================= WATCH ================= */
  TW.views.watch = { title: 'Watch', render: function (page) {
    page.innerHTML = '<div class="page-head"><div><div class="kicker">Watchlist</div><h1>Places you are watching</h1><p>TerraWaltz checks NASA for new NISAR passes over these places every time you open the app — and in the background on devices that support it — then flags anything new.</p></div><div class="btn-row"><button class="btn btn-primary" id="checkAll">↻ Check for new passes</button><button class="btn" id="notif">🔔 Enable alerts</button><button class="btn btn-lime" id="calAll">📅 Add all to calendar</button></div></div><div id="wl" class="grid g3"></div>' +
      '<div class="card" style="margin-top:14px"><h2>Background updates</h2><p class="small muted">Three layers keep you informed, with no server. <b>① Calendar alerts:</b> NISAR repeats its orbit exactly every 12 days, so TerraWaltz predicts upcoming passes and the day new data should arrive. “📅 Add all to calendar” puts them in your own calendar, which alerts you even when the app is closed (iPhone, Android, any computer). <b>② Background refresh:</b> an installed TerraWaltz on Android or desktop Chrome/Edge wakes a few times a day to fetch new passes and notify you. <b>③ Instant catch-up:</b> every time you open or return to the app, it pulls the latest from NASA and shows a count on the app icon.</p><div class="small" id="bgState"></div></div>';
    function renderList() {
      TW.watch.list().then(function (w) {
        var el = $('#wl', page); if (!el) return;
        el.innerHTML = w.length ? w.map(function (p) {
          return '<div class="card tight"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>' + esc(p.name) + '</b>' + (p.newCount ? ' <span class="badge hot">' + p.newCount + ' new</span>' : '') + '<div class="small muted">' + TW.fmtLL(p.lat, p.lon) + '</div><div class="small faint">' + (p.lastSeen ? 'Latest pass: ' + TW.fmtDT(p.lastSeen) : 'Not checked yet') + '</div>' + (p.passes && p.passes[0] ? '<div class="small">🛰 Next pass ' + TW.fmtDT(p.passes[0].next) + '</div>' : '') + '</div><button class="icon-btn" data-del="' + esc(p.id) + '" aria-label="Remove ' + esc(p.name) + '">✕</button></div>' +
            '<div class="btn-row" style="margin-top:10px"><a class="btn btn-sm btn-lime" data-open="' + esc(p.id) + '" href="' + TW.buildHash('change', { lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), name: p.name }) + '">◐ Change</a><a class="btn btn-sm" href="' + TW.buildHash('explore', { lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), name: p.name }) + '">⌖ Explore</a><button class="btn btn-sm" data-off="' + esc(p.id) + '">⤓ Save offline</button></div><div class="progress hidden" data-pr="' + esc(p.id) + '" style="margin-top:8px"><i></i></div></div>';
        }).join('') : '<div class="empty" style="grid-column:1/-1">Nothing watched yet. Use <b>★ Watch</b> in Explore, Change Lab or Events.<br><br><a class="btn btn-primary" href="#/explore">Find a place</a></div>';
      });
    }
    TW.on(page, 'click', '[data-del]', function (e, t) {
      TW.watch.list().then(function (w) {
        w = w.filter(function (x) { return x.id !== t.getAttribute('data-del'); });
        return TW.watch.save(w).then(function () { TW.updateBadge(w); });
      }).then(renderList);
    });
    TW.on(page, 'click', '[data-open]', function (e, t) { TW.watch.list().then(function (w) { w.forEach(function (x) { if (x.id === t.getAttribute('data-open')) x.newCount = 0; }); TW.watch.save(w); TW.updateBadge(w); }); });
    TW.on(page, 'click', '[data-off]', function (e, t) {
      var id = t.getAttribute('data-off');
      TW.watch.list().then(function (w) {
        var p = w.filter(function (x) { return x.id === id; })[0]; if (!p) return;
        t.disabled = true; var pr = $('[data-pr="' + id + '"]', page); pr.classList.remove('hidden');
        TW.saveOffline(p, function (f) { pr.firstChild.style.width = Math.round(f * 100) + '%'; }).then(function (n) { t.textContent = '✓ Saved (' + n + ' images)'; TW.toast('Saved for offline: ' + p.name); }).catch(function () { t.disabled = false; TW.toast('Could not save — are you online?', 'err'); });
      });
    });
    $('#checkAll', page).addEventListener('click', function () { TW.checkWatch(true).then(renderList); });
    $('#calAll', page).addEventListener('click', function () {
      TW.watch.list().then(function (w) {
        if (!w.length) { TW.toast('Watch a place first.', 'err'); return; }
        var need = w.some(function (p) { return !p.passes; });
        (need ? TW.checkWatch(false) : Promise.resolve(w)).then(function (w2) { TW.calendarFor(w2); renderList(); });
      });
    });
    $('#notif', page).addEventListener('click', function () {
      if (!('Notification' in window)) { TW.toast('Notifications are not supported here — the app still flags new passes when opened.', 'err'); return; }
      Notification.requestPermission().then(function (p) {
        if (p === 'granted') { TW.toast('Alerts enabled'); TW.registerPeriodic().then(bg); } else TW.toast('Alerts were not allowed', 'err');
      });
    });
    function bg() {
      TW.getReg().then(function (reg) {
        var s = $('#bgState', page); if (!s) return;
        var parts = [];
        parts.push(reg && reg.active ? '✓ Offline engine active' : '• Offline engine not active here (it needs the https web address)');
        parts.push(reg && reg.periodicSync ? '✓ Background refresh supported' + (TW.isStandalone() ? '' : ' (install the app to activate)') : '• Background refresh not supported by this browser — calendar alerts and refresh-on-open still work');
        parts.push('Notification' in window ? 'Alerts: ' + Notification.permission : 'Alerts: not supported');
        s.innerHTML = parts.map(esc).join('<br>');
      });
    }
    renderList(); bg();
  } };
  /* Look for passes not seen before at each watched place (same logic as the background refresh: js/shared.js). */
  TW.checkWatch = function (verbose) {
    return TW.watch.list().then(function (w) {
      if (!w.length || !TW.online()) return w;
      var found = 0;
      return w.reduce(function (p, place) {
        return p.then(function () {
          return TW.search({ products: TW.PRODUCT_KEYS, point: [place.lat, place.lon], limit: 60, key: 'watch:' + place.id }).then(function (r) {
            if (!r.stale) found += TWS.checkPlace(place, r.granules);
          }).catch(function () { /* keep going */ });
        });
      }, Promise.resolve()).then(function () {
        /* re-read before saving so a place added or removed meanwhile is not overwritten */
        return TW.watch.list().then(function (cur) {
          var byId = {}; w.forEach(function (x) { byId[x.id] = x; });
          var merged = cur.map(function (x) { return byId[x.id] || x; });
          return TW.watch.save(merged).then(function () {
            TW.lastWatchCheck = Date.now(); TW.updateBadge(merged);
            if (verbose) TW.toast(found ? found + ' new NISAR pass' + (found > 1 ? 'es' : '') + ' over your places!' : 'Up to date — no new passes yet.');
            else if (found) TW.toast('★ ' + found + ' new NISAR pass' + (found > 1 ? 'es' : '') + ' over your watched places');
            return merged;
          });
        });
      });
    });
  };
  /* Pull everything needed to revisit a place in airplane mode: query results, thumbnails, recent full images. */
  TW.saveOffline = function (p, onProg) {
    var ks = ['pt:', 'chg:', 'def:'].map(function (k) { return 'api:' + k + p.lat.toFixed(3) + ',' + p.lon.toFixed(3); });
    TW.pin(ks);
    return TW.search({ products: TW.PRODUCT_KEYS, point: [p.lat, p.lon], limit: 600, key: 'pt:' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3) }).then(function (r) {
      TW.search({ products: ['GCOV', 'UR'], point: [p.lat, p.lon], limit: 500, key: 'chg:' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3) }).catch(function () { /* optional */ });
      TW.search({ products: ['GUNW', 'GOFF'], point: [p.lat, p.lon], limit: 300, key: 'def:' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3) }).catch(function () { /* optional */ });
      /* full images first (they are what the Change Lab needs), then thumbnails */
      var urls = [], saved = 0;
      TW.groupStacks(r.granules.filter(function (x) { return x.product === 'GCOV'; })).slice(0, 2).forEach(function (s) { s.items.slice(-6).forEach(function (gr) { if (gr.browse) urls.push(gr.browse); }); });
      r.granules.forEach(function (gr) { if (gr.thumb) urls.push(gr.thumb); });
      urls = urls.slice(0, 120);
      if (!('caches' in window)) return 0;
      return caches.open('tw-saved').then(function (cache) {
        var done = 0;
        return urls.reduce(function (pr, u) {
          return pr.then(function () {
            return cache.match(u).then(function (hit) {
              if (hit) { saved++; return; }
              return TW.fetchT(u, 60000, { mode: 'cors', credentials: 'omit' }).then(function (x) { if (x.ok) return cache.put(u, x).then(function () { saved++; }); }).catch(function () { /* skip */ });
            }).then(function () { done++; if (onProg) onProg(done / urls.length); });
          });
        }, Promise.resolve()).then(function () { return saved; });
      });
    });
  };

  /* ================= INSTALL ================= */
  TW.views.install = { title: 'Install', render: function (page) {
    var plat = TW.platform(), url = location.href.split('#')[0];
    var zip = 'https://github.com/samuelakosaonyejekwe/terrawaltz/archive/refs/heads/main.zip';
    var cards = [
      ['android', '🤖 Android (any phone or tablet)', '<ol><li>Open this page in <b>Chrome</b>, Edge, Samsung Internet or Firefox.</li><li>Tap <b>Install app</b> below — or the browser menu <b>⋮ → Install app / Add to Home screen</b>.</li><li>Launch TerraWaltz from your home screen. It works in airplane mode.</li></ol>'],
      ['ios', '📱 iPhone &amp; iPad', '<ol><li>Open this page in <b>Safari</b> (iOS 16.4+ also works from Chrome/Edge).</li><li>Tap the <b>Share</b> button <span aria-hidden="true">⬆︎</span>.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open TerraWaltz from the home screen — it works offline.</li></ol>'],
      ['windows', '🪟 Windows / 🐧 Linux / ChromeOS', '<ol><li>In <b>Chrome</b> or <b>Edge</b>, click <b>Install app</b> below or the install icon ⊕ in the address bar.</li><li>TerraWaltz opens in its own window and appears in Start menu / app launcher.</li></ol>'],
      ['mac', '💻 macOS', '<ol><li><b>Safari 17+</b>: File → <b>Add to Dock</b>.</li><li><b>Chrome/Edge</b>: click <b>Install app</b> below or ⊕ in the address bar.</li></ol>']
    ];
    var mine = plat === 'linux' || plat === 'other' ? 'windows' : plat;
    page.innerHTML = '<div class="page-head"><div><div class="kicker">Install · Download · Offline</div><h1>Take TerraWaltz anywhere</h1><p>Install it like a native app on any computer, Android phone, iPhone or iPad. Once opened, the app and the places you viewed keep working offline and in airplane mode; fresh NISAR data loads automatically whenever you are back online.</p></div></div>' +
      '<div class="hero"><div class="btn-row"><button class="btn btn-lime" id="instNow">' + (TW.isStandalone() ? '✓ Installed on this device' : '⬇ Install app on this device') + '</button><a class="btn btn-primary" href="' + zip + '" rel="noopener">⤓ Download app (ZIP)</a><button class="btn" id="chkUpd">↻ Check for updates</button></div>' +
      '<p class="small muted" style="margin-top:10px">ZIP: unzip and open <span class="mono">index.html</span> in any browser for a fully portable copy (live data still needs internet). Version ' + esc(TW.version) + '.</p></div>' +
      '<div class="plat">' + cards.map(function (c) { return '<div class="card' + (c[0] === mine ? ' me' : '') + '"><h2>' + c[1] + (c[0] === mine ? ' <span class="badge hot">this device</span>' : '') + '</h2>' + c[2] + '</div>'; }).join('') + '</div>' +
      '<div class="grid g2" style="margin-top:14px"><div class="card"><h2>📱 Open on your phone</h2><p class="small muted">Scan to open TerraWaltz on another device, then install it there.</p><div class="qr" id="qr"></div><div class="small mono" style="margin-top:8px">' + esc(url) + '</div></div>' +
      '<div class="card"><h2>✈ Offline status</h2><div id="offState" class="small">Checking…</div><div class="btn-row" style="margin-top:10px"><button class="btn btn-sm" id="persist">Keep offline data safe</button></div></div></div>';
    $('#instNow', page).addEventListener('click', function () {
      if (TW.isStandalone()) { TW.toast('Already installed — enjoy offline radar!'); return; }
      if (TW.canPrompt()) TW.promptInstall();
      else TW.toast(plat === 'ios' ? 'On iPhone/iPad: tap Share ⬆︎ then “Add to Home Screen”.' : 'Use your browser menu → “Install app” / “Add to Home screen”.', '', 7000);
    });
    $('#chkUpd', page).addEventListener('click', function () {
      var r = TW.swReg(); if (!r) { TW.toast(location.protocol === 'file:' ? 'This copy was opened from a file. Download the ZIP again for the newest version.' : 'Updates are applied automatically when online.'); return; }
      r.update().then(function () { setTimeout(function () { if (!r.waiting && !r.installing) TW.toast('You have the latest version (' + TW.version + ').'); }, 1500); }).catch(function () { TW.toast('Offline — will check when connected.', 'err'); });
    });
    $('#persist', page).addEventListener('click', function () {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(function (ok) { TW.toast(ok ? 'Offline data will be kept by your browser.' : 'Your browser may clear data under storage pressure.'); offState(); });
      else TW.toast('Not supported on this browser.');
    });
    function offState() {
      TW.getReg().then(function (reg) { offLines(reg); });
    }
    function offLines(reg) {
      var s = $('#offState', page); if (!s) return;
      var lines = [(reg && reg.active ? '✓' : '•') + ' Offline engine ' + (reg && reg.active ? 'active — the app opens without internet' : location.protocol === 'file:' ? 'not available when opened from a file (use the web address to install)' : 'starting (reload once while online)')];
      var p1 = navigator.storage && navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve(null);
      var p2 = navigator.storage && navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(null);
      Promise.all([p1, p2]).then(function (r) {
        if (r[0]) lines.push('Stored for offline: ' + (r[0].usage / 1048576).toFixed(1) + ' MB');
        if (r[1] != null) lines.push((r[1] ? '✓ Protected' : '• Not protected') + ' from automatic clearing');
        lines.push(TW.isStandalone() ? '✓ Running as installed app' : '• Running in browser tab');
        s.innerHTML = lines.map(esc).join('<br>');
      });
    }
    offState();
    if (typeof qrcode === 'function') drawQR(); else {
      var sc = document.createElement('script'); sc.src = 'vendor/qrcode.js'; sc.onload = drawQR; document.head.appendChild(sc);
    }
    function drawQR() {
      var q = qrcode(0, 'M'); q.addData(url); q.make();
      var el = $('#qr', page); if (el) el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    }
  } };

  /* ================= ABOUT ================= */
  TW.views.about = { title: 'About', render: function (page) {
    page.innerHTML = '<div class="page-head"><div><div class="kicker">About</div><h1>TerraWaltz</h1><p>An open, installable surface-change studio for NISAR radar data — built for the 2026 NASA Space Apps Challenge “Dancing with the SARs”.</p></div></div>' +
      '<div class="grid g2"><div class="card"><h2>Live data sources</h2><ul class="small">' +
      '<li><b>NASA CMR</b> (Common Metadata Repository) — live search of NISAR products archived at the <b>Alaska Satellite Facility DAAC</b>: GCOV, GUNW, GOFF and Urgent-Response collections.</li>' +
      '<li><b>NISAR browse imagery</b> — public geocoded previews served by ASF/NASA Earthdata Cloud.</li>' +
      '<li><b>NASA EONET</b> — live natural events. <b>USGS</b> — earthquakes M5.5+.</li>' +
      '<li><b>NASA GIBS</b> — Blue Marble, Black Marble and daily MODIS optical imagery.</li>' +
      '<li>Basemaps © Esri and OpenStreetMap contributors. Place search: OpenStreetMap Nominatim.</li></ul></div>' +
      '<div class="card"><h2>How it stays fresh — without a server</h2><p class="small">TerraWaltz is a static web app. Every visitor\'s own browser fetches data directly from NASA\'s public APIs, so it keeps working when the developer\'s computer is off and scales to any number of users. A service worker stores the app and the data you have viewed for offline use, and checks for new app versions. On supporting devices it also refreshes NISAR passes in the background. On every device, you can add predicted passes to your own calendar for alerts.</p>' +
      '<h3>Privacy &amp; security</h3><p class="small">No accounts, no cookies, no analytics, no tracking. Your watchlist stays on your device. A strict Content-Security-Policy limits the app to NASA, USGS, OpenStreetMap and map-tile hosts; all external text is escaped before display.</p></div>' +
      '<div class="card"><h2>Method &amp; limitations</h2><ul class="small"><li>Browse images (8-bit previews) are georeferenced by matching their valid-pixel extent to the CMR footprint, then reprojected to Web-Mercator — accurate to a few browse pixels.</li><li>Change maps compare log-scaled browse brightness after de-speckling, <b>relative radiometric normalisation</b> on stable pixels and a <b>statistical (CFAR) threshold</b> set from the measured noise. You can also compare against a multi-pass median baseline. Only same-track/frame pairs are compared. For calibrated γ⁰ in dB at full resolution, the Change Lab generates a ready-to-run Python kit.</li><li>NISAR products are currently “provisional”; coverage and latency are evolving.</li><li>NASA serves full-resolution HDF5 files to signed-in users: a free Earthdata account and one sign-in per browser. TerraWaltz guides you through it and generates <span class="mono">earthaccess</span> download scripts.</li><li>Upcoming passes are predicted from NISAR\'s exact 12-day repeat orbit; schedule changes or data gaps can occur.</li></ul></div>' +
      '<div class="card"><h2>NISAR at a glance</h2><ul class="small"><li>Joint mission of NASA and ISRO, launched 30 July 2025 on a GSLV from Sriharikota, India.</li><li>L-band (NASA, λ ≈ 24 cm) and S-band (ISRO) SAR with a 12 m reflector antenna and ~242 km swath.</li><li>Maps nearly all of Earth\'s land and ice every 12 days, day and night, through clouds.</li></ul><p class="small muted">TerraWaltz v' + esc(TW.version) + ' · Source: <a href="https://github.com/samuelakosaonyejekwe/terrawaltz" target="_blank" rel="noopener">github.com/samuelakosaonyejekwe/terrawaltz</a> · Apache-2.0 licence, © 2026 Samuel Akosa Onyejekwe. Not an official NASA or ISRO product.</p></div></div>';
  } };

  /* ================= MORE (mobile hub) ================= */
  TW.views.more = { title: 'More', render: function (page) {
    page.innerHTML = '<div class="page-head"><div><div class="kicker">More</div><h1>Everything else</h1></div></div><div class="more-grid">' +
      [['watch', '★', 'Watch', 'Places & alerts'], ['learn', '?', 'Learn', 'How radar sees change'], ['install', '⬇', 'Install', 'Offline & download'], ['about', 'i', 'About', 'Data & method']].map(function (m) {
        return '<a href="#/' + m[0] + '"><span>' + m[1] + '</span>' + m[2] + '<small>' + m[3] + '</small></a>';
      }).join('') + '</div>';
  } };
})(window);
