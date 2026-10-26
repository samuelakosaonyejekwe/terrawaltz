/* Learn: interactive explainers — scattering mechanisms, interferogram fringe simulator, change guide, quiz. */
(function (g) {
  'use strict';
  var TW = g.TW, $ = TW.$, esc = TW.esc;

  var MECH = [
    { k: 'water', n: 'Calm water', tone: 'Very dark', d: 'Smooth water acts like a mirror: the radar pulse bounces away and almost nothing returns. A sudden dark patch on land is the classic flood signature.',
      svg: '<rect x="0" y="80" width="200" height="30" fill="#2563eb" opacity=".6"/><path d="M40 10 L100 80" stroke="#b5e853" stroke-width="3"/><path d="M100 80 L160 10" stroke="#b5e853" stroke-width="3" stroke-dasharray="5 4"/><text x="150" y="30" fill="currentColor" font-size="11">away</text>' },
    { k: 'soil', n: 'Rough soil / rock', tone: 'Medium', d: 'Rough surfaces scatter energy in all directions, so some returns. Wetter soil reflects more strongly (brighter); ploughing and landslides change roughness.',
      svg: '<path d="M0 85 l10-8 10 8 10-10 10 10 10-6 10 6 10-9 10 9 10-7 10 7 10-10 10 10 10-6 10 6 10-8 10 8 10-9 10 9 10-6 10 6 V110 H0Z" fill="#a16207" opacity=".7"/><path d="M40 10 L95 78" stroke="#b5e853" stroke-width="3"/><path d="M95 78 L40 18 M95 78 L70 20 M95 78 L130 25" stroke="#b5e853" stroke-width="2" stroke-dasharray="4 4"/>' },
    { k: 'forest', n: 'Forest', tone: 'Bright (esp. HV)', d: 'L-band\'s 24 cm waves penetrate the canopy and bounce among branches (volume scattering), depolarising the signal. Clear-cutting or fire removes this → darker, especially in HV.',
      svg: '<rect x="0" y="95" width="200" height="15" fill="#3f6212"/><g fill="#16a34a" opacity=".85"><circle cx="60" cy="60" r="22"/><circle cx="100" cy="55" r="26"/><circle cx="140" cy="62" r="20"/></g><g stroke="#78350f" stroke-width="5"><path d="M60 80V95M100 80V95M140 80V95"/></g><path d="M30 5 L95 55" stroke="#b5e853" stroke-width="3"/><path d="M95 55 L30 15 M100 60 L45 10 M90 65 L35 25" stroke="#b5e853" stroke-width="2" stroke-dasharray="4 4"/>' },
    { k: 'city', n: 'Buildings', tone: 'Very bright', d: 'Wall + ground form a corner reflector: the pulse bounces twice and returns straight to the satellite (double-bounce). New construction shows up as new bright spots.',
      svg: '<rect x="0" y="95" width="200" height="15" fill="#475569"/><rect x="90" y="35" width="40" height="60" fill="#94a3b8"/><rect x="140" y="55" width="30" height="40" fill="#94a3b8"/><path d="M20 10 L75 95 L90 70 L35 5" fill="none" stroke="#b5e853" stroke-width="3"/>' },
    { k: 'flooded', n: 'Flooded forest', tone: 'Extra bright', d: 'Water under trees turns trunks + water surface into a giant corner reflector. L-band sees floods beneath the canopy that optical satellites and shorter radar wavelengths miss.',
      svg: '<rect x="0" y="88" width="200" height="22" fill="#2563eb" opacity=".6"/><g fill="#16a34a" opacity=".8"><circle cx="70" cy="45" r="20"/><circle cx="130" cy="48" r="22"/></g><g stroke="#78350f" stroke-width="5"><path d="M70 62V90M130 66V90"/></g><path d="M20 10 L64 88 L70 74 L30 6" fill="none" stroke="#b5e853" stroke-width="3"/>' }
  ];
  var GUIDE = [
    ['Flooding / wetland change', 'GCOV', 'Open water → sharp darkening; flooded vegetation → brightening (double bounce)', 'Brahmaputra monsoon, Okavango Delta'],
    ['Wildfire burn scars', 'GCOV', 'Loss of canopy volume scattering → darkening (strongest in HV)', 'Boreal & Mediterranean fires'],
    ['Deforestation', 'GCOV', 'Forest → bare/cropland: darkening in HV; sharp geometric patches', 'Rondônia, Brazil'],
    ['Farming activity', 'GCOV + time-lapse', 'Seasonal brightening as crops grow, drop at harvest; soil moisture swings', 'Punjab, Central Valley'],
    ['Earthquakes', 'GUNW', 'Dense fringe lobes around the fault; decorrelation at ruptures', 'USGS M5.5+ events'],
    ['Volcanic unrest', 'GUNW', 'Concentric fringes = inflation/deflation of magma reservoir', 'Kīlauea, Etna, Reykjanes'],
    ['Land subsidence', 'GUNW (stacks)', 'Bowl-shaped fringe patterns that grow every pass', 'Mexico City, Jakarta'],
    ['Glacier / ice flow', 'GOFF', 'Pixel offsets of metres per day along the flow', 'Sermeq Kujalleq, Greenland'],
    ['Urban growth', 'GCOV', 'New persistent bright points (double bounce from walls)', 'Lagos, fast-growing cities']
  ];
  var QUIZ = [
    { q: 'A river valley turns sharply DARK in NISAR backscatter after heavy rain. Most likely?', a: ['New buildings', 'Open-water flooding', 'Crops growing'], c: 1, why: 'Calm water reflects the radar pulse away from the satellite — floods look dark.' },
    { q: 'An interferogram shows tight concentric colour rings centred on a volcano. What does it mean?', a: ['Clouds over the summit', 'Ground deformation — inflation or deflation', 'A data error'], c: 1, why: 'Each colour cycle is ≈12 cm of line-of-sight motion; concentric rings = a bulge or sink.' },
    { q: 'Why can NISAR see a flood that optical satellites missed?', a: ['Radar sees through clouds and at night', 'It flies lower', 'It uses infrared'], c: 0, why: 'Microwaves pass through clouds, smoke and darkness.' },
    { q: 'A forest patch becomes much darker in HV between two passes. Best explanation?', a: ['Logging or fire removed the canopy', 'It snowed lightly', 'A satellite moved'], c: 0, why: 'HV comes mostly from volume scattering in branches; remove trees and it drops.' }
  ];

  TW.views.learn = { title: 'Learn', render: function (page) {
    var raf = null;
    page.innerHTML = '<div class="page-head"><div><div class="kicker">Learn</div><h1>How radar sees Earth change</h1><p>NISAR doesn\'t take photos. It sends microwave pulses and records the echo — how strong it is (backscatter) and its exact timing (phase). Both change when the surface changes.</p></div></div>' +
      '<div class="grid g2"><div class="card"><h2>1 · What makes an echo bright or dark?</h2><p class="small muted">Tap a surface.</p><div class="mech" id="mech">' + MECH.map(function (m, i) {
        return '<button aria-pressed="' + (i === 0) + '" data-m="' + i + '"><svg viewBox="0 0 200 110" aria-hidden="true">' + m.svg + '</svg><b>' + esc(m.n) + '</b><div class="small muted">' + esc(m.tone) + '</div></button>';
      }).join('') + '</div><p id="mechTxt" class="small" style="margin-top:10px"></p></div>' +
      '<div class="card"><h2>2 · Fringe simulator — a volcano breathes</h2><p class="small muted">An interferogram compares the phase of two passes. Ground moving toward the satellite shifts the phase; each colour cycle = half a wavelength of motion.</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start"><canvas class="sim" id="sim" width="220" height="220" style="max-width:260px"></canvas><div style="flex:1;min-width:200px">' +
      '<label class="field">Uplift at the summit: <b id="uV"></b><input type="range" id="u" min="-60" max="60" value="25"></label>' +
      '<label class="field">Magma source depth: <b id="dV"></b><input type="range" id="d" min="1" max="10" value="4"></label>' +
      '<label class="field">Vegetation (decorrelation): <b id="vV"></b><input type="range" id="v" min="0" max="100" value="35"></label>' +
      '<div class="field">Radar band<div class="seg" id="band"><button data-b="23.84" aria-pressed="true">NISAR L (24 cm)</button><button data-b="9.4" aria-pressed="false">NISAR S (9 cm)</button><button data-b="5.55" aria-pressed="false">C (5.6 cm)</button></div></div>' +
      '<p class="small" id="simTxt" style="margin-top:8px"></p></div></div></div></div>' +
      '<div class="card" style="margin-top:14px"><h2>3 · Field guide: which NISAR product shows which change?</h2><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Surface change</th><th>Product</th><th>Radar signature</th><th>Try</th></tr></thead><tbody>' +
      GUIDE.map(function (r) { return '<tr><td><b>' + esc(r[0]) + '</b></td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td><td class="muted">' + esc(r[3]) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="grid g2" style="margin-top:14px"><div class="card"><h2>4 · Quick quiz</h2><div id="quiz"></div></div>' +
      '<div class="card"><h2>Why NISAR is special</h2><ul class="small"><li><b>Two radars</b>: NASA L-band and ISRO S-band — the first dual-frequency radar imaging satellite.</li><li><b>Every 12 days</b>, nearly all land and ice, ascending and descending — a steady heartbeat for change detection.</li><li><b>L-band</b> keeps phase coherence through vegetation, so deformation can be measured even in forests and farmland.</li><li><b>Day, night, any weather</b> — essential for floods and storms, which arrive with clouds.</li><li><b>Open data</b> — every product is free through NASA Earthdata / ASF.</li></ul><a class="btn btn-lime" href="#/change">Try it in the Change Lab →</a></div></div>';

    function mech(i) {
      TW.$$('#mech button', page).forEach(function (b, j) { b.setAttribute('aria-pressed', i === j); });
      $('#mechTxt', page).innerHTML = '<b>' + esc(MECH[i].n) + ' — ' + esc(MECH[i].tone) + ':</b> ' + esc(MECH[i].d);
    }
    TW.on($('#mech', page), 'click', '[data-m]', function (e, t) { mech(+t.getAttribute('data-m')); });
    mech(0);

    /* --- Mogi-source interferogram --- */
    var cv = $('#sim', page), ctx = cv.getContext('2d'), N = cv.width, img = ctx.createImageData(N, N), lam = 23.84, noise = new Float32Array(N * N);
    for (var k = 0; k < noise.length; k++) noise[k] = (Math.random() + Math.random() + Math.random() - 1.5) * 2;
    function cyc(t) { /* cyclic colour map: phase 0..1 → rgb */
      var a = t * 2 * Math.PI;
      return [128 + 127 * Math.cos(a), 128 + 127 * Math.cos(a - 2.1), 128 + 127 * Math.cos(a + 2.1)];
    }
    function sim() {
      var U = +$('#u', page).value, D = +$('#d', page).value, V = +$('#v', page).value;
      var inc = 37 * Math.PI / 180, half = 20, d = img.data, sig = V / 100 * (lam > 20 ? 0.5 : lam > 8 ? 1.4 : 2.6);
      for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) {
        var x = (i / N - 0.5) * 2 * half, y = (j / N - 0.5) * 2 * half, r2 = x * x + y * y, R3 = Math.pow(r2 + D * D, 1.5);
        var uz = U * D * D * D / R3, ux = U * D * D * x / R3;
        /* line-of-sight change toward a satellite west of the scene looking east: ground→satellite unit vector (−sin θ, 0, cos θ) */
        var los = uz * Math.cos(inc) - ux * Math.sin(inc);
        var ph = los / (lam / 2) + noise[j * N + i] * sig / (2 * Math.PI);
        var t = ph - Math.floor(ph), c = cyc(t), o = (j * N + i) * 4;
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      var fr = Math.abs(U * Math.cos(inc)) / (lam / 2);
      $('#uV', page).textContent = (U > 0 ? '+' : '') + U + ' cm';
      $('#dV', page).textContent = D + ' km';
      $('#vV', page).textContent = V + '%';
      $('#simTxt', page).innerHTML = '≈<b>' + fr.toFixed(1) + '</b> fringes from centre to edge. One colour cycle = <b>' + (lam / 2).toFixed(1) + ' cm</b> of line-of-sight motion. ' +
        (lam > 20 ? 'L-band stays readable through vegetation.' : 'Shorter wavelength: more fringes per cm (more sensitive) but noise from vegetation scrambles them faster.') +
        '<br><span class="tiny faint">Model: Mogi point source, satellite looking east at 37° incidence, 40 km wide view. Decorrelation noise levels are illustrative.</span>';
    }
    ['u', 'd', 'v'].forEach(function (id) { $('#' + id, page).addEventListener('input', function () { if (raf) cancelAnimationFrame(raf); raf = requestAnimationFrame(sim); }); });
    TW.on($('#band', page), 'click', '[data-b]', function (e, t) { lam = +t.getAttribute('data-b'); TW.$$('#band button', page).forEach(function (b) { b.setAttribute('aria-pressed', b === t); }); sim(); });
    sim();

    /* --- quiz --- */
    var qi = 0, score = 0;
    function quiz() {
      var el = $('#quiz', page);
      if (qi >= QUIZ.length) { el.innerHTML = '<p><b>Score: ' + score + ' / ' + QUIZ.length + '</b> ' + (score === QUIZ.length ? '— radar expert! 🛰️' : '— nice! Explore the Change Lab to sharpen your radar eye.') + '</p><button class="btn" id="qr">Try again</button>'; $('#qr', el).addEventListener('click', function () { qi = score = 0; quiz(); }); return; }
      var q = QUIZ[qi];
      el.innerHTML = '<p class="small muted">Question ' + (qi + 1) + ' of ' + QUIZ.length + '</p><p><b>' + esc(q.q) + '</b></p><div class="grid">' + q.a.map(function (a, i) { return '<button class="btn" data-a="' + i + '" style="justify-content:flex-start">' + esc(a) + '</button>'; }).join('') + '</div><p class="small" id="why"></p>';
      TW.$$('[data-a]', el).forEach(function (b) {
        b.addEventListener('click', function () {
          var i = +b.getAttribute('data-a'), ok = i === q.c;
          if (ok) score++;
          TW.$$('[data-a]', el).forEach(function (x) { x.disabled = true; });
          b.style.borderColor = ok ? 'var(--ok)' : 'var(--danger)';
          $('#why', el).innerHTML = (ok ? '✅ Correct. ' : '❌ Not quite. ') + esc(q.why) + ' <button class="btn btn-sm btn-primary" id="nx">Next →</button>';
          $('#nx', el).addEventListener('click', function () { qi++; quiz(); });
        });
      });
    }
    quiz();
    return function () { if (raf) cancelAnimationFrame(raf); };
  } };
})(window);
