/**
 * tiles.js
 * Slippy map tile renderer with LRU caching (1,000 tiles), HiDPI sharp zoom
 * selection for 1080p/2K canvases, parent-tile fallback, and graticule grid.
 */
(() => {
  'use strict';
  const TMS = (window.TMS = window.TMS || {});

  const MAX_TILE_CACHE = 1000;
  const tileCache = new Map();
  let pendingTileCount = 0;

  function getSharpTileZoom(camZoom, width) {
    const { clamp } = TMS.geo;
    const hiDpiBoost = width >= 1440 ? 0.85 : width >= 1080 ? 0.45 : 0;
    return clamp(Math.ceil(camZoom + hiDpiBoost), 2, 16);
  }

  function getTile(styleKey, z, x, y, isOverlay = false) {
    const { MAP_STYLES } = TMS.config;
    const maxTile = 1 << z;
    const wrappedX = ((x % maxTile) + maxTile) % maxTile;
    if (y < 0 || y >= maxTile) return null;

    const style = MAP_STYLES[styleKey] || MAP_STYLES.satHybrid;
    const template = isOverlay ? style.overlayUrl : style.url;
    if (!template) return null;

    const key = `${styleKey}_${isOverlay ? 'ov' : 'bg'}_${z}_${wrappedX}_${y}`;
    const existing = tileCache.get(key);
    if (existing) {
      tileCache.delete(key);
      tileCache.set(key, existing);
      return existing;
    }

    if (tileCache.size >= MAX_TILE_CACHE) {
      const firstKey = tileCache.keys().next().value;
      tileCache.delete(firstKey);
    }

    const url = template.replace('{z}', z).replace('{x}', wrappedX).replace('{y}', y);
    const img = new Image();
    if (style.cors !== false) img.crossOrigin = 'anonymous';

    const entry = { img, status: 'loading', loadedAt: 0 };
    tileCache.set(key, entry);
    pendingTileCount++;

    img.onload = () => {
      entry.status = 'loaded';
      entry.loadedAt = performance.now();
      pendingTileCount = Math.max(0, pendingTileCount - 1);
    };
    img.onerror = () => {
      entry.status = 'error';
      pendingTileCount = Math.max(0, pendingTileCount - 1);
    };
    img.src = url;
    return entry;
  }

  function listVisibleTiles(cam, width, height, styleKey, isOverlay) {
    const z = getSharpTileZoom(cam.zoom, width);
    const scale = 256 * Math.pow(2, cam.zoom);
    const tileScale = Math.pow(2, z);
    const leftWorld = cam.wx - width / (2 * scale);
    const rightWorld = cam.wx + width / (2 * scale);
    const topWorld = cam.wy - height / (2 * scale);
    const bottomWorld = cam.wy + height / (2 * scale);

    const minTx = Math.floor(leftWorld * tileScale);
    const maxTx = Math.floor(rightWorld * tileScale);
    const minTy = Math.max(0, Math.floor(topWorld * tileScale));
    const maxTy = Math.min(tileScale - 1, Math.floor(bottomWorld * tileScale));

    const tiles = [];
    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        tiles.push({ z, tx, ty, styleKey, isOverlay });
      }
    }
    return tiles;
  }

  function drawTileLayer(ctx, cam, width, height, styleKey, isOverlay) {
    const z = getSharpTileZoom(cam.zoom, width);
    const scale = 256 * Math.pow(2, cam.zoom);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const tileScale = Math.pow(2, z);
    const tileSizePx = scale / tileScale;

    const leftWorld = cam.wx - width / (2 * scale);
    const rightWorld = cam.wx + width / (2 * scale);
    const topWorld = cam.wy - height / (2 * scale);
    const bottomWorld = cam.wy + height / (2 * scale);

    const minTx = Math.floor(leftWorld * tileScale);
    const maxTx = Math.floor(rightWorld * tileScale);
    const minTy = Math.max(0, Math.floor(topWorld * tileScale));
    const maxTy = Math.min(tileScale - 1, Math.floor(bottomWorld * tileScale));

    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        const screenX = (tx / tileScale - cam.wx) * scale + width / 2;
        const screenY = (ty / tileScale - cam.wy) * scale + height / 2;
        const entry = getTile(styleKey, z, tx, ty, isOverlay);

        if (entry && entry.status === 'loaded') {
          ctx.drawImage(entry.img, screenX, screenY, tileSizePx + 0.75, tileSizePx + 0.75);
        } else if (!isOverlay) {
          let drawnFallback = false;
          for (let pz = z - 1; pz >= 2; pz--) {
            const diff = z - pz;
            const ptx = Math.floor(tx / (1 << diff));
            const pty = Math.floor(ty / (1 << diff));
            const pEntry = getTile(styleKey, pz, ptx, pty, false);
            if (pEntry && pEntry.status === 'loaded') {
              const subCount = 1 << diff;
              const subX = ((tx % subCount) + subCount) % subCount;
              const subY = ((ty % subCount) + subCount) % subCount;
              const sw = pEntry.img.width / subCount;
              const sh = pEntry.img.height / subCount;
              ctx.drawImage(
                pEntry.img,
                subX * sw, subY * sh, sw, sh,
                screenX, screenY, tileSizePx + 0.75, tileSizePx + 0.75
              );
              drawnFallback = true;
              break;
            }
          }
          if (!drawnFallback && z > 3) {
            getTile(styleKey, z - 2, Math.floor(tx / 4), Math.floor(ty / 4), false);
          }
        }
      }
    }
  }

  function drawGraticuleFallback(ctx, cam, width, height, isLight) {
    const { latLngToWorld, worldToScreen } = TMS.geo;
    const scale = 256 * Math.pow(2, cam.zoom);
    const stepDeg = cam.zoom < 3.5 ? 15 : cam.zoom < 6 ? 5 : cam.zoom < 8.5 ? 2 : 0.5;
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let lng = -180; lng <= 180; lng += stepDeg) {
      const wx = (lng + 180) / 360;
      const sx = worldToScreen(wx, cam.wy, cam, width, height).x;
      if (sx >= -2 && sx <= width + 2) {
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, height);
      }
    }
    for (let lat = -75; lat <= 75; lat += stepDeg) {
      const wy = latLngToWorld(lat, 0).y;
      const sy = (wy - cam.wy) * scale + height / 2;
      if (sy >= -2 && sy <= height + 2) {
        ctx.moveTo(0, sy);
        ctx.lineTo(width, sy);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawSlippyMap(ctx, cam, width, height, styleKey, mapDim) {
    const { MAP_STYLES } = TMS.config;
    const style = MAP_STYLES[styleKey] || MAP_STYLES.satHybrid;
    ctx.fillStyle = style.bg;
    ctx.fillRect(0, 0, width, height);

    drawGraticuleFallback(ctx, cam, width, height, style.isLight);
    drawTileLayer(ctx, cam, width, height, styleKey, false);

    const dimAlpha = mapDim / 100;
    if (dimAlpha > 0) {
      ctx.save();
      ctx.fillStyle = style.isLight
        ? `rgba(15, 23, 42, ${(dimAlpha * 0.45).toFixed(3)})`
        : `rgba(5, 9, 18, ${dimAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    if (!style.isLight) {
      ctx.save();
      const vig = ctx.createRadialGradient(
        width / 2, height / 2, width * 0.24,
        width / 2, height / 2, height * 0.72
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(3, 6, 14, 0.46)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    if (style.overlayUrl) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      drawTileLayer(ctx, cam, width, height, styleKey, true);
      ctx.restore();
    }
  }

  TMS.tiles = {
    getSharpTileZoom,
    getTile,
    listVisibleTiles,
    drawSlippyMap,
    getPendingTileCount: () => pendingTileCount
  };
})();
