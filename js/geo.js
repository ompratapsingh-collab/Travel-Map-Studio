/**
 * geo.js
 * Math utilities, Haversine distance, Web Mercator projection,
 * spherical Great-Circle interpolation, track simplification, and camera framing.
 */
(() => {
  'use strict';
  const TMS = (window.TMS = window.TMS || {});

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

  function haversineKm(a, b) {
    const R = 6371;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180;
    const lat2 = (b.lat * Math.PI) / 180;
    const h =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function latLngToWorld(lat, lng) {
    const clampedLat = clamp(lat, -85.0511, 85.0511);
    const x = (lng + 180) / 360;
    const sinLat = Math.sin((clampedLat * Math.PI) / 180);
    const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
    return { x, y };
  }

  function worldToScreen(wx, wy, cam, W, H) {
    const scale = 256 * Math.pow(2, cam.zoom);
    let dx = wx - cam.wx;
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;
    return {
      x: dx * scale + W / 2,
      y: (wy - cam.wy) * scale + H / 2
    };
  }

  function screenToLatLng(sx, sy, cam, W, H) {
    const scale = 256 * Math.pow(2, cam.zoom);
    let wx = (sx - W / 2) / scale + cam.wx;
    wx = ((wx % 1) + 1) % 1;
    const wy = clamp((sy - H / 2) / scale + cam.wy, 0.0001, 0.9999);
    const lng = wx * 360 - 180;
    const n = Math.PI - 2 * Math.PI * wy;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lng };
  }

  // Spherical linear interpolation (slerp) for Great-Circle flight arcs
  function interpolateGreatCircle(a, b, steps) {
    const toRad = Math.PI / 180;
    const lat1 = a.lat * toRad, lng1 = a.lng * toRad;
    const lat2 = b.lat * toRad, lng2 = b.lng * toRad;
    const x1 = Math.cos(lat1) * Math.cos(lng1);
    const y1 = Math.cos(lat1) * Math.sin(lng1);
    const z1 = Math.sin(lat1);
    const x2 = Math.cos(lat2) * Math.cos(lng2);
    const y2 = Math.cos(lat2) * Math.sin(lng2);
    const z2 = Math.sin(lat2);
    const dot = clamp(x1 * x2 + y1 * y2 + z1 * z2, -1, 1);
    const omega = Math.acos(dot);
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      let x, y, z;
      if (omega < 1e-5) {
        x = lerp(x1, x2, f);
        y = lerp(y1, y2, f);
        z = lerp(z1, z2, f);
      } else {
        const sinO = Math.sin(omega);
        const s1 = Math.sin((1 - f) * omega) / sinO;
        const s2 = Math.sin(f * omega) / sinO;
        x = s1 * x1 + s2 * x2;
        y = s1 * y1 + s2 * y2;
        z = s1 * z1 + s2 * z2;
      }
      const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) / toRad;
      const lng = Math.atan2(y, x) / toRad;
      pts.push({ lat, lng });
    }
    return pts;
  }

  function simplifyPoints(pts, maxPts = 260) {
    if (pts.length <= maxPts) return pts;
    const step = Math.max(1, Math.floor(pts.length / maxPts));
    const reduced = [pts[0]];
    for (let i = step; i < pts.length - 1; i += step) {
      reduced.push(pts[i]);
    }
    reduced.push(pts[pts.length - 1]);
    return reduced;
  }

  function computeCameraForPoints(points, canvasW, canvasH, padTop = 0.17, padBottom = 0.2, padSide = 0.13) {
    if (!points || !points.length) return { wx: 0.72, wy: 0.42, zoom: 4.5 };
    const worlds = points.map((p) => latLngToWorld(p.lat, p.lng));

    // Handle antimeridian longitude wrapping by finding the widest longitudinal gap
    const xs = worlds.map((w) => w.x).sort((a, b) => a - b);
    let maxGap = 0, gapIdx = 0;
    for (let i = 0; i < xs.length; i++) {
      const next = i === xs.length - 1 ? xs[0] + 1 : xs[i + 1];
      const gap = next - xs[i];
      if (gap > maxGap) {
        maxGap = gap;
        gapIdx = i;
      }
    }
    const spanX = Math.max(0.0005, 1 - maxGap);
    let centerX = xs[(gapIdx + 1) % xs.length] + spanX / 2;
    centerX = ((centerX % 1) + 1) % 1;

    let minY = Infinity, maxY = -Infinity;
    for (const w of worlds) {
      if (w.y < minY) minY = w.y;
      if (w.y > maxY) maxY = w.y;
    }
    const spanY = Math.max(0.0005, maxY - minY);
    const centerY = (minY + maxY) / 2;

    const usableW = canvasW * (1 - 2 * padSide);
    const usableH = canvasH * (1 - padTop - padBottom);
    const zoomX = Math.log2(usableW / (256 * spanX));
    const zoomY = Math.log2(usableH / (256 * spanY));
    const zoom = clamp(Math.min(zoomX, zoomY), 1.8, 12.2);

    const scale = 256 * Math.pow(2, zoom);
    const verticalBiasPx = (padBottom - padTop) * canvasH * 0.42;
    return {
      wx: centerX,
      wy: clamp(centerY + verticalBiasPx / scale, 0.05, 0.95),
      zoom
    };
  }

  function findKnownCityName(lat, lng, maxDistKm = 48) {
    let best = null;
    let bestDist = maxDistKm;
    for (const c of TMS.config.KNOWN_CITIES) {
      const d = haversineKm({ lat, lng }, c);
      if (d < bestDist) {
        bestDist = d;
        best = c.name;
      }
    }
    return best;
  }

  function findCityByName(query) {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return (
      TMS.config.KNOWN_CITIES.find((c) => c.name.toLowerCase() === q) ||
      TMS.config.KNOWN_CITIES.find((c) => c.name.toLowerCase().startsWith(q))
    );
  }

  TMS.geo = {
    clamp,
    lerp,
    easeInOutCubic,
    easeOutCubic,
    easeInOutSine,
    haversineKm,
    latLngToWorld,
    worldToScreen,
    screenToLatLng,
    interpolateGreatCircle,
    simplifyPoints,
    computeCameraForPoints,
    findKnownCityName,
    findCityByName
  };
})();
