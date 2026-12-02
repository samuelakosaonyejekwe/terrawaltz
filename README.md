# TerraWaltz — NISAR Surface Change Studio

**Live app:** https://samuelakosaonyejekwe.github.io/terrawaltz/

Built for the **2026 NASA Space Apps Challenge — “Dancing with the SARs”**: an interactive application that uses radar data from the NASA-ISRO Synthetic Aperture Radar (**NISAR**) mission to track and visualise surface change anywhere on Earth.

## What it does
- **Live** — the newest NISAR acquisitions (GCOV backscatter, GUNW interferograms, GOFF pixel offsets, Urgent-Response products) pulled live from NASA's Common Metadata Repository, with footprints on a world map, archive counters and 14-day activity.
- **Explore** — search any place (or tap the map, or use your location) to list every NISAR pass over it, grouped by orbit geometry, and lay the georeferenced radar image on the map. Toggle same-day NASA MODIS optical imagery to see how radar sees through clouds.
- **Change Lab** — pick two dates from the same track/frame; both browse images are aligned on a common grid in the browser, de-speckled and differenced. Swipe, side-by-side, flicker and change-map views, adjustable threshold, statistics, interpretation guide, PNG export, a time-lapse ("the dance") with a brightness-over-time chart, and interferograms/offsets for ground motion.
- **Events** — live NASA EONET hazards and USGS M5.5+ earthquakes cross-checked against NISAR passes before/after each event, with one-tap before/after comparison and co-event interferograms.
- **Watch** — save places; the app flags new NISAR passes on every open (with an app-icon badge) and, on Android/desktop, in the background with notifications.
- **Pass prediction + calendar alerts** — NISAR flies an exact 12-day repeat orbit, so TerraWaltz predicts each place's next passes and when new data should arrive (latency measured from the archive), and exports them as an `.ics` calendar. Your phone's own calendar then alerts you, even with the app closed — including on iPhone, where web apps cannot run in the background.
- **Learn** — interactive scattering mechanisms, a live interferogram fringe simulator (L vs S vs C band), a field guide and a quiz.

## Install / offline
Installable on Android, iPhone/iPad, Windows, macOS, Linux and ChromeOS (PWA). The app opens from the device; viewed radar images, map tiles and query results are kept for offline use (with their real age shown), so it works in airplane mode. **Watch → Save offline** keeps a place's data permanently. A pop-up announces new versions with release notes. A ZIP of the app can be downloaded from the Install page and opened from a file (live data needs internet; offline install needs the web address).

## No server
TerraWaltz is a static site. Every visitor's browser fetches data directly from NASA's public, CORS-enabled APIs (CMR, ASF browse imagery, EONET, GIBS) and USGS — so it stays fresh with no backend and no dependency on any one machine.

## Project layout
| Path | Role |
|---|---|
| `index.html`, `css/app.css` | App shell and styles |
| `js/release.js` | **Single source** of the version number and release notes (page + service worker) |
| `js/shared.js` | NISAR logic shared by the page and the service worker: CMR queries, parsing, pass grouping and prediction, new-pass detection |
| `js/idb.js` | IndexedDB store: watchlist and timestamped offline copies of API data (capped, oldest trimmed first) |
| `js/core.js` | Router, history arrows, networking, install and update flow |
| `js/nisar.js` | Imagery: georeferencing, reprojection, change detection, calendar export, Python kits |
| `js/views.js`, `js/learn.js` | Pages |
| `js/theme.js` | Applies the theme before first paint |
| `sw.js` | Offline shell, bounded image/tile caches, background refresh |
| `tools/build.js` | Release tool (Node, no dependencies) |
| `vendor/` | Leaflet 1.9.4 (BSD-2, licence included) and qrcode-generator 1.4.4 (MIT) |

## Releasing a change
1. Edit the code; bump `version` and `notes` in `js/release.js`.
2. Run `node tools/build.js`. It stamps `sw.js` with a hash of every offline file, so installed apps detect the update and show the update pop-up with those notes.
3. `node tools/build.js --check` verifies the stamp and that every file the page loads is available offline.

## Method notes
- NISAR `LATLON` browse PNGs are georeferenced by matching their valid-pixel extent to the CMR footprint extent, then reprojected row-by-row to Web-Mercator.
- In-browser change detection: box-filter de-speckling → relative radiometric normalisation (reduced-major-axis fit on iteratively selected pseudo-invariant pixels) → robust noise estimate (MAD) → CFAR threshold at the chosen confidence (90–99.9 %). Optional temporal baseline: per-pixel median of up to 4 earlier passes.
- **Calibrated dB kit:** the Change Lab generates a Python script (`earthaccess`, `h5py`, `pyproj`) that downloads the two full-resolution GCOV HDF5 products, crops the same box and computes calibrated γ⁰ change in dB (PNG + NumPy output).
- Full-resolution HDF5 files need a free NASA Earthdata login. NASA's data server does not accept cross-site credentials, so the app guides a one-time sign-in and generates download scripts.

## Data & credits
NASA/JPL & ISRO (NISAR), Alaska Satellite Facility DAAC, NASA CMR, NASA EONET, NASA GIBS, USGS, Esri, OpenStreetMap contributors. Not an official NASA or ISRO product.

## License

Copyright (c) 2026 Samuel Akosa Onyejekwe. All rights reserved.

Licensed under the [Common Public Attribution License 1.0 (CPAL-1.0)](LICENSE). You may use, study and adapt this project, but:

- **Credit is required in your app or website.** Anything built with this code, including a site that only runs it on a server, must prominently show **"Based on TerraWaltz by Samuel Akosa Onyejekwe"**, the copyright notice and a link to https://github.com/samuelakosaonyejekwe/terrawaltz in its user interface (see [NOTICE](NOTICE)).
- **Changes must stay open.** If you share or deploy a modified version, you must publish the source of your changes to these files under CPAL-1.0.

The version submitted to the NASA Space Apps Challenge 2026 is tagged [`space-apps-2026-submission`](https://github.com/samuelakosaonyejekwe/terrawaltz/tree/space-apps-2026-submission).

Bundled Leaflet (BSD-2) and qrcode-generator (MIT) keep their own licences. Data and imagery remain the property of their providers.
