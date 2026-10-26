#!/usr/bin/env node
/* Release tool for TerraWaltz (no dependencies).
   node tools/build.js          → stamps sw.js with a hash of every offline asset
   node tools/build.js --check  → fails if the stamp is stale or the asset wiring is broken
   The hash makes sw.js change whenever any shipped file changes, so installed apps always update. */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var root = path.join(__dirname, '..'), check = process.argv.indexOf('--check') >= 0, problems = [];
function read(f) { return fs.readFileSync(path.join(root, f), 'utf8'); }

var sw = read('sw.js');
var m = sw.match(/var ASSETS = (\[[\s\S]*?\]);/);
if (!m) { console.error('ASSETS list not found in sw.js'); process.exit(1); }
var assets = JSON.parse(m[1].replace(/'/g, '"'));

/* 1. every offline asset exists */
assets.filter(function (a) { return a !== './'; }).forEach(function (a) { if (!fs.existsSync(path.join(root, a))) problems.push('sw.js ASSETS lists a missing file: ' + a); });

/* 2. every local file the page loads is available offline */
var html = read('index.html'), refs = [], re = /(?:src|href)="([^"#:]+)"/g, r;
while ((r = re.exec(html))) refs.push(r[1]);
refs.concat(['vendor/qrcode.js']).forEach(function (f) { if (assets.indexOf(f) < 0) problems.push('index.html loads ' + f + ' but sw.js does not cache it for offline use'); });
JSON.parse(read('manifest.webmanifest')).icons.forEach(function (i) { if (assets.indexOf(i.src) < 0) problems.push('manifest icon not cached offline: ' + i.src); });

/* 3. the service worker's importScripts are in the shell */
(sw.match(/importScripts\(([^)]*)\)/) || ['', ''])[1].split(',').forEach(function (s) {
  s = s.trim().replace(/^'|'$/g, ''); if (s && assets.indexOf(s) < 0) problems.push('sw.js imports ' + s + ' but does not cache it');
});

/* 4. release version is well formed */
var rel = read('js/release.js').match(/version: '([^']+)'/);
if (!rel || !/^\d+\.\d+\.\d+$/.test(rel[1])) problems.push('js/release.js has no valid version');

var h = crypto.createHash('sha256');
assets.filter(function (a) { return a !== './'; }).sort().forEach(function (a) { h.update(a + '\0'); h.update(fs.readFileSync(path.join(root, a))); });
var build = h.digest('hex').slice(0, 12);
var current = (sw.match(/var BUILD = '([0-9a-f]+)';/) || [])[1];

if (check) {
  if (current !== build) problems.push('sw.js BUILD is stale (' + current + ' ≠ ' + build + '): run node tools/build.js');
} else if (current !== build) {
  fs.writeFileSync(path.join(root, 'sw.js'), sw.replace(/var BUILD = '[0-9a-f]+';/, "var BUILD = '" + build + "';"));
  console.log('sw.js BUILD → ' + build + ' (v' + (rel && rel[1]) + ')');
} else console.log('sw.js BUILD up to date: ' + build);

if (problems.length) { problems.forEach(function (p) { console.error('✗ ' + p); }); process.exit(1); }
if (check) console.log('✓ release wiring OK (v' + rel[1] + ', build ' + build + ')');
