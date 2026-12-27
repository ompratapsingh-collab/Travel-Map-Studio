/**
 * parser.js
 * Multi-format travel history parser (Android Timeline.json, legacy Google Takeout
 * Semantic Location History & Records.json, GPX, KML, GeoJSON) with built-in
 * GPS bounce-spike filtering and stale activity endpoint repair.
 */
(() => {
  'use strict';
  const TMS = (window.TMS = window.TMS || {});

  function parseLatLngString(str) {
    if (!str || typeof str !== 'string') return null;
    const cleaned = str.replace(/geo:/i, '').replace(/°/g, '').trim();
    const parts = cleaned.split(/[,\s]+/).filter(Boolean);
    if (parts.length < 2) return null;
    const lat = parseFloat(parts[0]);
    const lng = parseFloat(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  }

  function normalizeActivityType(rawType, distKm, durationHours) {
    const t = String(rawType || '').toUpperCase();
    if (t.includes('FLY') || t.includes('AIR') || t.includes('FLIGHT')) return 'FLYING';
    if (t.includes('TRAIN') || t.includes('RAIL') || t.includes('SUBWAY') || t.includes('TRAM')) return 'IN_TRAIN';
    if (t.includes('FERRY') || t.includes('BOAT') || t.includes('SHIP')) return 'IN_FERRY';
    if (t.includes('CYCL') || t.includes('BIKE')) return 'CYCLING';
    if (t.includes('WALK') || t.includes('RUN') || t.includes('FOOT')) return 'WALKING';
    if (t.includes('VEHICLE') || t.includes('CAR') || t.includes('BUS') || t.includes('DRIVE') || t.includes('MOTOR')) {
      return 'IN_PASSENGER_VEHICLE';
    }
    if (distKm > 450 && durationHours > 0 && distKm / durationHours > 260) return 'FLYING';
    if (distKm > 1200) return 'FLYING';
    return 'IN_PASSENGER_VEHICLE';
  }

  function parseGoogleTimelineJSON(data) {
    const { haversineKm } = TMS.geo;
    const legs = [];

    // Format A: Modern Android on-device Timeline.json (`semanticSegments`)
    if (Array.isArray(data.semanticSegments)) {
      const activities = [];
      const crumbs = [];
      const rawPathSegments = [];

      for (const seg of data.semanticSegments) {
        const startTs = seg.startTime ? Date.parse(seg.startTime) : NaN;
        const endTs = seg.endTime ? Date.parse(seg.endTime) : startTs;
        if (!Number.isFinite(startTs)) continue;

        if (seg.activity) {
          const sPt =
            parseLatLngString(seg.activity.start?.latLng) ||
            (seg.activity.start?.latitudeE7
              ? { lat: seg.activity.start.latitudeE7 / 1e7, lng: seg.activity.start.longitudeE7 / 1e7 }
              : null);
          const ePt =
            parseLatLngString(seg.activity.end?.latLng) ||
            (seg.activity.end?.latitudeE7
              ? { lat: seg.activity.end.latitudeE7 / 1e7, lng: seg.activity.end.longitudeE7 / 1e7 }
              : null);
          if (sPt && ePt) {
            const directKm = haversineKm(sPt, ePt);
            const repKm = Number.isFinite(Number(seg.activity.distanceMeters))
              ? Number(seg.activity.distanceMeters) / 1000
              : directKm;
            activities.push({
              startTs,
              endTs: Number.isFinite(endTs) ? endTs : startTs,
              type: seg.activity.topCandidate?.type || '',
              sPt,
              ePt,
              reportedDistKm: repKm
            });
          }
        }

        if (Array.isArray(seg.timelinePath) && seg.timelinePath.length >= 1) {
          const segPts = [];
          for (const tp of seg.timelinePath) {
            const p = parseLatLngString(tp.point);
            if (!p) continue;
            const t = tp.time ? Date.parse(tp.time) : startTs;
            if (Number.isFinite(t)) {
              crumbs.push({ ts: t, lat: p.lat, lng: p.lng });
            }
            segPts.push(p);
          }
          if (segPts.length >= 2) {
            rawPathSegments.push({
              startTs,
              endTs: Number.isFinite(endTs) ? endTs : startTs,
              points: segPts
            });
          }
        }
      }

      crumbs.sort((a, b) => a.ts - b.ts);
      activities.sort((a, b) => a.startTs - b.startTs);

      // Remove GPS teleport / out-and-back bounce spikes from non-flight breadcrumbs
      const flightWins = activities
        .filter((a) => String(a.type || '').toUpperCase().includes('FLY'))
        .map((a) => ({ s: a.startTs - 1800000, e: a.endTs + 1800000 }));
      const inFlight = (ts) => flightWins.some((w) => ts >= w.s && ts <= w.e);

      let cleanCrumbs = crumbs;
      for (let pass = 0; pass < 3; pass++) {
        const nextClean = [];
        for (let i = 0; i < cleanCrumbs.length; i++) {
          const c = cleanCrumbs[i];
          if (i === 0 || i === cleanCrumbs.length - 1 || inFlight(c.ts)) {
            nextClean.push(c);
            continue;
          }
          const prev = cleanCrumbs[i - 1];
          const next = cleanCrumbs[i + 1];
          const d1 = haversineKm(prev, c);
          const d2 = haversineKm(c, next);
          const dd = haversineKm(prev, next);
          const dt1 = Math.max(0.002, (c.ts - prev.ts) / 3600000);
          const dt2 = Math.max(0.002, (next.ts - c.ts) / 3600000);
          const isBounce = d1 > 12 && d2 > 12 && dd < (d1 + d2) * 0.42;
          const isSpeed = d1 > 20 && d1 / dt1 > 200 && d2 > 15 && d2 / dt2 > 200;
          if (!isBounce && !isSpeed) nextClean.push(c);
        }
        cleanCrumbs = nextClean;
      }

      // Binary search for all clean GPS breadcrumbs within [t0, t1]
      const getCrumbsInRange = (t0, t1) => {
        let lo = 0, hi = cleanCrumbs.length - 1, idx = cleanCrumbs.length;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (cleanCrumbs[mid].ts >= t0) { idx = mid; hi = mid - 1; } else { lo = mid + 1; }
        }
        const out = [];
        for (let i = idx; i < cleanCrumbs.length && cleanCrumbs[i].ts <= t1; i++) {
          out.push(cleanCrumbs[i]);
        }
        return out;
      };

      // Repair stale/wrong activity.start or activity.end using true breadcrumbs inside [startTs, endTs]
      for (const act of activities) {
        const isFlight = String(act.type || '').toUpperCase().includes('FLY');
        if (isFlight) continue;
        const sub = getCrumbsInRange(act.startTs, act.endTs);
        if (sub.length >= 2) {
          const firstC = { lat: sub[0].lat, lng: sub[0].lng };
          const lastC = { lat: sub[sub.length - 1].lat, lng: sub[sub.length - 1].lng };
          let repaired = false;
          if (haversineKm(act.sPt, firstC) > 5) { act.sPt = firstC; repaired = true; }
          if (haversineKm(act.ePt, lastC) > 5) { act.ePt = lastC; repaired = true; }
          if (repaired) {
            let pKm = 0;
            for (let k = 1; k < sub.length; k++) pKm += haversineKm(sub[k - 1], sub[k]);
            act.reportedDistKm = pKm;
          }
        }
      }

      let prevAct = null;
      for (const act of activities) {
        // Recover genuine GPS-dropout gaps while trimming stationary city stays
        if (prevAct) {
          const gapDist = haversineKm(prevAct.ePt, act.sPt);
          const gapHrs = (act.startTs - prevAct.endTs) / 3600000;
          if (gapDist > 15 && gapHrs >= 0 && gapHrs <= 18) {
            const gapCrumbs = getCrumbsInRange(prevAct.endTs, act.startTs);
            let departTs = prevAct.endTs;
            let departPt = prevAct.ePt;
            const moving = [];
            let departed = false;
            for (const c of gapCrumbs) {
              if (!departed) {
                if (haversineKm(prevAct.ePt, c) <= 6) {
                  departTs = c.ts;
                  departPt = { lat: c.lat, lng: c.lng };
                } else {
                  departed = true;
                  moving.push({ lat: c.lat, lng: c.lng });
                }
              } else {
                moving.push({ lat: c.lat, lng: c.lng });
              }
            }
            const gapPts = [departPt, ...moving, act.sPt];
            let gapPathKm = 0;
            for (let k = 1; k < gapPts.length; k++) gapPathKm += haversineKm(gapPts[k - 1], gapPts[k]);
            const moveHrs = Math.max(0.1, (act.startTs - departTs) / 3600000);
            const gapType = gapDist > 700 && moveHrs < 4 ? 'FLYING' : act.type;
            legs.push({
              startTs: departTs,
              endTs: act.startTs,
              year: new Date(act.startTs).getFullYear(),
              rawType: gapType,
              reportedDistKm: Math.max(gapDist, gapPathKm),
              points: gapPts
            });
          }
        }

        const isFlight = String(act.type || '').toUpperCase().includes('FLY');
        const midPts = isFlight ? [] : getCrumbsInRange(act.startTs, act.endTs).map((c) => ({ lat: c.lat, lng: c.lng }));
        const pts = [act.sPt, ...midPts, act.ePt];

        legs.push({
          startTs: act.startTs,
          endTs: act.endTs,
          year: new Date(act.startTs).getFullYear(),
          rawType: act.type,
          reportedDistKm: act.reportedDistKm,
          points: pts
        });
        prevAct = act;
      }

      // Capture standalone timelinePath travel spans (> 5 km) that had no activity record
      for (const seg of rawPathSegments) {
        const overlapsAct = activities.some((a) => a.startTs <= seg.endTs + 300000 && a.endTs >= seg.startTs - 300000);
        if (!overlapsAct) {
          const span = haversineKm(seg.points[0], seg.points[seg.points.length - 1]);
          if (span >= 5) {
            legs.push({
              startTs: seg.startTs,
              endTs: seg.endTs,
              year: new Date(seg.startTs).getFullYear(),
              rawType: '',
              reportedDistKm: span,
              points: seg.points
            });
          }
        }
      }
    }

    // Format B: Legacy Semantic Location History (`timelineObjects`)
    if (Array.isArray(data.timelineObjects)) {
      for (const obj of data.timelineObjects) {
        const act = obj.activitySegment;
        if (!act) continue;
        const startTs = Date.parse(act.duration?.startTimestamp || act.duration?.startTimestampMs);
        const endTs = Date.parse(act.duration?.endTimestamp || act.duration?.endTimestampMs) || startTs;
        if (!Number.isFinite(startTs)) continue;

        const pts = [];
        if (act.startLocation?.latitudeE7 != null) {
          pts.push({ lat: act.startLocation.latitudeE7 / 1e7, lng: act.startLocation.longitudeE7 / 1e7 });
        }
        const wpList = act.waypointPath?.waypoints || act.simplifiedRawPath?.points || [];
        for (const wp of wpList) {
          const lat = wp.latE7 ?? wp.latitudeE7;
          const lng = wp.lngE7 ?? wp.longitudeE7;
          if (lat != null && lng != null) pts.push({ lat: lat / 1e7, lng: lng / 1e7 });
        }
        if (act.endLocation?.latitudeE7 != null) {
          pts.push({ lat: act.endLocation.latitudeE7 / 1e7, lng: act.endLocation.longitudeE7 / 1e7 });
        }

        if (pts.length >= 2) {
          legs.push({
            startTs,
            endTs,
            year: new Date(startTs).getFullYear(),
            rawType: act.activityType || act.activities?.[0]?.activityType || '',
            reportedDistKm: Number.isFinite(Number(act.distance)) ? Number(act.distance) / 1000 : 0,
            points: pts
          });
        }
      }
    }

    // Format C: Legacy Records.json (`locations`)
    if (Array.isArray(data.locations) && data.locations.length >= 2) {
      let curPts = [];
      let curStart = 0;
      let prevTs = 0;
      let prevPt = null;
      const maxPoints = data.locations.length;
      const stride = maxPoints > 150000 ? Math.ceil(maxPoints / 120000) : 1;

      for (let i = 0; i < maxPoints; i += stride) {
        const loc = data.locations[i];
        if (loc.latitudeE7 == null || loc.longitudeE7 == null) continue;
        const ts = loc.timestamp ? Date.parse(loc.timestamp) : Number(loc.timestampMs);
        if (!Number.isFinite(ts)) continue;
        const pt = { lat: loc.latitudeE7 / 1e7, lng: loc.longitudeE7 / 1e7 };

        if (prevPt && ts - prevTs > 6 * 3600 * 1000) {
          if (curPts.length >= 2) {
            legs.push({ startTs: curStart, endTs: prevTs, year: new Date(curStart).getFullYear(), rawType: '', points: curPts });
          }
          curPts = [];
        }
        if (!curPts.length) {
          curStart = ts;
          curPts.push(pt);
        } else if (haversineKm(prevPt, pt) > 0.35) {
          curPts.push(pt);
        }
        prevTs = ts;
        prevPt = pt;
      }
      if (curPts.length >= 2) {
        legs.push({ startTs: curStart, endTs: prevTs, year: new Date(curStart).getFullYear(), rawType: '', points: curPts });
      }
    }

    // Format D: GeoJSON
    if (
      data.type === 'FeatureCollection' ||
      data.type === 'Feature' ||
      data.type === 'LineString' ||
      data.type === 'MultiLineString'
    ) {
      const features =
        data.type === 'FeatureCollection'
          ? data.features
          : [data.type === 'Feature' ? data : { geometry: data, properties: {} }];
      let baseTs = new Date('2026-01-15T09:00:00Z').getTime();
      for (const f of features) {
        const g = f.geometry;
        if (!g) continue;
        const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        const ts = Date.parse(f.properties?.time || f.properties?.date || f.properties?.startTime) || baseTs;
        baseTs += 15 * 86400 * 1000;
        for (const coords of lines) {
          const pts = coords.filter((c) => c.length >= 2).map((c) => ({ lat: Number(c[1]), lng: Number(c[0]) }));
          if (pts.length >= 2) {
            legs.push({
              startTs: ts,
              endTs: ts + 3600000,
              year: new Date(ts).getFullYear(),
              rawType: f.properties?.mode || f.properties?.type || '',
              points: pts
            });
          }
        }
      }
    }

    return legs;
  }

  function parseGPXOrKML(text, filename) {
    const parser = new DOMParser();
    const xml = parser.parseFromString(text, 'application/xml');
    const legs = [];
    const isKML = filename.toLowerCase().endsWith('.kml') || xml.getElementsByTagName('kml').length > 0;
    let fallbackTs = new Date('2026-02-01T08:00:00Z').getTime();

    if (isKML) {
      const coordsEls = xml.getElementsByTagName('coordinates');
      for (const el of coordsEls) {
        const tokens = el.textContent.trim().split(/\s+/);
        const pts = [];
        for (const tok of tokens) {
          const [lng, lat] = tok.split(',').map(Number);
          if (Number.isFinite(lat) && Number.isFinite(lng)) pts.push({ lat, lng });
        }
        if (pts.length >= 2) {
          legs.push({
            startTs: fallbackTs,
            endTs: fallbackTs + 3600000,
            year: new Date(fallbackTs).getFullYear(),
            rawType: '',
            points: pts
          });
          fallbackTs += 14 * 86400 * 1000;
        }
      }
    } else {
      const tracks = xml.querySelectorAll('trkseg, rte');
      for (const seg of tracks) {
        const ptEls = seg.querySelectorAll('trkpt, rtept');
        const pts = [];
        let startTs = NaN, endTs = NaN;
        for (const el of ptEls) {
          const lat = parseFloat(el.getAttribute('lat'));
          const lng = parseFloat(el.getAttribute('lon'));
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          pts.push({ lat, lng });
          const tEl = el.querySelector('time');
          if (tEl && tEl.textContent) {
            const t = Date.parse(tEl.textContent);
            if (Number.isFinite(t)) {
              if (!Number.isFinite(startTs)) startTs = t;
              endTs = t;
            }
          }
        }
        if (pts.length >= 2) {
          if (!Number.isFinite(startTs)) {
            startTs = fallbackTs;
            endTs = fallbackTs + 3600000;
            fallbackTs += 10 * 86400 * 1000;
          }
          legs.push({
            startTs,
            endTs: Number.isFinite(endTs) ? endTs : startTs,
            year: new Date(startTs).getFullYear(),
            rawType: '',
            points: pts
          });
        }
      }
    }
    return legs;
  }

  TMS.parser = {
    parseLatLngString,
    normalizeActivityType,
    parseGoogleTimelineJSON,
    parseGPXOrKML
  };
})();
