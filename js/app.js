/**
 * app.js
 * Application state, trip grouping, destination hub clustering, DOM bindings,
 * project save/load, main animation loop, and bootstrap.
 */
(() => {
  'use strict';
  const TMS = (window.TMS = window.TMS || {});
  const { CREATOR, REVEAL_START, PALETTES, MODE_COLORS, MAP_STYLES, MONTHS, KNOWN_CITIES, buildIndiaDemoTimeline, buildWorldDemoTimeline } = TMS.config;
  const { clamp, lerp, easeInOutSine, haversineKm, latLngToWorld, screenToLatLng, interpolateGreatCircle, simplifyPoints, computeCameraForPoints, findKnownCityName, findCityByName } = TMS.geo;
  const { parseLatLngString, normalizeActivityType, parseGoogleTimelineJSON, parseGPXOrKML } = TMS.parser;
  const { drawSlippyMap, getPendingTileCount } = TMS.tiles;
  const { drawTripPath, drawLeadingMarker, drawDestinationLabels, drawHUD, computeTargetCamera, updateCamera } = TMS.renderer;
  const { exportSnapshotPNG, exportVideoReel } = TMS.exporter;

  const canvas = document.getElementById('reelCanvas');
  const ctx = canvas.getContext('2d', { alpha: false });

  const state = {
    rawLegs: [],
    availableYears: [],
    selectedYear: '2026',
    unit: 'km',
    minDistKm: 15,
    groupGapHours: 2.5,
    paletteKey: 'neon',
    trips: [],
    destinations: [],
    showLabels: true,
    labelScale: 1.0,
    addPinMode: false,
    mapStyle: 'satHybrid',
    mapDim: 26,
    cameraMode: 'follow',
    hudStyle: 'glass',
    title: '2026 IN MOTION',
    subtitle: 'YEAR IN TRAVEL',
    revealCard: true,
    resolution: 1080,
    exportFps: 60,
    durationSec: 52,
    lineWidth: 4.5,
    markerStyle: 'vehicle',
    glow: true,
    dimPast: true,
    flightArcs: true,
    smartPacing: true,
    playing: true,
    playbackSpeed: 1.0,
    progress: 0,
    lastFrameTs: 0,
    isExporting: false,
    cancelExport: false,
    cam: { wx: 0.72, wy: 0.42, zoom: 4.5 },
    overviewCam: { wx: 0.72, wy: 0.42, zoom: 4.5 },
    snapCameraNextFrame: true
  };

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function setToast(msg, durationMs = 3200) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), durationMs);
  }

  function getActiveTrips() {
    return state.trips.filter((t) => t.enabled);
  }

  function formatDist(km, decimals = 0) {
    const val = state.unit === 'mi' ? km * 0.621371 : km;
    const unitLbl = state.unit === 'mi' ? 'mi' : 'km';
    return `${val.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals })} ${unitLbl}`;
  }

  function pickTripColor(idx, mode) {
    if (state.paletteKey === 'mode') return MODE_COLORS[mode] || '#38bdf8';
    const pal = PALETTES[state.paletteKey] || PALETTES.neon;
    return pal[idx % pal.length];
  }

  /*************************************************************************
   * TRIP GROUPING & TIMELINE WINDOWS
   *************************************************************************/
  function buildTripObject(legGroup, idx) {
    let combinedPts = [];
    for (const leg of legGroup.legs) {
      const pts = leg.points;
      if (!pts.length) continue;
      if (!combinedPts.length) {
        combinedPts.push(pts[0]);
      } else if (haversineKm(combinedPts[combinedPts.length - 1], pts[0]) > 220) {
        const arc = interpolateGreatCircle(combinedPts[combinedPts.length - 1], pts[0], 40);
        combinedPts.push(...arc.slice(1));
      }
      for (let i = 1; i < pts.length; i++) {
        const prev = combinedPts[combinedPts.length - 1];
        const curr = pts[i];
        const segD = haversineKm(prev, curr);
        if (segD > 180) {
          const steps = clamp(Math.ceil(segD / 45), 24, 72);
          const arc = interpolateGreatCircle(prev, curr, steps);
          combinedPts.push(...arc.slice(1));
        } else if (segD > 0.05) {
          combinedPts.push(curr);
        }
      }
    }

    let geoKm = 0;
    const cumDist = [0];
    for (let i = 1; i < combinedPts.length; i++) {
      geoKm += haversineKm(combinedPts[i - 1], combinedPts[i]);
      cumDist.push(geoKm);
    }

    let reportedKm = 0;
    const modeKm = {};
    for (const leg of legGroup.legs) {
      const legKm =
        leg.reportedDistKm > 0
          ? leg.reportedDistKm
          : leg.points.length >= 2
          ? haversineKm(leg.points[0], leg.points[leg.points.length - 1])
          : 0;
      reportedKm += legKm;
      const normM = normalizeActivityType(leg.rawType, legKm, Math.max(0.05, (leg.endTs - leg.startTs) / 3600000));
      modeKm[normM] = (modeKm[normM] || 0) + legKm;
    }

    let bestMode = legGroup.dominantType || 'IN_PASSENGER_VEHICLE';
    let bestModeKm = -1;
    for (const [m, km] of Object.entries(modeKm)) {
      if (km > bestModeKm) { bestModeKm = km; bestMode = m; }
    }

    const durHours = Math.max(0.05, (legGroup.endTs - legGroup.startTs) / 3600000);
    const mode = normalizeActivityType(bestMode, Math.max(geoKm, reportedKm), durHours);

    if (mode === 'FLYING' && combinedPts.length < 18) {
      const steps = clamp(Math.ceil(Math.max(geoKm, 50) / 40), 32, 80);
      combinedPts = interpolateGreatCircle(combinedPts[0], combinedPts[combinedPts.length - 1], steps);
      geoKm = 0;
      cumDist.length = 0;
      cumDist.push(0);
      for (let i = 1; i < combinedPts.length; i++) {
        geoKm += haversineKm(combinedPts[i - 1], combinedPts[i]);
        cumDist.push(geoKm);
      }
    } else if (combinedPts.length > 320) {
      combinedPts = simplifyPoints(combinedPts, 300);
      geoKm = 0;
      cumDist.length = 0;
      cumDist.push(0);
      for (let i = 1; i < combinedPts.length; i++) {
        geoKm += haversineKm(combinedPts[i - 1], combinedPts[i]);
        cumDist.push(geoKm);
      }
    }

    const displayKm = reportedKm > 0 ? reportedKm : geoKm;
    const worldPts = combinedPts.map((p) => latLngToWorld(p.lat, p.lng));
    const startName = findKnownCityName(combinedPts[0].lat, combinedPts[0].lng, 45) || 'Origin';
    const endName = findKnownCityName(combinedPts[combinedPts.length - 1].lat, combinedPts[combinedPts.length - 1].lng, 45) || 'Destination';
    const defaultName = startName === endName ? `${startName} Outing` : `${startName} → ${endName}`;

    return {
      id: `trip_${idx}_${legGroup.startTs}`,
      index: idx,
      name: legGroup.customName || defaultName,
      startName,
      endName,
      mode,
      startTs: legGroup.startTs,
      endTs: legGroup.endTs,
      geoKm,
      distanceKm: displayKm,
      points: combinedPts,
      worldPts,
      cumDist,
      color: legGroup.customColor || pickTripColor(idx, mode),
      enabled: true,
      cam: computeCameraForPoints(combinedPts, canvas.width, canvas.height)
    };
  }

  function rebuildTrips() {
    const yearLegs =
      state.selectedYear === 'ALL'
        ? state.rawLegs
        : state.rawLegs.filter((l) => String(l.year) === String(state.selectedYear));

    const sorted = [...yearLegs].sort((a, b) => a.startTs - b.startTs);
    const gapMs = state.groupGapHours * 3600 * 1000;
    const groups = [];

    for (const leg of sorted) {
      if (!leg.points || leg.points.length < 2) continue;
      const isFly = String(leg.rawType || '').toUpperCase().includes('FLY');
      const last = groups[groups.length - 1];
      const canMerge =
        last &&
        !leg.noMerge &&
        !last.noMerge &&
        !isFly &&
        !last.isFly &&
        leg.startTs - last.endTs <= gapMs;

      if (canMerge) {
        last.legs.push(leg);
        last.endTs = Math.max(last.endTs, leg.endTs);
      } else {
        groups.push({
          startTs: leg.startTs,
          endTs: leg.endTs,
          isFly,
          dominantType: leg.rawType || '',
          customName: leg.customName || '',
          customColor: leg.customColor || '',
          noMerge: Boolean(leg.noMerge),
          legs: [leg]
        });
      }
    }

    const built = [];
    for (const g of groups) {
      const trip = buildTripObject(g, built.length);
      if (trip.distanceKm >= state.minDistKm) built.push(trip);
    }

    state.trips = built;
    recomputeOverviewAndStats();
    extractDestinationsFromTrips();
    renderTripList();
    state.progress = 0;
    state.cam = { ...state.overviewCam };
    state.snapCameraNextFrame = true;
    renderTimelineTicks();
  }

  function recomputeOverviewAndStats() {
    const active = getActiveTrips();
    const allPts = [];
    let totalKm = 0;
    for (const t of active) {
      t.cam = computeCameraForPoints(t.points, canvas.width, canvas.height);
      allPts.push(...t.points);
      totalKm += t.distanceKm;
    }
    state.overviewCam = computeCameraForPoints(allPts, canvas.width, canvas.height, 0.16, 0.21, 0.11);

    document.getElementById('tripCountLabel').textContent = active.length;
    document.getElementById('statTrips').textContent = active.length;
    document.getElementById('statDist').textContent = formatDist(totalKm, 0);
    document.getElementById('statCities').textContent = state.destinations.filter((d) => d.enabled).length;
    renderTimelineTicks();
  }

  function getTripTimelineWindows(activeTrips) {
    if (!activeTrips.length) return [];
    const weights = activeTrips.map((t) => (state.smartPacing ? Math.pow(Math.max(15, t.distanceKm), 0.36) : 1));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    return activeTrips.map((t, i) => {
      const start = acc / sum;
      acc += weights[i];
      const end = acc / sum;
      return { start, end, weight: weights[i] / sum };
    });
  }

  function renderTimelineTicks() {
    const el = document.getElementById('tripTicks');
    el.innerHTML = '';
    const active = getActiveTrips();
    const wins = getTripTimelineWindows(active);
    wins.forEach((w, i) => {
      const tick = document.createElement('div');
      tick.className = 'trip-tick';
      tick.style.left = `${(w.start * REVEAL_START * 100).toFixed(2)}%`;
      tick.style.background = active[i].color;
      el.appendChild(tick);
    });
    const revTick = document.createElement('div');
    revTick.className = 'trip-tick';
    revTick.style.left = `${(REVEAL_START * 100).toFixed(2)}%`;
    revTick.style.background = '#ffffff';
    el.appendChild(revTick);
  }

  /*************************************************************************
   * DESTINATION HUBS & REVERSE GEOCODING
   *************************************************************************/
  async function reverseGeocodeDestination(dest) {
    try {
      const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${dest.lat.toFixed(4)}&longitude=${dest.lng.toFixed(4)}&localityLanguage=en`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      const name = data.city || data.locality || data.principalSubdivision;
      if (name && dest.autoNamed) {
        dest.name = name;
        dest.autoNamed = false;
        renderDestinationList();
      }
    } catch (_) {
      // Offline graceful fallback
    }
  }

  function extractDestinationsFromTrips() {
    const active = getActiveTrips();
    const manualPins = state.destinations.filter((d) => d.manual);
    const clusters = [];
    const wins = getTripTimelineWindows(active);

    const addCandidate = (pt, color, revealProg, weightBoost = 1) => {
      for (const c of clusters) {
        if (haversineKm(pt, c) < 48) {
          c.weight += weightBoost;
          c.revealProgress = Math.min(c.revealProgress, revealProg);
          return;
        }
      }
      clusters.push({ lat: pt.lat, lng: pt.lng, color, revealProgress: revealProg, weight: weightBoost });
    };

    active.forEach((trip, idx) => {
      if (!trip.points.length) return;
      const win = wins[idx] || { start: 0, end: 1 };
      const boost = trip.distanceKm >= 80 ? 2 : 1;
      addCandidate(trip.points[0], trip.color, win.start, boost);
      addCandidate(trip.points[trip.points.length - 1], trip.color, lerp(win.start, win.end, 0.92), boost);
    });

    const topClusters = clusters
      .sort((a, b) => b.weight - a.weight || a.revealProgress - b.revealProgress)
      .slice(0, 8)
      .sort((a, b) => a.revealProgress - b.revealProgress);

    const autoDests = topClusters.map((c, i) => {
      const known = findKnownCityName(c.lat, c.lng, 48);
      const dest = {
        id: `auto_${i}_${Math.round(c.lat * 100)}_${Math.round(c.lng * 100)}`,
        name: known || `Stop ${i + 1}`,
        autoNamed: !known,
        lat: c.lat,
        lng: c.lng,
        color: c.color,
        enabled: true,
        revealProgress: c.revealProgress,
        manual: false
      };
      if (!known) reverseGeocodeDestination(dest);
      return dest;
    });

    state.destinations = [...autoDests, ...manualPins];
    renderDestinationList();
    document.getElementById('statCities').textContent = state.destinations.filter((d) => d.enabled).length;
  }

  /*************************************************************************
   * SIDEBAR LIST RENDERING
   *************************************************************************/
  function renderDestinationList() {
    const container = document.getElementById('destinationList');
    const enabledCount = state.destinations.filter((d) => d.enabled).length;
    document.getElementById('labelCountBadge').textContent = enabledCount;
    document.getElementById('statCities').textContent = enabledCount;
    container.innerHTML = '';

    if (!state.destinations.length) {
      container.innerHTML = `<div class="card" style="text-align:center;color:var(--text-muted);font-size:11.5px;">No pins yet. Click <b>+ Add Pin</b> or <b>Auto-Detect</b>.</div>`;
      return;
    }

    for (const dest of state.destinations) {
      const row = document.createElement('div');
      row.className = 'dest-row';
      row.innerHTML = `
        <input type="checkbox" ${dest.enabled ? 'checked' : ''} class="dest-toggle row-checkbox" data-id="${dest.id}" />
        <input type="color" value="${dest.color}" class="color-swatch dest-color" data-id="${dest.id}" title="Pin color" />
        <input type="text" value="${escapeHtml(dest.name)}" class="trip-name-input dest-name" data-id="${dest.id}" />
        <span style="font-family:var(--font-mono);font-size:9.5px;color:var(--text-muted);">${dest.manual ? 'PIN' : 'AUTO'}</span>
        <button type="button" class="btn btn-sm dest-del" data-id="${dest.id}" style="padding:2px 6px;color:var(--text-muted);" title="Remove pin">&times;</button>
      `;
      container.appendChild(row);
    }

    container.querySelectorAll('.dest-toggle').forEach((el) => {
      el.addEventListener('change', (e) => {
        const d = state.destinations.find((x) => x.id === e.target.dataset.id);
        if (d) {
          d.enabled = e.target.checked;
          const cnt = state.destinations.filter((x) => x.enabled).length;
          document.getElementById('labelCountBadge').textContent = cnt;
          document.getElementById('statCities').textContent = cnt;
        }
      });
    });

    container.querySelectorAll('.dest-color').forEach((el) => {
      el.addEventListener('input', (e) => {
        const d = state.destinations.find((x) => x.id === e.target.dataset.id);
        if (d) d.color = e.target.value;
      });
    });

    container.querySelectorAll('.dest-name').forEach((el) => {
      el.addEventListener('input', (e) => {
        const d = state.destinations.find((x) => x.id === e.target.dataset.id);
        if (d) {
          d.name = e.target.value;
          d.autoNamed = false;
        }
      });
    });

    container.querySelectorAll('.dest-del').forEach((el) => {
      el.addEventListener('click', (e) => {
        state.destinations = state.destinations.filter((x) => x.id !== e.target.dataset.id);
        renderDestinationList();
      });
    });
  }

  function renderTripList() {
    const container = document.getElementById('tripList');
    container.innerHTML = '';

    if (!state.trips.length) {
      container.innerHTML = `<div class="card" style="text-align:center;color:var(--text-muted);font-size:11.5px;">No trips match the current year &amp; min-distance filter.</div>`;
      return;
    }

    for (const trip of state.trips) {
      const dt = new Date(trip.startTs);
      const dateStr = `${MONTHS[dt.getMonth()]} ${dt.getDate()}`;
      const row = document.createElement('div');
      row.className = `trip-row${trip.enabled ? '' : ' is-disabled'}`;
      row.dataset.tripId = trip.id;
      row.innerHTML = `
        <input type="checkbox" ${trip.enabled ? 'checked' : ''} class="trip-toggle row-checkbox" data-id="${trip.id}" />
        <input type="color" value="${trip.color}" class="color-swatch trip-color" data-id="${trip.id}" title="Route color" />
        <div class="trip-meta">
          <input type="text" value="${escapeHtml(trip.name)}" class="trip-name-input trip-name" data-id="${trip.id}" />
          <div class="trip-sub">
            <span>${dateStr}</span>
            <span>·</span>
            <span style="font-family:var(--font-mono);color:#cbd5e1;">${formatDist(trip.distanceKm, 0)}</span>
            <select class="mode-select trip-mode" data-id="${trip.id}">
              <option value="FLYING" ${trip.mode === 'FLYING' ? 'selected' : ''}>✈ Flight</option>
              <option value="IN_TRAIN" ${trip.mode === 'IN_TRAIN' ? 'selected' : ''}>🚆 Train</option>
              <option value="IN_PASSENGER_VEHICLE" ${trip.mode === 'IN_PASSENGER_VEHICLE' ? 'selected' : ''}>🚗 Drive</option>
              <option value="IN_FERRY" ${trip.mode === 'IN_FERRY' ? 'selected' : ''}>⛴ Ferry</option>
              <option value="CYCLING" ${trip.mode === 'CYCLING' ? 'selected' : ''}>🚴 Cycle</option>
              <option value="WALKING" ${trip.mode === 'WALKING' ? 'selected' : ''}>🥾 Walk</option>
            </select>
          </div>
        </div>
        <button type="button" class="btn btn-sm trip-jump" data-id="${trip.id}" title="Jump playhead to this trip" style="padding:4px 7px;">▶</button>
      `;
      container.appendChild(row);
    }

    container.querySelectorAll('.trip-toggle').forEach((el) => {
      el.addEventListener('change', (e) => {
        const t = state.trips.find((x) => x.id === e.target.dataset.id);
        if (t) {
          t.enabled = e.target.checked;
          e.target.closest('.trip-row').classList.toggle('is-disabled', !t.enabled);
          recomputeOverviewAndStats();
        }
      });
    });

    container.querySelectorAll('.trip-color').forEach((el) => {
      el.addEventListener('input', (e) => {
        const t = state.trips.find((x) => x.id === e.target.dataset.id);
        if (t) {
          t.color = e.target.value;
          renderTimelineTicks();
        }
      });
    });

    container.querySelectorAll('.trip-name').forEach((el) => {
      el.addEventListener('input', (e) => {
        const t = state.trips.find((x) => x.id === e.target.dataset.id);
        if (t) t.name = e.target.value;
      });
    });

    container.querySelectorAll('.trip-mode').forEach((el) => {
      el.addEventListener('change', (e) => {
        const t = state.trips.find((x) => x.id === e.target.dataset.id);
        if (t) {
          t.mode = e.target.value;
          if (state.paletteKey === 'mode') {
            t.color = pickTripColor(t.index, t.mode);
            renderTripList();
          }
        }
      });
    });

    container.querySelectorAll('.trip-jump').forEach((el) => {
      el.addEventListener('click', (e) => {
        const active = getActiveTrips();
        const idx = active.findIndex((x) => x.id === e.target.dataset.id);
        if (idx < 0) return;
        const wins = getTripTimelineWindows(active);
        state.progress = wins[idx].start * REVEAL_START + 0.002;
        state.snapCameraNextFrame = true;
        state.playing = true;
        updatePlaybackUI();
      });
    });
  }

  /*************************************************************************
   * MAIN RENDER LOOP & PLAYBACK UI
   *************************************************************************/
  let lastActiveRowId = null;

  function renderFrame(nowTs, dtSec) {
    const activeTrips = getActiveTrips();
    const isReveal = state.progress >= REVEAL_START;
    const animProgress = isReveal ? 1 : clamp(state.progress / REVEAL_START, 0, 1);
    const revealT = isReveal ? clamp((state.progress - REVEAL_START) / (1 - REVEAL_START), 0, 1) : 0;

    const wins = getTripTimelineWindows(activeTrips);
    let currentTripIdx = Math.max(0, activeTrips.length - 1);
    let localTripT = 1;

    if (!isReveal && activeTrips.length) {
      for (let i = 0; i < wins.length; i++) {
        if (animProgress <= wins[i].end || i === wins.length - 1) {
          currentTripIdx = i;
          const rawLocal = (animProgress - wins[i].start) / Math.max(1e-5, wins[i].end - wins[i].start);
          localTripT = clamp(0.18 * rawLocal + 0.82 * easeInOutSine(clamp(rawLocal, 0, 1)), 0, 1);
          break;
        }
      }
    }

    const activeId = !isReveal && activeTrips[currentTripIdx] ? activeTrips[currentTripIdx].id : null;
    if (activeId !== lastActiveRowId) {
      lastActiveRowId = activeId;
      document.querySelectorAll('.trip-row').forEach((row) => {
        row.classList.toggle('is-active', row.dataset.tripId === activeId);
      });
    }

    const targetCam = computeTargetCamera(state, activeTrips, isReveal, revealT, currentTripIdx, localTripT);
    updateCamera(state, targetCam, dtSec);
    drawSlippyMap(ctx, state.cam, canvas.width, canvas.height, state.mapStyle, state.mapDim);

    let liveKm = 0;
    let leadingHead = null;
    let currentDate = null;

    activeTrips.forEach((trip, idx) => {
      if (isReveal) {
        drawTripPath(ctx, canvas, state, trip, 1, false, true);
        liveKm += trip.distanceKm;
        currentDate = new Date(trip.endTs);
      } else if (idx < currentTripIdx) {
        drawTripPath(ctx, canvas, state, trip, 1, false, false);
        liveKm += trip.distanceKm;
      } else if (idx === currentTripIdx) {
        leadingHead = drawTripPath(ctx, canvas, state, trip, localTripT, true, false);
        liveKm += trip.distanceKm * localTripT;
        currentDate = new Date(lerp(trip.startTs, trip.endTs, localTripT));
      }
    });

    drawDestinationLabels(ctx, canvas, state, animProgress, isReveal, nowTs);
    if (leadingHead && !isReveal) drawLeadingMarker(ctx, canvas, state, leadingHead, nowTs);
    drawHUD(ctx, canvas, state, formatDist, activeTrips, currentTripIdx, liveKm, currentDate, isReveal, revealT);

    document.getElementById('tileLoadPill').classList.toggle('hidden', getPendingTileCount() === 0);
  }

  function updatePlaybackUI() {
    const scrubber = document.getElementById('scrubber');
    scrubber.value = Math.round(state.progress * 1000);
    const effDur = state.durationSec / state.playbackSpeed;
    const curSec = (state.progress * effDur).toFixed(1);
    document.getElementById('timecode').textContent = `${curSec.padStart(4, '0')}s / ${effDur.toFixed(1)}s`;
    document.getElementById('pauseIcon').classList.toggle('hidden', !state.playing);
    document.getElementById('playIcon').classList.toggle('hidden', state.playing);
    document.getElementById('liveDot').classList.toggle('paused', !state.playing);

    const resLabel = state.resolution >= 1440 ? '2K QHD' : state.resolution >= 1080 ? '1080p Full HD' : '720p HD';
    document.getElementById('liveStatusText').textContent = `${state.playing ? 'Playing' : 'Paused'} · ${resLabel}`;
    const btnLbl = document.getElementById('exportBtnLabel');
    if (btnLbl) {
      btnLbl.textContent = state.resolution >= 1440 ? 'Export 2K Video' : state.resolution >= 1080 ? 'Export 1080p Video' : 'Export 720p Video';
    }
  }

  function mainLoop(nowTs) {
    if (!state.lastFrameTs) state.lastFrameTs = nowTs;
    const dtSec = Math.min(0.05, Math.max(0.001, (nowTs - state.lastFrameTs) / 1000));
    state.lastFrameTs = nowTs;

    if (!state.isExporting) {
      if (state.playing) {
        state.progress += (dtSec * state.playbackSpeed) / state.durationSec;
        if (state.progress >= 1) {
          state.progress = 0;
          state.snapCameraNextFrame = true;
        }
        updatePlaybackUI();
      }
      renderFrame(nowTs, dtSec);
    }

    requestAnimationFrame(mainLoop);
  }

  /*************************************************************************
   * DATA IMPORT, PROJECT SAVE/LOAD & UI WIRING
   *************************************************************************/
  function loadLegsIntoStudio(legs, sourceLabel) {
    state.rawLegs = legs;
    const years = [...new Set(legs.map((l) => l.year).filter((y) => y >= 1990 && y <= 2100))].sort((a, b) => b - a);
    state.availableYears = years;

    const yearSelect = document.getElementById('yearSelect');
    yearSelect.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL';
    allOpt.textContent = 'All Years';
    yearSelect.appendChild(allOpt);
    for (const y of years) {
      const opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = String(y);
      yearSelect.appendChild(opt);
    }

    const statusEl = document.getElementById('parserStatus');
    if (years.includes(2026)) {
      state.selectedYear = '2026';
      statusEl.classList.remove('show');
    } else if (years.length) {
      state.selectedYear = String(years[0]);
      statusEl.textContent = `Loaded ${legs.length} segments. Showing latest year (${years[0]}) — switch to "All Years" anytime.`;
      statusEl.classList.add('show');
    } else {
      state.selectedYear = 'ALL';
    }

    yearSelect.value = state.selectedYear;
    state.title = state.selectedYear === 'ALL' ? 'MY TRAVELS' : `${state.selectedYear} IN MOTION`;
    document.getElementById('titleInput').value = state.title;
    document.getElementById('dataSourceBadge').textContent = sourceLabel;

    rebuildTrips();
    updatePlaybackUI();
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let allLegs = [];
    for (const file of files) {
      const text = await file.text();
      try {
        if (file.name.toLowerCase().endsWith('.gpx') || file.name.toLowerCase().endsWith('.kml')) {
          allLegs.push(...parseGPXOrKML(text, file.name));
        } else {
          const parsed = JSON.parse(text);
          allLegs.push(...parseGoogleTimelineJSON(parsed));
        }
      } catch (err) {
        console.error(err);
        setToast(`Could not parse ${file.name}: ${err.message}`);
      }
    }

    if (!allLegs.length) {
      setToast('No travel routes found in the uploaded file(s). Try Timeline.json, Records.json, GPX, KML, or GeoJSON.');
      return;
    }

    const label = files.length === 1 ? files[0].name.slice(0, 22) : `${files.length} files`;
    loadLegsIntoStudio(allLegs, label);
    setToast(`Imported ${allLegs.length} travel segments from ${label}!`);
  }

  function syncControlsFromState() {
    document.getElementById('unitSelect').value = state.unit;
    document.getElementById('minDistSlider').value = state.minDistKm;
    document.getElementById('minDistVal').textContent = `${state.minDistKm} km`;
    document.getElementById('gapHoursSlider').value = state.groupGapHours;
    document.getElementById('gapHoursVal').textContent = `${state.groupGapHours} hrs`;
    document.getElementById('mapStyleSelect').value = state.mapStyle;
    document.getElementById('mapDimSlider').value = state.mapDim;
    document.getElementById('mapDimVal').textContent = `${state.mapDim}%`;
    document.getElementById('cameraModeSelect').value = state.cameraMode;
    document.getElementById('hudStyleSelect').value = state.hudStyle;
    document.getElementById('titleInput').value = state.title;
    document.getElementById('subtitleInput').value = state.subtitle;
    document.getElementById('revealCardToggle').checked = state.revealCard;
    document.getElementById('resSelect').value = String(state.resolution);
    document.getElementById('fpsSelect').value = String(state.exportFps || 60);
    document.getElementById('durationSlider').value = state.durationSec;
    document.getElementById('durationVal').textContent = `${state.durationSec}s`;
    document.getElementById('lineWidthSlider').value = state.lineWidth;
    document.getElementById('lineWidthVal').textContent = `${state.lineWidth.toFixed(1)}px`;
    document.getElementById('markerStyleSelect').value = state.markerStyle;
    document.getElementById('glowToggle').checked = state.glow;
    document.getElementById('dimToggle').checked = state.dimPast;
    document.getElementById('flightArcToggle').checked = state.flightArcs;
    document.getElementById('smartPacingToggle').checked = state.smartPacing;
    document.getElementById('showLabelsToggle').checked = state.showLabels;
    document.getElementById('labelSizeSlider').value = state.labelScale;
    document.getElementById('labelSizeVal').textContent = `${state.labelScale.toFixed(2)}x`;
    canvas.width = state.resolution;
    canvas.height = Math.round((state.resolution * 16) / 9);
  }

  // City Autocomplete Datalist
  const datalist = document.getElementById('cityDatalist');
  KNOWN_CITIES.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.name;
    datalist.appendChild(opt);
  });

  // Tab Navigation
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`pane-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // File Dropzone
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click(); });
  fileInput.addEventListener('change', (e) => handleFiles(e.target.files));
  ['dragenter', 'dragover'].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); });
  });
  dropzone.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));

  // Sample Demo Presets
  document.getElementById('demoIndiaBtn').addEventListener('click', () => {
    state.destinations = [];
    state.subtitle = 'YEAR IN TRAVEL';
    document.getElementById('subtitleInput').value = state.subtitle;
    loadLegsIntoStudio(parseGoogleTimelineJSON(buildIndiaDemoTimeline()), 'Demo: India 2026');
    setToast('Loaded India Highlights Demo — drop your own Timeline.json anytime!');
  });

  document.getElementById('demoWorldBtn').addEventListener('click', () => {
    state.destinations = [];
    state.subtitle = 'GLOBAL HIGHLIGHTS';
    document.getElementById('subtitleInput').value = state.subtitle;
    loadLegsIntoStudio(parseGoogleTimelineJSON(buildWorldDemoTimeline()), 'Demo: World 2026');
    setToast('Loaded Global 2026 Flights Demo.');
  });

  // Custom Route Builder
  document.getElementById('addCustomRouteBtn').addEventListener('click', () => {
    const fromVal = document.getElementById('customFrom').value.trim();
    const toVal = document.getElementById('customTo').value.trim();
    const mode = document.getElementById('customMode').value;
    const dateStr = document.getElementById('customDate').value || '2026-10-15';

    const fromCity = findCityByName(fromVal) || parseLatLngString(fromVal);
    const toCity = findCityByName(toVal) || parseLatLngString(toVal);

    if (!fromCity || !toCity) {
      setToast('Pick cities from the list (e.g. New Delhi, Goa, Tokyo) or enter "lat, lng".');
      return;
    }

    const startTs = Date.parse(`${dateStr}T09:00:00Z`);
    const newLeg = {
      startTs,
      endTs: startTs + 3 * 3600000,
      year: new Date(startTs).getFullYear(),
      rawType: mode,
      noMerge: true,
      customName: `${fromCity.name || fromVal} → ${toCity.name || toVal}`,
      points: [{ lat: fromCity.lat, lng: fromCity.lng }, { lat: toCity.lat, lng: toCity.lng }]
    };

    state.rawLegs.push(newLeg);
    if (state.selectedYear !== 'ALL' && String(newLeg.year) !== String(state.selectedYear)) {
      state.selectedYear = 'ALL';
      document.getElementById('yearSelect').value = 'ALL';
    }
    rebuildTrips();
    document.getElementById('customFrom').value = '';
    document.getElementById('customTo').value = '';
    setToast(`Added route: ${newLeg.customName}`);
  });

  // Filters
  document.getElementById('yearSelect').addEventListener('change', (e) => {
    state.selectedYear = e.target.value;
    state.title = state.selectedYear === 'ALL' ? 'MY TRAVELS' : `${state.selectedYear} IN MOTION`;
    document.getElementById('titleInput').value = state.title;
    rebuildTrips();
  });

  document.getElementById('unitSelect').addEventListener('change', (e) => {
    state.unit = e.target.value;
    recomputeOverviewAndStats();
    renderTripList();
  });

  document.getElementById('minDistSlider').addEventListener('input', (e) => {
    state.minDistKm = Number(e.target.value);
    document.getElementById('minDistVal').textContent = `${state.minDistKm} km`;
    rebuildTrips();
  });

  document.getElementById('gapHoursSlider').addEventListener('input', (e) => {
    state.groupGapHours = Number(e.target.value);
    document.getElementById('gapHoursVal').textContent = `${state.groupGapHours} hrs`;
    rebuildTrips();
  });

  // Map & Visual Style
  document.getElementById('mapStyleSelect').addEventListener('change', (e) => {
    state.mapStyle = e.target.value;
    const style = MAP_STYLES[state.mapStyle];
    document.getElementById('corsModeBadge').classList.toggle('show', style.exportSafe === false);
  });

  document.getElementById('cameraModeSelect').addEventListener('change', (e) => {
    state.cameraMode = e.target.value;
    state.snapCameraNextFrame = true;
  });

  document.getElementById('mapDimSlider').addEventListener('input', (e) => {
    state.mapDim = Number(e.target.value);
    document.getElementById('mapDimVal').textContent = `${state.mapDim}%`;
  });

  document.querySelectorAll('.palette-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.palette-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.paletteKey = btn.dataset.palette;
      state.trips.forEach((t, i) => { t.color = pickTripColor(i, t.mode); });
      state.destinations.forEach((d, i) => { if (!d.manual) d.color = pickTripColor(i, 'FLYING'); });
      renderTripList();
      renderDestinationList();
      renderTimelineTicks();
    });
  });

  document.getElementById('durationSlider').addEventListener('input', (e) => {
    state.durationSec = Number(e.target.value);
    document.getElementById('durationVal').textContent = `${state.durationSec}s`;
    document.querySelectorAll('.dur-preset').forEach((b) => b.classList.toggle('active', Number(b.dataset.dur) === state.durationSec));
    updatePlaybackUI();
  });

  document.querySelectorAll('.dur-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = Number(btn.dataset.dur);
      state.durationSec = d;
      document.getElementById('durationSlider').value = d;
      document.getElementById('durationVal').textContent = `${d}s`;
      document.querySelectorAll('.dur-preset').forEach((b) => b.classList.toggle('active', b === btn));
      updatePlaybackUI();
    });
  });

  document.getElementById('lineWidthSlider').addEventListener('input', (e) => {
    state.lineWidth = Number(e.target.value);
    document.getElementById('lineWidthVal').textContent = `${state.lineWidth.toFixed(1)}px`;
  });

  document.getElementById('markerStyleSelect').addEventListener('change', (e) => { state.markerStyle = e.target.value; });
  document.getElementById('glowToggle').addEventListener('change', (e) => { state.glow = e.target.checked; });
  document.getElementById('dimToggle').addEventListener('change', (e) => { state.dimPast = e.target.checked; });
  document.getElementById('flightArcToggle').addEventListener('change', (e) => { state.flightArcs = e.target.checked; });
  document.getElementById('smartPacingToggle').addEventListener('change', (e) => {
    state.smartPacing = e.target.checked;
    renderTimelineTicks();
  });

  document.getElementById('hudStyleSelect').addEventListener('change', (e) => { state.hudStyle = e.target.value; });
  document.getElementById('titleInput').addEventListener('input', (e) => { state.title = e.target.value; });
  document.getElementById('subtitleInput').addEventListener('input', (e) => { state.subtitle = e.target.value; });
  document.getElementById('revealCardToggle').addEventListener('change', (e) => { state.revealCard = e.target.checked; });

  document.getElementById('resSelect').addEventListener('change', (e) => {
    const w = Number(e.target.value);
    state.resolution = w;
    canvas.width = w;
    canvas.height = Math.round((w * 16) / 9);
    recomputeOverviewAndStats();
    state.snapCameraNextFrame = true;
    updatePlaybackUI();
    setToast(`Export resolution set to ${canvas.width} × ${canvas.height}`);
  });

  document.getElementById('fpsSelect').addEventListener('change', (e) => {
    state.exportFps = Number(e.target.value) || 60;
    setToast(`Export frame rate set to ${state.exportFps} fps`);
  });

  // Destination Pins
  document.getElementById('showLabelsToggle').addEventListener('change', (e) => { state.showLabels = e.target.checked; });
  document.getElementById('labelSizeSlider').addEventListener('input', (e) => {
    state.labelScale = Number(e.target.value);
    document.getElementById('labelSizeVal').textContent = `${state.labelScale.toFixed(2)}x`;
  });

  document.getElementById('autoDetectPinsBtn').addEventListener('click', () => {
    extractDestinationsFromTrips();
    setToast(`Detected ${state.destinations.length} destination hubs.`);
  });

  const addPinPanel = document.getElementById('addPinPanel');
  const pinBanner = document.getElementById('pinBanner');
  function setAddPinMode(active) {
    state.addPinMode = active;
    addPinPanel.classList.toggle('hidden', !active);
    pinBanner.classList.toggle('show', active);
    canvas.classList.toggle('pin-mode', active);
  }

  document.getElementById('addPinModeBtn').addEventListener('click', () => setAddPinMode(!state.addPinMode));
  document.getElementById('closeAddPinBtn').addEventListener('click', () => setAddPinMode(false));

  document.getElementById('newPinName').addEventListener('change', (e) => {
    const city = findCityByName(e.target.value);
    if (city) {
      document.getElementById('newPinLat').value = city.lat.toFixed(4);
      document.getElementById('newPinLng').value = city.lng.toFixed(4);
    }
  });

  document.getElementById('saveNewPinBtn').addEventListener('click', () => {
    const name = document.getElementById('newPinName').value.trim();
    const lat = parseFloat(document.getElementById('newPinLat').value);
    const lng = parseFloat(document.getElementById('newPinLng').value);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setToast('Enter a destination name and valid lat/lng (or click on the map).');
      return;
    }
    const pal = PALETTES[state.paletteKey] || PALETTES.neon;
    state.destinations.push({
      id: `manual_${Date.now()}`,
      name,
      lat,
      lng,
      color: pal[state.destinations.length % pal.length],
      enabled: true,
      revealProgress: 0,
      manual: true
    });
    renderDestinationList();
    document.getElementById('newPinName').value = '';
    document.getElementById('newPinLat').value = '';
    document.getElementById('newPinLng').value = '';
    setAddPinMode(false);
    setToast(`Added destination pin: ${name}`);
  });

  canvas.addEventListener('click', (e) => {
    if (state.isExporting) return;
    if (state.addPinMode) {
      const rect = canvas.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
      const { lat, lng } = screenToLatLng(sx, sy, state.cam, canvas.width, canvas.height);
      document.getElementById('newPinLat').value = lat.toFixed(4);
      document.getElementById('newPinLng').value = lng.toFixed(4);
      const nameInput = document.getElementById('newPinName');
      if (!nameInput.value.trim()) nameInput.value = findKnownCityName(lat, lng) || 'Custom Pin';
      nameInput.focus();
      setToast(`Picked ${lat.toFixed(3)}, ${lng.toFixed(3)} — click Add Pin to save.`);
    } else {
      state.playing = !state.playing;
      updatePlaybackUI();
    }
  });

  // Bulk Trip Actions
  document.getElementById('enableAllTripsBtn').addEventListener('click', () => {
    state.trips.forEach((t) => (t.enabled = true));
    renderTripList();
    recomputeOverviewAndStats();
  });

  document.getElementById('disableAllTripsBtn').addEventListener('click', () => {
    state.trips.forEach((t) => (t.enabled = false));
    renderTripList();
    recomputeOverviewAndStats();
  });

  document.getElementById('recolorTripsBtn').addEventListener('click', () => {
    state.trips.forEach((t, i) => (t.color = pickTripColor(i, t.mode)));
    renderTripList();
    renderTimelineTicks();
  });

  // Transport Bar
  document.getElementById('playPauseBtn').addEventListener('click', () => {
    state.playing = !state.playing;
    updatePlaybackUI();
  });

  document.getElementById('restartBtn').addEventListener('click', () => {
    state.progress = 0;
    state.snapCameraNextFrame = true;
    state.playing = true;
    updatePlaybackUI();
  });

  document.getElementById('scrubber').addEventListener('input', (e) => {
    state.progress = Number(e.target.value) / 1000;
    state.snapCameraNextFrame = true;
    updatePlaybackUI();
  });

  // Safe Zones, Playback Speed & Shortcuts
  const safeZoneBtn = document.getElementById('safeZoneBtn');
  const safeZoneOverlay = document.getElementById('safeZoneOverlay');
  safeZoneBtn.addEventListener('click', () => {
    const show = !safeZoneOverlay.classList.contains('show');
    safeZoneOverlay.classList.toggle('show', show);
    safeZoneBtn.classList.toggle('btn-accent-soft', show);
  });

  const SPEEDS = [0.25, 0.5, 0.75, 1.0, 1.5, 2.0];
  document.getElementById('speedBtn').addEventListener('click', (e) => {
    const nextIdx = (SPEEDS.indexOf(state.playbackSpeed) + 1) % SPEEDS.length;
    state.playbackSpeed = SPEEDS[nextIdx];
    e.target.textContent = `${state.playbackSpeed}×`;
    updatePlaybackUI();
  });

  document.getElementById('shortcutsBtn').addEventListener('click', () => {
    setToast('Shortcuts: Space (Play/Pause) · R (Restart) · ←/→ (Scrub) · L (Labels) · S (Safe Zones)', 4800);
  });

  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || state.isExporting) return;

    if (e.code === 'Space') {
      e.preventDefault();
      state.playing = !state.playing;
      updatePlaybackUI();
    } else if (e.key === 'r' || e.key === 'R') {
      state.progress = 0;
      state.snapCameraNextFrame = true;
      state.playing = true;
      updatePlaybackUI();
    } else if (e.key === 'ArrowRight') {
      state.progress = Math.min(1, state.progress + 0.02);
      state.snapCameraNextFrame = true;
      updatePlaybackUI();
    } else if (e.key === 'ArrowLeft') {
      state.progress = Math.max(0, state.progress - 0.02);
      state.snapCameraNextFrame = true;
      updatePlaybackUI();
    } else if (e.key === 'l' || e.key === 'L') {
      state.showLabels = !state.showLabels;
      document.getElementById('showLabelsToggle').checked = state.showLabels;
      setToast(`Destination labels ${state.showLabels ? 'shown' : 'hidden'}`);
    } else if (e.key === 's' || e.key === 'S') {
      safeZoneBtn.click();
    }
  });

  // Project Save / Load
  document.getElementById('saveProjectBtn').addEventListener('click', () => {
    const payload = {
      version: 2,
      settings: {
        selectedYear: state.selectedYear,
        unit: state.unit,
        minDistKm: state.minDistKm,
        groupGapHours: state.groupGapHours,
        paletteKey: state.paletteKey,
        mapStyle: state.mapStyle,
        mapDim: state.mapDim,
        cameraMode: state.cameraMode,
        hudStyle: state.hudStyle,
        title: state.title,
        subtitle: state.subtitle,
        revealCard: state.revealCard,
        resolution: state.resolution,
        exportFps: state.exportFps,
        durationSec: state.durationSec,
        lineWidth: state.lineWidth,
        markerStyle: state.markerStyle,
        glow: state.glow,
        dimPast: state.dimPast,
        flightArcs: state.flightArcs,
        smartPacing: state.smartPacing,
        showLabels: state.showLabels,
        labelScale: state.labelScale
      },
      rawLegs: state.rawLegs,
      destinations: state.destinations
    };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `travel-map-project-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setToast('Saved project file (.json)');
  });

  const projectFileInput = document.getElementById('projectFileInput');
  document.getElementById('loadProjectBtn').addEventListener('click', () => projectFileInput.click());
  projectFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const proj = JSON.parse(await file.text());
      if (!proj.rawLegs || !proj.settings) throw new Error('Invalid project file');
      Object.assign(state, proj.settings);
      syncControlsFromState();
      loadLegsIntoStudio(proj.rawLegs, file.name.slice(0, 22));
      if (Array.isArray(proj.destinations)) {
        state.destinations = proj.destinations;
        renderDestinationList();
      }
      setToast(`Loaded project: ${file.name}`);
    } catch (err) {
      setToast(`Could not load project: ${err.message}`);
    }
    e.target.value = '';
  });

  // Export Actions
  document.getElementById('snapshotBtn').addEventListener('click', () => {
    exportSnapshotPNG(canvas, state, renderFrame, setToast);
  });

  document.getElementById('cancelExportBtn').addEventListener('click', () => {
    state.cancelExport = true;
  });

  document.getElementById('exportBtn').addEventListener('click', () => {
    exportVideoReel({
      canvas,
      state,
      getActiveTrips,
      getTripTimelineWindows,
      renderFrame,
      updatePlaybackUI,
      setToast
    });
  });

  // Welcome / Developer Credit Modal
  const WELCOME_STORAGE_KEY = 'tms_hide_welcome_v1';
  const welcomeModal = document.getElementById('welcomeModal');
  const dontShowWelcome = document.getElementById('dontShowWelcome');

  if (CREATOR) {
    const liEl = document.getElementById('welcomeLinkedinLink');
    const ghEl = document.getElementById('welcomeGithubLink');
    if (liEl && CREATOR.linkedinUrl) liEl.href = CREATOR.linkedinUrl;
    if (ghEl && CREATOR.githubUrl) ghEl.href = CREATOR.githubUrl;
  }

  function closeWelcomeModal() {
    welcomeModal.classList.remove('show');
    try {
      if (dontShowWelcome.checked) {
        localStorage.setItem(WELCOME_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(WELCOME_STORAGE_KEY);
      }
    } catch (_) {
      // Ignore storage restrictions
    }
  }

  document.getElementById('startStudioBtn').addEventListener('click', closeWelcomeModal);
  document.getElementById('closeWelcomeX').addEventListener('click', closeWelcomeModal);
  welcomeModal.addEventListener('click', (e) => {
    if (e.target === welcomeModal) closeWelcomeModal();
  });
  document.getElementById('aboutBtn').addEventListener('click', () => {
    welcomeModal.classList.add('show');
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && welcomeModal.classList.contains('show')) closeWelcomeModal();
  });

  try {
    if (localStorage.getItem(WELCOME_STORAGE_KEY) !== '1') {
      welcomeModal.classList.add('show');
    }
  } catch (_) {
    welcomeModal.classList.add('show');
  }

  // Bootstrap with generic public demo (zero personal data)
  loadLegsIntoStudio(parseGoogleTimelineJSON(buildIndiaDemoTimeline()), 'Demo: India 2026');
  requestAnimationFrame(mainLoop);
})();
