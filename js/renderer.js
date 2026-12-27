/**
 * renderer.js
 * 60fps HTML5 Canvas renderer: glowing routes, 3D parabolic flight arcs,
 * leading vehicle/comet markers, spring-animated collision-avoiding destination
 * labels, camera choreography, and the 9:16 Live Date + Total KM HUD.
 */
(() => {
  'use strict';
  const TMS = (window.TMS = window.TMS || {});

  function sampleTripAtProgress(trip, localT) {
    const { clamp, lerp } = TMS.geo;
    const geomTotal = trip.geoKm || trip.cumDist[trip.cumDist.length - 1] || 1;
    const targetDist = clamp(localT, 0, 1) * geomTotal;
    const cum = trip.cumDist;
    let idx = 0;
    while (idx < cum.length - 2 && cum[idx + 1] < targetDist) idx++;
    const segLen = Math.max(1e-6, cum[idx + 1] - cum[idx]);
    const frac = clamp((targetDist - cum[idx]) / segLen, 0, 1);

    const p0 = trip.worldPts[idx];
    const p1 = trip.worldPts[idx + 1] || p0;
    let dx = p1.x - p0.x;
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;

    const wx = (((p0.x + dx * frac) % 1) + 1) % 1;
    const wy = lerp(p0.y, p1.y, frac);
    return { idx, frac, wx, wy, targetDist };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    } else {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }
  }

  function drawTripPath(ctx, canvas, state, trip, localT, isCurrent, isReveal) {
    const { clamp, worldToScreen } = TMS.geo;
    if (localT <= 0.001 || trip.worldPts.length < 2) return null;
    const W = canvas.width;
    const H = canvas.height;
    const sf = W / 720;

    const sample = sampleTripAtProgress(trip, localT);
    const rawScreenPts = [];
    for (let i = 0; i <= sample.idx; i++) {
      const wp = trip.worldPts[i];
      rawScreenPts.push(worldToScreen(wp.x, wp.y, state.cam, W, H));
    }
    const headGround = worldToScreen(sample.wx, sample.wy, state.cam, W, H);
    rawScreenPts.push(headGround);

    const isFlight = trip.mode === 'FLYING' && state.flightArcs;
    let screenPts = rawScreenPts;
    let liftOffsetHead = 0;

    if (isFlight) {
      const startS = worldToScreen(trip.worldPts[0].x, trip.worldPts[0].y, state.cam, W, H);
      const endS = worldToScreen(
        trip.worldPts[trip.worldPts.length - 1].x,
        trip.worldPts[trip.worldPts.length - 1].y,
        state.cam,
        W,
        H
      );
      const chordPx = Math.hypot(endS.x - startS.x, endS.y - startS.y);
      const maxLift = clamp(chordPx * 0.14, 10 * sf, 95 * sf);

      // Dashed ground shadow curve beneath flight arc
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(rawScreenPts[0].x, rawScreenPts[0].y);
      for (let i = 1; i < rawScreenPts.length; i++) {
        ctx.lineTo(rawScreenPts[i].x, rawScreenPts[i].y);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.lineWidth = state.lineWidth * 0.9 * sf;
      ctx.lineCap = 'round';
      ctx.setLineDash([4 * sf, 6 * sf]);
      ctx.stroke();
      ctx.restore();

      const totalD = Math.max(1e-5, trip.geoKm || trip.cumDist[trip.cumDist.length - 1] || trip.distanceKm);
      screenPts = rawScreenPts.map((pt, i) => {
        const distAtI = i <= sample.idx ? trip.cumDist[i] : sample.targetDist;
        const frac = clamp(distAtI / totalD, 0, 1);
        const lift = Math.sin(frac * Math.PI) * maxLift;
        if (i === rawScreenPts.length - 1) liftOffsetHead = lift;
        return { x: pt.x, y: pt.y - lift };
      });
    }

    if (screenPts.length < 2) return null;

    const pLast = screenPts[screenPts.length - 1];
    const pPrev = screenPts[Math.max(0, screenPts.length - 2)];
    const angle = Math.atan2(pLast.y - pPrev.y, pLast.x - pPrev.x);
    const pastAlpha = isReveal ? 0.92 : state.dimPast ? 0.54 : 0.9;
    const alpha = isCurrent ? 1.0 : pastAlpha;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha;

    const tracePath = () => {
      ctx.beginPath();
      ctx.moveTo(screenPts[0].x, screenPts[0].y);
      for (let i = 1; i < screenPts.length; i++) {
        if (Math.abs(screenPts[i].x - screenPts[i - 1].x) > W * 0.65) {
          ctx.moveTo(screenPts[i].x, screenPts[i].y);
        } else {
          ctx.lineTo(screenPts[i].x, screenPts[i].y);
        }
      }
    };

    // 1. Dark contrast casing
    tracePath();
    ctx.strokeStyle = 'rgba(4, 8, 16, 0.72)';
    ctx.lineWidth = (state.lineWidth * (isCurrent ? 1.18 : 0.9) + 3.2) * sf;
    ctx.stroke();

    // 2. Luminous colored route stroke
    tracePath();
    if (state.glow) {
      ctx.shadowColor = trip.color;
      ctx.shadowBlur = (isCurrent ? 20 : 10) * sf;
    }
    ctx.strokeStyle = trip.color;
    ctx.lineWidth = state.lineWidth * sf * (isCurrent ? 1.16 : 0.9);
    if (isFlight && !isCurrent) ctx.setLineDash([10 * sf, 6 * sf]);
    ctx.stroke();

    // 3. Hot white inner core on active trip
    if (isCurrent) {
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = Math.max(1.2, state.lineWidth * sf * 0.3);
      ctx.stroke();
    }
    ctx.restore();

    return {
      x: pLast.x,
      y: pLast.y,
      groundX: headGround.x,
      groundY: headGround.y,
      lift: liftOffsetHead,
      angle,
      color: trip.color,
      mode: trip.mode
    };
  }

  function drawLeadingMarker(ctx, canvas, state, head, nowTs) {
    if (!head) return;
    const sf = canvas.width / 720;
    const pulse = 0.5 + 0.5 * Math.sin(nowTs * 0.01);

    ctx.save();
    const haloR = (13 + 7 * pulse) * sf;
    const grad = ctx.createRadialGradient(head.x, head.y, 1, head.x, head.y, haloR);
    grad.addColorStop(0, head.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.arc(head.x, head.y, haloR, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.translate(head.x, head.y);

    if (state.markerStyle === 'vehicle' && head.mode === 'FLYING') {
      ctx.rotate(head.angle);
      ctx.shadowColor = head.color;
      ctx.shadowBlur = 14 * sf;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(13 * sf, 0);
      ctx.lineTo(3 * sf, -3 * sf);
      ctx.lineTo(-4 * sf, -12 * sf);
      ctx.lineTo(-7 * sf, -12 * sf);
      ctx.lineTo(-3 * sf, -2.5 * sf);
      ctx.lineTo(-10 * sf, -2 * sf);
      ctx.lineTo(-13 * sf, -6 * sf);
      ctx.lineTo(-15 * sf, -6 * sf);
      ctx.lineTo(-12.5 * sf, 0);
      ctx.lineTo(-15 * sf, 6 * sf);
      ctx.lineTo(-13 * sf, 6 * sf);
      ctx.lineTo(-10 * sf, 2 * sf);
      ctx.lineTo(-3 * sf, 2.5 * sf);
      ctx.lineTo(-7 * sf, 12 * sf);
      ctx.lineTo(-4 * sf, 12 * sf);
      ctx.lineTo(3 * sf, 3 * sf);
      ctx.closePath();
      ctx.fill();
    } else if (state.markerStyle === 'vehicle') {
      ctx.rotate(head.angle);
      ctx.shadowColor = head.color;
      ctx.shadowBlur = 14 * sf;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = head.color;
      ctx.lineWidth = 2.2 * sf;
      ctx.beginPath();
      ctx.moveTo(11 * sf, 0);
      ctx.lineTo(-7 * sf, -7.5 * sf);
      ctx.lineTo(-3.5 * sf, 0);
      ctx.lineTo(-7 * sf, 7.5 * sf);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (state.markerStyle === 'comet') {
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 18 * sf;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 6.2 * sf, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = head.color;
      ctx.lineWidth = 3 * sf;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5 * sf, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawDestinationLabels(ctx, canvas, state, animProgress, isReveal, nowTs) {
    const { clamp, latLngToWorld, worldToScreen } = TMS.geo;
    if (!state.showLabels || !state.destinations.length) return;
    const W = canvas.width;
    const H = canvas.height;
    const sf = (W / 720) * state.labelScale;
    const baseSf = W / 720;
    const placedRects = [];

    const safeTop = (state.hudStyle === 'none' ? 32 : 178) * baseSf;
    const safeBottom = H - (state.hudStyle === 'none' ? 40 : 252) * baseSf;

    ctx.save();
    for (const dest of state.destinations) {
      if (!dest.enabled || !dest.name.trim()) continue;

      const appearAt = dest.manual ? 0 : dest.revealProgress;
      const rawT = isReveal || appearAt <= 0.005 ? 1 : (animProgress - appearAt) / 0.035;
      if (rawT <= 0) continue;
      const t = Math.min(1, rawT);
      const spring = t < 1 ? 1 + Math.sin(t * Math.PI) * 0.14 * (1 - t) : 1;
      const alpha = Math.min(1, t * 1.6);

      const w = latLngToWorld(dest.lat, dest.lng);
      const s = worldToScreen(w.x, w.y, state.cam, W, H);
      if (s.x < -30 || s.x > W + 30 || s.y < safeTop - 24 || s.y > safeBottom + 24) continue;

      const pulse = 0.5 + 0.5 * Math.sin(nowTs * 0.0055 + dest.lat * 2);
      ctx.save();
      ctx.globalAlpha = alpha * 0.34;
      ctx.fillStyle = dest.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, (8.5 + 4.5 * pulse) * sf * spring, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = dest.color;
      ctx.lineWidth = 2.4 * sf;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 4.3 * sf * spring, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 ${Math.round(13.5 * sf)}px Inter, sans-serif`;
      const labelText = dest.name.trim();
      const textW = ctx.measureText(labelText).width;
      const pillW = textW + 27 * sf;
      const pillH = 26 * sf;

      const candidates = [
        { x: s.x - pillW / 2, y: s.y - pillH - 12 * sf },
        { x: s.x + 12 * sf, y: s.y - pillH / 2 },
        { x: s.x - pillW - 12 * sf, y: s.y - pillH / 2 },
        { x: s.x - pillW / 2, y: s.y + 12 * sf },
        { x: s.x + 10 * sf, y: s.y - pillH - 10 * sf },
        { x: s.x - pillW - 10 * sf, y: s.y - pillH - 10 * sf },
        { x: s.x + 10 * sf, y: s.y + 10 * sf },
        { x: s.x - pillW - 10 * sf, y: s.y + 10 * sf }
      ];

      let chosen = null;
      for (const c of candidates) {
        const rx = clamp(c.x, 14 * baseSf, W - pillW - 14 * baseSf);
        const ry = clamp(c.y, safeTop, safeBottom - pillH);
        const collides = placedRects.some(
          (r) => rx < r.x + r.w + 6 * sf && rx + pillW + 6 * sf > r.x && ry < r.y + r.h + 6 * sf && ry + pillH + 6 * sf > r.y
        );
        if (!collides) {
          chosen = { x: rx, y: ry, w: pillW, h: pillH };
          break;
        }
      }

      if (chosen) {
        placedRects.push(chosen);
        const cx = chosen.x + chosen.w / 2;
        const cy = chosen.y + chosen.h / 2;
        if (Math.hypot(cx - s.x, cy - s.y) > pillH * 1.15) {
          ctx.strokeStyle = 'rgba(255,255,255,0.32)';
          ctx.lineWidth = 1.2 * sf;
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(cx, cy);
          ctx.stroke();
        }

        ctx.translate(cx, cy);
        ctx.scale(spring, spring);
        ctx.translate(-cx, -cy);

        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 12 * sf;
        ctx.shadowOffsetY = 3 * sf;
        ctx.fillStyle = 'rgba(8, 12, 22, 0.86)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1.15 * sf;
        drawRoundedRect(ctx, chosen.x, chosen.y, chosen.w, chosen.h, 999);
        ctx.fill();
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = dest.color;
        ctx.beginPath();
        ctx.arc(chosen.x + 11.5 * sf, chosen.y + chosen.h / 2, 3.4 * sf, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, chosen.x + 20 * sf, chosen.y + chosen.h / 2 + 0.5 * sf);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawHUD(ctx, canvas, state, formatDist, activeTrips, currentTripIdx, liveKm, currentDate, isReveal, revealT) {
    const { MAP_STYLES, MODE_META, MONTHS } = TMS.config;
    const { clamp, easeOutCubic } = TMS.geo;
    const W = canvas.width;
    const H = canvas.height;
    const sf = W / 720;
    const style = MAP_STYLES[state.mapStyle] || MAP_STYLES.satHybrid;

    if (state.hudStyle === 'none') {
      ctx.save();
      ctx.font = `500 ${Math.round(10 * sf)}px Inter, sans-serif`;
      ctx.fillStyle = style.isLight ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.45)';
      ctx.textAlign = 'right';
      ctx.fillText(style.attribution, W - 16 * sf, H - 14 * sf);
      ctx.restore();
      return;
    }

    ctx.save();
    const topGrad = ctx.createLinearGradient(0, 0, 0, 210 * sf);
    topGrad.addColorStop(0, 'rgba(4, 7, 15, 0.78)');
    topGrad.addColorStop(0.65, 'rgba(4, 7, 15, 0.25)');
    topGrad.addColorStop(1, 'rgba(4, 7, 15, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, W, 210 * sf);

    const botGrad = ctx.createLinearGradient(0, H - 250 * sf, 0, H);
    botGrad.addColorStop(0, 'rgba(4, 7, 15, 0)');
    botGrad.addColorStop(0.45, 'rgba(4, 7, 15, 0.48)');
    botGrad.addColorStop(1, 'rgba(4, 7, 15, 0.88)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, H - 250 * sf, W, 250 * sf);

    // ----- TOP HEADER -----
    const topY = 58 * sf;
    const titleText = (state.title || '2026 IN MOTION').toUpperCase();
    const subText = (state.subtitle || '').toUpperCase();

    if (state.hudStyle === 'editorial') {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#38bdf8';
      ctx.font = `700 ${Math.round(13 * sf)}px JetBrains Mono, monospace`;
      if (subText) ctx.fillText(subText, 32 * sf, topY);

      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 16 * sf;
      ctx.font = `800 ${Math.round(42 * sf)}px Space Grotesk, Inter, sans-serif`;
      ctx.fillText(titleText, 30 * sf, topY + 46 * sf);
      ctx.shadowBlur = 0;
    } else {
      ctx.textAlign = 'center';
      if (subText) {
        ctx.fillStyle = '#7dd3fc';
        ctx.font = `700 ${Math.round(12.5 * sf)}px Inter, sans-serif`;
        ctx.letterSpacing = `${2 * sf}px`;
        ctx.fillText(subText, W / 2, topY);
        ctx.letterSpacing = '0px';
      }

      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 18 * sf;
      const titleSize = state.hudStyle === 'minimal' ? 30 : 34;
      ctx.font = `800 ${Math.round(titleSize * sf)}px Space Grotesk, Inter, sans-serif`;
      ctx.fillText(titleText, W / 2, topY + (subText ? 38 : 26) * sf);
      ctx.shadowBlur = 0;
    }

    // Active Route Ticker Pill below header
    const curTrip = activeTrips[currentTripIdx];
    if (currentDate && !isReveal && curTrip) {
      const modeLabel = (MODE_META[curTrip.mode]?.label || 'TRIP').toUpperCase();
      const tripNumStr = `#${currentTripIdx + 1}/${activeTrips.length}`;
      const pillText = `${curTrip.name}  ·  ${modeLabel}  ·  ${tripNumStr}`;

      ctx.font = `600 ${Math.round(13 * sf)}px Inter, sans-serif`;
      const tw = ctx.measureText(pillText).width;
      const pw = Math.min(W - 60 * sf, tw + 34 * sf);
      const ph = 30 * sf;
      const px = state.hudStyle === 'editorial' ? 32 * sf : (W - pw) / 2;
      const py = topY + (state.hudStyle === 'editorial' ? 62 : 54) * sf;

      if (state.hudStyle !== 'minimal') {
        ctx.fillStyle = 'rgba(10, 15, 28, 0.80)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1.1 * sf;
        drawRoundedRect(ctx, px, py, pw, ph, 999);
        ctx.fill();
        ctx.stroke();
      }

      ctx.fillStyle = curTrip.color;
      ctx.beginPath();
      ctx.arc(px + 14 * sf, py + ph / 2, 4 * sf, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(pillText, px + 24 * sf, py + ph / 2 + 0.5 * sf, pw - 34 * sf);
    }

    // ----- BOTTOM LIVE DATE & TOTAL KM COUNTER DOCK -----
    const padX = 28 * sf;
    const bottomBase = H - 56 * sf;
    const unitLbl = state.unit === 'mi' ? 'MI' : 'KM';
    const distNum = Math.round(state.unit === 'mi' ? liveKm * 0.621371 : liveKm).toLocaleString();
    const firstTrip = activeTrips[0];
    const lastTrip = activeTrips[activeTrips.length - 1];
    const activeDt = currentDate || (lastTrip ? new Date(lastTrip.endTs) : new Date());
    const dayStr = String(activeDt.getDate()).padStart(2, '0');
    const monStr = MONTHS[activeDt.getMonth()];
    const yrStr = String(activeDt.getFullYear());
    const activeMonthIdx = activeDt.getMonth();

    if (isReveal && state.revealCard) {
      const cardEase = easeOutCubic(clamp(revealT * 2.2, 0, 1));
      const cardH = 148 * sf;
      const cardW = W - padX * 2;
      const cardY = bottomBase - cardH - 12 * sf + (1 - cardEase) * 28 * sf;

      ctx.save();
      ctx.globalAlpha = cardEase;
      ctx.fillStyle = 'rgba(8, 13, 24, 0.90)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 1.5 * sf;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 26 * sf;
      drawRoundedRect(ctx, padX, cardY, cardW, cardH, 22 * sf);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      const dStart = firstTrip ? new Date(firstTrip.startTs) : activeDt;
      const dEnd = lastTrip ? new Date(lastTrip.endTs) : activeDt;
      const spanText = `${MONTHS[dStart.getMonth()]} ${String(dStart.getDate()).padStart(2, '0')}  —  ${MONTHS[dEnd.getMonth()]} ${String(dEnd.getDate()).padStart(2, '0')}, ${dEnd.getFullYear()}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#7dd3fc';
      ctx.font = `700 ${Math.round(11.5 * sf)}px JetBrains Mono, monospace`;
      ctx.fillText(spanText, W / 2, cardY + 24 * sf);

      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1 * sf;
      ctx.beginPath();
      ctx.moveTo(padX + 22 * sf, cardY + 42 * sf);
      ctx.lineTo(padX + cardW - 22 * sf, cardY + 42 * sf);
      ctx.stroke();

      const totalKm = activeTrips.reduce((s, t) => s + t.distanceKm, 0);
      const citiesCount = state.destinations.filter((d) => d.enabled).length;
      const cols = [
        { val: formatDist(totalKm, 0), lbl: 'TOTAL DISTANCE', color: '#38bdf8' },
        { val: String(activeTrips.length), lbl: 'ALL TRIPS', color: '#f472b6' },
        { val: String(citiesCount), lbl: 'KEY PLACES', color: '#34d399' }
      ];
      const colW = cardW / 3;
      cols.forEach((col, i) => {
        const cx = padX + colW * i + colW / 2;
        if (i > 0) {
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 1 * sf;
          ctx.beginPath();
          ctx.moveTo(padX + colW * i, cardY + 56 * sf);
          ctx.lineTo(padX + colW * i, cardY + cardH - 18 * sf);
          ctx.stroke();
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = col.color;
        ctx.font = `700 ${Math.round(28 * sf)}px Space Grotesk, Inter, sans-serif`;
        ctx.fillText(col.val, cx, cardY + 80 * sf);

        ctx.fillStyle = '#94a3b8';
        ctx.font = `700 ${Math.round(10.5 * sf)}px Inter, sans-serif`;
        ctx.fillText(col.lbl, cx, cardY + 116 * sf);
      });
      ctx.restore();
    } else if (state.hudStyle === 'glass') {
      const cardH = 114 * sf;
      const cardW = W - padX * 2;
      const cardY = bottomBase - cardH - 14 * sf;

      ctx.fillStyle = 'rgba(8, 13, 24, 0.86)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 1.25 * sf;
      ctx.shadowColor = 'rgba(0,0,0,0.48)';
      ctx.shadowBlur = 20 * sf;
      drawRoundedRect(ctx, padX, cardY, cardW, cardH, 20 * sf);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      const divX = padX + cardW * 0.46;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
      ctx.lineWidth = 1 * sf;
      ctx.beginPath();
      ctx.moveTo(divX, cardY + 16 * sf);
      ctx.lineTo(divX, cardY + 78 * sf);
      ctx.stroke();

      // Left: Live Date Counter
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7dd3fc';
      ctx.font = `700 ${Math.round(10.5 * sf)}px Inter, sans-serif`;
      ctx.fillText('DATE', padX + 20 * sf, cardY + 26 * sf);

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(31 * sf)}px JetBrains Mono, monospace`;
      const dateMain = `${dayStr} ${monStr}`;
      ctx.fillText(dateMain, padX + 20 * sf, cardY + 62 * sf);
      const dateMainW = ctx.measureText(dateMain).width;

      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 ${Math.round(14.5 * sf)}px JetBrains Mono, monospace`;
      ctx.fillText(yrStr, padX + 26 * sf + dateMainW, cardY + 60 * sf);

      // Right: Live Total Distance Odometer
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 ${Math.round(10.5 * sf)}px Inter, sans-serif`;
      ctx.fillText('TOTAL DISTANCE', padX + cardW - 20 * sf, cardY + 26 * sf);

      ctx.fillStyle = '#38bdf8';
      ctx.font = `700 ${Math.round(15 * sf)}px Space Grotesk, Inter, sans-serif`;
      ctx.fillText(unitLbl, padX + cardW - 20 * sf, cardY + 61 * sf);
      const unitW = ctx.measureText(unitLbl).width;

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(33 * sf)}px JetBrains Mono, monospace`;
      ctx.fillText(distNum, padX + cardW - 28 * sf - unitW, cardY + 62 * sf);

      // 12-Month Calendar Strip
      const stripY = cardY + 95 * sf;
      const stripLeft = padX + 22 * sf;
      const stripW = cardW - 44 * sf;
      const colStep = stripW / 12;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let m = 0; m < 12; m++) {
        const mx = stripLeft + colStep * m + colStep / 2;
        const isActiveM = m === activeMonthIdx;
        const isPastM = m < activeMonthIdx;
        if (isActiveM) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
          drawRoundedRect(ctx, mx - 13 * sf, stripY - 10 * sf, 26 * sf, 20 * sf, 6 * sf);
          ctx.fill();
          ctx.fillStyle = '#38bdf8';
          ctx.font = `800 ${Math.round(10.5 * sf)}px JetBrains Mono, monospace`;
        } else {
          ctx.fillStyle = isPastM ? 'rgba(241, 245, 249, 0.85)' : 'rgba(203, 213, 225, 0.48)';
          ctx.font = `600 ${Math.round(10.5 * sf)}px JetBrains Mono, monospace`;
        }
        ctx.fillText(MONTHS[m][0], mx, stripY);
      }
    } else {
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(0,0,0,0.72)';
      ctx.shadowBlur = 14 * sf;

      ctx.textAlign = 'left';
      ctx.fillStyle = '#7dd3fc';
      ctx.font = `700 ${Math.round(11 * sf)}px Inter, sans-serif`;
      ctx.fillText('DATE', padX, bottomBase - 62 * sf);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(30 * sf)}px JetBrains Mono, monospace`;
      ctx.fillText(`${dayStr} ${monStr} ${yrStr}`, padX, bottomBase - 26 * sf);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 ${Math.round(11 * sf)}px Inter, sans-serif`;
      ctx.fillText('TOTAL DISTANCE', W - padX, bottomBase - 62 * sf);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(32 * sf)}px JetBrains Mono, monospace`;
      ctx.fillText(`${distNum} ${unitLbl}`, W - padX, bottomBase - 26 * sf);
      ctx.shadowBlur = 0;
    }

    // Bottom Gradient Progress Bar
    const barY = H - 40 * sf;
    const barW = W - padX * 2;
    const barH = 4.5 * sf;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    drawRoundedRect(ctx, padX, barY, barW, barH, 99);
    ctx.fill();

    const fillGrad = ctx.createLinearGradient(padX, 0, padX + barW, 0);
    fillGrad.addColorStop(0, '#38bdf8');
    fillGrad.addColorStop(0.5, '#818cf8');
    fillGrad.addColorStop(1, '#f472b6');
    ctx.fillStyle = fillGrad;
    drawRoundedRect(ctx, padX, barY, Math.max(barH, barW * clamp(state.progress, 0, 1)), barH, 99);
    ctx.fill();

    ctx.font = `500 ${Math.round(10 * sf)}px Inter, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(style.attribution, W / 2, H - 15 * sf);

    ctx.restore();
  }

  function computeTargetCamera(state, activeTrips, isReveal, revealT, currentTripIdx, localTripT) {
    const { clamp, lerp, easeOutCubic } = TMS.geo;
    if (!activeTrips.length) return { ...state.overviewCam };

    if (state.cameraMode === 'overview') {
      const kb = 0.22 * Math.sin(state.progress * Math.PI);
      return {
        wx: state.overviewCam.wx,
        wy: state.overviewCam.wy,
        zoom: state.overviewCam.zoom + kb
      };
    }

    if (isReveal) {
      const drift = lerp(0.18, -0.06, easeOutCubic(revealT));
      return {
        wx: state.overviewCam.wx,
        wy: state.overviewCam.wy,
        zoom: Math.max(1.8, state.overviewCam.zoom + drift)
      };
    }

    const trip = activeTrips[currentTripIdx] || activeTrips[0];
    if (state.cameraMode === 'tripFrame') {
      return { ...trip.cam };
    }

    const head = sampleTripAtProgress(trip, localTripT);
    const lookAhead = sampleTripAtProgress(trip, Math.min(1, localTripT + 0.12));
    let dx = lookAhead.wx - head.wx;
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;

    const targetWx = (((head.wx + dx * 0.45) % 1) + 1) % 1;
    const targetWy = lerp(head.wy, lookAhead.wy, 0.45);
    const targetZoom = clamp(trip.cam.zoom + 0.55, 2.4, 11.2);
    return { wx: targetWx, wy: targetWy, zoom: targetZoom };
  }

  function updateCamera(state, targetCam, dtSec) {
    const { REVEAL_START } = TMS.config;
    const { lerp } = TMS.geo;
    if (state.snapCameraNextFrame) {
      state.cam = { ...targetCam };
      state.snapCameraNextFrame = false;
      return;
    }
    const speed = state.progress >= REVEAL_START ? 2.6 : 4.2;
    const factor = 1 - Math.exp(-speed * dtSec);

    let dx = targetCam.wx - state.cam.wx;
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;

    state.cam.wx = (((state.cam.wx + dx * factor) % 1) + 1) % 1;
    state.cam.wy = lerp(state.cam.wy, targetCam.wy, factor);
    state.cam.zoom = lerp(state.cam.zoom, targetCam.zoom, factor);
  }

  TMS.renderer = {
    sampleTripAtProgress,
    drawTripPath,
    drawLeadingMarker,
    drawDestinationLabels,
    drawHUD,
    computeTargetCamera,
    updateCamera
  };
})();
