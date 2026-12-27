# Travel Map Studio (9:16 Reel Creator)

A zero-dependency, 100% client-side web studio that turns your **Google Maps Timeline** or GPS travel history into cinematic **9:16 vertical recap videos** (1080p / 2K at 60 fps) ready for Instagram Reels, YouTube Shorts, and TikTok.

> **Privacy First:** Everything runs locally in your browser using HTML5 Canvas and `MediaRecorder`. Your location data is never uploaded to any server.

---

## Features

- **Multi-Format Travel Parser**: Drag-and-drop Android `Timeline.json` (`semanticSegments`), legacy Google Takeout (`Records.json`, `Semantic Location History`), **GPX**, **KML**, or **GeoJSON**.
- **Automatic GPS Glitch Filtering**:
  - Stitches multi-hour trips across 2-hour `timelinePath` slices using binary search.
  - Filters out-and-back GPS bounce spikes and impossible speed teleports.
  - Repairs stale `activity.start` / `activity.end` coordinates from true GPS breadcrumbs so routes don't jump hundreds of kilometers and snap back.
- **Cinematic 9:16 Rendering**:
  - 9 map themes (Esri Satellite Hybrid/Clean HD, CARTO Dark Neon, Dark Minimal, Modern Voyager, Terrain Relief, OSM, plus Google Satellite/Hybrid preview mode with automatic CORS-safe switching on export).
  - Spherical **3D Great-Circle flight arcs** with dashed ground shadows, antimeridian wrapping, and animated directional vehicle icons.
  - **Live In-Video HUD**: Ticking calendar **Date counter (`DD MMM YYYY`)** with a 12-month progress strip, live **Total Distance odometer**, active trip pill, and an animated **Grand Reveal Summary Card**.
  - Screen-space collision-avoiding destination pins (auto-detected + click-on-map custom pins).
  - Preview-only **Safe Zone overlay** for Reels / Shorts / TikTok UI margins.
- **High-Quality Browser Export**:
  - Exports **1080 × 1920 Full HD** (24 Mbps) or **1440 × 2560 2K** (36 Mbps) at **60 fps** (MP4 H.264 High Profile where supported, otherwise VP9/VP8 WebM).
  - Pre-warms native HiDPI map tiles along the camera trajectory before recording starts.

---

## Quick Start

No build step or `npm install` required:

1. Clone or download this repository.
2. Open `index.html` directly in Chrome or Edge (or host it directly on **GitHub Pages**).
3. Drag and drop your `Timeline.json` (or try the built-in India / Global demo datasets).

### How to Export Your Google Maps Timeline (Android)
1. Open **Settings → Location → Location services → Timeline** on your Android device.
2. Tap **Export Timeline data** to save `Timeline.json`.
3. Drop `Timeline.json` into Travel Map Studio.

---

## Project Structure

```text
travel-map-studio/
├── index.html          # Studio layout, inspector controls, 9:16 preview stage & modal
├── css/
│   └── styles.css      # Dark studio theme, responsive layout & safe-zone overlays
└── js/
    ├── config.js       # Map themes, color palettes, city lookup & public demo datasets
    ├── geo.js          # Web Mercator projection, Haversine, Great-Circle slerp & camera framing
    ├── parser.js       # Multi-format parser (Timeline/Takeout/GPX/KML/GeoJSON) + GPS cleaner
    ├── tiles.js        # LRU slippy map tile cache, HiDPI zoom selection & graticule fallback
    ├── renderer.js     # 60fps Canvas renderer: routes, 3D arcs, markers, labels & Date/KM HUD
    ├── exporter.js     # PNG snapshots, tile pre-warmer & 1080p/2K 60fps MediaRecorder export
    └── app.js          # App state, trip grouping, hub clustering, UI wiring & main loop
```

---

## Development Note (AI-Assisted Disclosure)

This project was built using an **AI-assisted ("vibe-coded") workflow** to solve a real personal need—turning a large Google Maps Timeline export into a clean, smooth 9:16 recap reel without uploading personal location history to third-party servers. My focus throughout was defining the product experience, testing against real multi-year `Timeline.json` data, identifying real-world GPS corruption and rendering issues (such as 300–550 km stale activity endpoint jumps, tile CORS restrictions, pacing, and export resolution), and iterating on the architecture and fixes.

---

## License

[MIT](LICENSE)
