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
Installable on Android, iPhone/iPad, Windows, macOS, Linux and ChromeOS (PWA). The app shell, viewed radar images, map tiles and query results are cached, so it opens and works in airplane mode. A pop-up announces new versions. A ZIP of the app can be downloaded from the Install page.

## No server
TerraWaltz is a static site. Every visitor's browser fetches data directly from NASA's public, CORS-enabled APIs (CMR, ASF browse imagery, EONET, GIBS) and USGS — so it stays fresh with no backend and no dependency on any one machine.

## Method notes
- NISAR `LATLON` browse PNGs are georeferenced by matching their valid-pixel extent to the CMR footprint extent, then reprojected row-by-row to Web-Mercator.
- In-browser change detection: box-filter de-speckling → relative radiometric normalisation (reduced-major-axis fit on iteratively selected pseudo-invariant pixels) → robust noise estimate (MAD) → CFAR threshold at the chosen confidence (90–99.9 %). Optional temporal baseline: per-pixel median of up to 4 earlier passes.
- **Calibrated dB kit:** the Change Lab generates a Python script (`earthaccess`, `h5py`, `pyproj`) that downloads the two full-resolution GCOV HDF5 products, crops the same box and computes calibrated γ⁰ change in dB (PNG + NumPy output).
- Full-resolution HDF5 files need a free NASA Earthdata login. NASA's data server does not accept cross-site credentials, so the app guides a one-time sign-in and generates download scripts.

## Data & credits
NASA/JPL & ISRO (NISAR), Alaska Satellite Facility DAAC, NASA CMR, NASA EONET, NASA GIBS, USGS, Esri, OpenStreetMap contributors. Not an official NASA or ISRO product.

MIT License.
