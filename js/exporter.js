/**
 * exporter.js
 * Handles CORS-safe map tile switching, PNG snapshot downloads, tile pre-warming,
 * and broadcast-quality 1080p/2K 60fps MediaRecorder video export.
 */
(() => {
  'use strict';
  const TMS = (window.TMS = window.TMS || {});

  function ensureExportSafeStyle(state, setToast) {
    const { MAP_STYLES } = TMS.config;
    const cur = MAP_STYLES[state.mapStyle];
    if (cur && cur.exportSafe === false) {
      const replacement = state.mapStyle === 'googleSat' ? 'satClean' : 'satHybrid';
      state.mapStyle = replacement;
      document.getElementById('mapStyleSelect').value = replacement;
      document.getElementById('corsModeBadge').classList.remove('show');
      setToast('Switched to Export-Safe Esri Satellite HD for browser export.');
      return true;
    }
    return false;
  }

  async function exportSnapshotPNG(canvas, state, renderFrame, setToast) {
    if (ensureExportSafeStyle(state, setToast)) {
      renderFrame(performance.now(), 0.016);
      await new Promise((r) => setTimeout(r, 700));
      renderFrame(performance.now(), 0.016);
    }
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(state.title || 'travel-reel').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-frame.png`;
      a.click();
      setToast(`Saved ${canvas.width}×${canvas.height} PNG snapshot!`);
    } catch (_) {
      setToast('Could not capture PNG (map tile CORS restriction). Try Satellite Hybrid HD or Dark Neon.');
    }
  }

  async function prewarmTilesForExport(canvas, state, getActiveTrips, getTripTimelineWindows, onProgress) {
    const { MAP_STYLES, REVEAL_START } = TMS.config;
    const { clamp } = TMS.geo;
    const { listVisibleTiles, getTile } = TMS.tiles;
    const { computeTargetCamera } = TMS.renderer;

    const activeTrips = getActiveTrips();
    const wins = getTripTimelineWindows(activeTrips);
    const style = MAP_STYLES[state.mapStyle] || MAP_STYLES.satHybrid;
    const sampleCount = 32;
    const tileMap = new Map();

    for (let i = 0; i <= sampleCount; i++) {
      const p = i / sampleCount;
      const isRev = p >= REVEAL_START;
      const animP = isRev ? 1 : p / REVEAL_START;
      const revT = isRev ? (p - REVEAL_START) / (1 - REVEAL_START) : 0;
      let idx = Math.max(0, activeTrips.length - 1);
      let locT = 1;
      if (!isRev && activeTrips.length) {
        for (let j = 0; j < wins.length; j++) {
          if (animP <= wins[j].end || j === wins.length - 1) {
            idx = j;
            locT = clamp((animP - wins[j].start) / Math.max(1e-5, wins[j].end - wins[j].start), 0, 1);
            break;
          }
        }
      }
      const cam = computeTargetCamera(state, activeTrips, isRev, revT, idx, locT);
      for (const t of listVisibleTiles(cam, canvas.width, canvas.height, state.mapStyle, false)) {
        tileMap.set(`bg_${t.z}_${t.tx}_${t.ty}`, t);
      }
      if (style.overlayUrl) {
        for (const t of listVisibleTiles(cam, canvas.width, canvas.height, state.mapStyle, true)) {
          tileMap.set(`ov_${t.z}_${t.tx}_${t.ty}`, t);
        }
      }
    }

    const entries = [];
    for (const t of tileMap.values()) {
      const e = getTile(t.styleKey, t.z, t.tx, t.ty, t.isOverlay);
      if (e) entries.push(e);
    }

    const startTime = performance.now();
    const timeoutMs = 12000;
    while (performance.now() - startTime < timeoutMs) {
      if (state.cancelExport) return;
      const done = entries.filter((e) => e.status !== 'loading').length;
      onProgress(entries.length ? done / entries.length : 1);
      if (done >= entries.length) break;
      await new Promise((r) => setTimeout(r, 80));
    }
  }

  async function exportVideoReel(deps) {
    const { canvas, state, getActiveTrips, getTripTimelineWindows, renderFrame, updatePlaybackUI, setToast } = deps;
    const { clamp } = TMS.geo;

    if (state.isExporting) return;
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      setToast('Video recording is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    ensureExportSafeStyle(state, setToast);
    const activeTrips = getActiveTrips();
    if (!activeTrips.length) {
      setToast('Enable at least one trip before exporting.');
      return;
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.64002A',
      'video/mp4;codecs=avc1.640028',
      'video/mp4;codecs=avc1.4D4028',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const isMp4 = mimeType.includes('mp4');
    const bitrate = state.resolution >= 1440 ? 36_000_000 : state.resolution >= 1080 ? 24_000_000 : 12_000_000;
    const fps = state.exportFps || 60;

    const exportModal = document.getElementById('exportModal');
    const exportTitle = document.getElementById('exportModalTitle');
    const exportSub = document.getElementById('exportModalSub');
    const exportPct = document.getElementById('exportPct');
    const exportFill = document.getElementById('exportProgressFill');
    const exportCodecBadge = document.getElementById('exportCodecBadge');

    state.isExporting = true;
    state.cancelExport = false;
    const wasPlaying = state.playing;
    state.playing = false;

    exportModal.classList.add('show');
    exportTitle.textContent = 'Preparing High-Res Map Tiles';
    exportSub.textContent = `Pre-loading native ${canvas.width}×${canvas.height} map tiles along your travel routes so every exported frame is razor-sharp...`;
    exportPct.textContent = '0%';
    exportFill.style.width = '0%';
    exportCodecBadge.textContent = `${canvas.width}×${canvas.height} · ${fps}fps · ${isMp4 ? 'MP4' : 'WebM'} · ${Math.round(bitrate / 1e6)} Mbps`;

    // Stage 1: Pre-warm map tiles
    await prewarmTilesForExport(canvas, state, getActiveTrips, getTripTimelineWindows, (frac) => {
      const pct = Math.round(frac * 100);
      exportPct.textContent = `${pct}%`;
      exportFill.style.width = `${pct}%`;
    });

    if (state.cancelExport) {
      exportModal.classList.remove('show');
      state.isExporting = false;
      state.playing = wasPlaying;
      setToast('Export cancelled.');
      return;
    }

    // Stage 2: Capture smooth 60fps video from progress 0 -> 1
    const effectiveDurSec = state.durationSec / state.playbackSpeed;
    exportTitle.textContent = `Recording ${state.resolution >= 1440 ? '2K' : state.resolution >= 1080 ? '1080p Full HD' : '720p'} Video`;
    exportSub.textContent = `Capturing ${effectiveDurSec.toFixed(1)}s reel at ${canvas.width}×${canvas.height} (${fps} fps, ${Math.round(bitrate / 1e6)} Mbps). Keep this tab visible for smoothest output.`;
    exportPct.textContent = '0%';
    exportFill.style.width = '0%';

    state.progress = 0;
    state.snapCameraNextFrame = true;
    renderFrame(performance.now(), 1 / fps);

    const stream = canvas.captureStream(fps);
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType, videoBitsPerSecond: bitrate } : { videoBitsPerSecond: bitrate }
      );
    } catch (_) {
      recorder = new MediaRecorder(stream);
    }

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const recordingDone = new Promise((resolve) => {
      recorder.onstop = resolve;
    });

    recorder.start(250);
    const startPerf = performance.now();
    let prevPerf = startPerf;
    const totalMs = effectiveDurSec * 1000;

    await new Promise((resolve) => {
      function step(now) {
        if (state.cancelExport) {
          resolve();
          return;
        }
        const elapsed = now - startPerf;
        const dt = Math.min(0.05, Math.max(0.001, (now - prevPerf) / 1000));
        prevPerf = now;
        state.progress = clamp(elapsed / totalMs, 0, 1);

        renderFrame(now, dt);
        updatePlaybackUI();

        const pct = Math.round(state.progress * 100);
        exportPct.textContent = `${pct}%`;
        exportFill.style.width = `${pct}%`;

        if (elapsed < totalMs) {
          requestAnimationFrame(step);
        } else {
          resolve();
        }
      }
      requestAnimationFrame(step);
    });

    if (recorder.state !== 'inactive') recorder.stop();
    await recordingDone;
    stream.getTracks().forEach((t) => t.stop());

    exportModal.classList.remove('show');
    state.isExporting = false;
    state.playing = wasPlaying;
    updatePlaybackUI();

    if (state.cancelExport) {
      setToast('Export cancelled.');
      return;
    }

    const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
    const ext = isMp4 ? 'mp4' : 'webm';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(state.title || 'travel-reel').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${canvas.width}x${canvas.height}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setToast(`Exported ${(blob.size / (1024 * 1024)).toFixed(1)} MB ${ext.toUpperCase()} reel!`);
  }

  TMS.exporter = {
    ensureExportSafeStyle,
    exportSnapshotPNG,
    exportVideoReel
  };
})();
