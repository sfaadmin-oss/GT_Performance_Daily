/* Bizom Field Pulse — Travel Route, Street-Following Road Routing & Offline India Map
 * Features:
 * - True Web Mercator projection synced with OpenStreetMap Street Tiles + Offline India Vector Atlas
 * - Closest & simplest street-following road routing via OSRM (with automatic dual-endpoint & offline fallback)
 * - Interactive movable route lines: drag any leg handle onto another street to re-route & save via-points
 * - Curved-street arc-length arrows, distance pills, street names, estimated drive times & road-following tour playback
 * - Complete India States & UTs, Rivers, Highways, Metro Arterials, Districts, Cities, Mini-Map & Missing Data editor
 */
(function () {
  const ROUTE_OVERRIDES_KEY = 'bizom-field-pulse-route-overrides-v1';
  const ROUTE_VIAS_KEY = 'bizom-field-pulse-route-vias-v1';
  const ROAD_CACHE_KEY = 'bizom-field-pulse-road-cache-v1';

  const ROUTING_ENDPOINTS = [
    'https://router.project-osrm.org/route/v1/driving/',
    'https://routing.openstreetmap.de/routed-car/route/v1/driving/'
  ];

  const STOP_TYPES = {
    attendance:       { label: 'Attendance',             color: '#e11d48', stroke: '#9f1239', textColor: '#ffffff' },
    pjpProductive:    { label: 'PJP Productive',         color: '#15803d', stroke: '#14532d', textColor: '#ffffff' },
    pjpNonProductive: { label: 'PJP Non Productive',     color: '#7e22ce', stroke: '#581c87', textColor: '#ffffff' },
    nonPjpProductive: { label: 'Non PJP Productive',     color: '#eab308', stroke: '#a16207', textColor: '#1f2937' },
    nonPjpNonProd:    { label: 'Non PJP Non Productive', color: '#1d4ed8', stroke: '#1e3a8a', textColor: '#ffffff' },
    newOutlet:        { label: 'New OUTLET Added',       color: '#111827', stroke: '#000000', textColor: '#ffffff' },
    locationTrack:    { label: 'Location Tracking',      color: '#ea580c', stroke: '#9a3412', textColor: '#ffffff' },
    activity:         { label: 'Activity',               color: '#f8fafc', stroke: '#475569', textColor: '#0f172a' },
    eod:              { label: 'EOD',                    color: '#06b6d4', stroke: '#0e7490', textColor: '#ffffff' }
  };

  const trState = {
    selectedUserKey: '',
    selectedDate: '',
    selectedStopId: null,
    hoveredStopId: null,
    tour: null,
    layers: {
      states: true,
      districts: true,
      cities: true,
      rivers: true,
      highways: true,
      outlets: true,
      labels: true,
      streetTiles: true,
      roadRoute: true
    },
    view: { cx: 0.719, cy: 0.435, scale: 1200 },
    viewport: { w: 1000, h: 560 },
    dragging: false,
    dragMoved: false,
    dragStart: null,
    draggingLeg: null, // { legIdx, viaIdx (or null for new), previewLat, previewLon }
    geoIndex: null,
    geoMasterLen: -1,
    animTimer: null,
    animProgress: 0,
    isPlaying: false,
    showMissingEditor: false,
    pickTargetKey: null,
    pickTargetLabel: '',
    roadCache: new Map(),
    routeReqId: 0,
    routeStatus: 'idle', // 'idle' | 'loading' | 'road' | 'partial' | 'direct'
    wired: false
  };

  // Hydrate persistent road cache from localStorage
  (function hydrateRoadCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(ROAD_CACHE_KEY) || '{}');
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (v && Array.isArray(v.pts)) trState.roadCache.set(k, v);
        }
      }
    } catch {}
  })();

  function persistRoadCache() {
    try {
      const entries = [...trState.roadCache.entries()].slice(-60);
      localStorage.setItem(ROAD_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {}
  }

  // ---------- Geo-Mathematics (Web Mercator, Bearing, Convex Hull, Arc-Length) ----------
  function latLonToMerc(lat, lon) {
    const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
    const rad = clampedLat * Math.PI / 180;
    const x = (lon + 180) / 360;
    const y = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
    return { x, y };
  }

  function mercToLatLon(x, y) {
    const lon = x * 360 - 180;
    const n = Math.PI - 2 * Math.PI * y;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lon };
  }

  function projectToScreen(lat, lon) {
    const m = latLonToMerc(lat, lon);
    const sx = (m.x - trState.view.cx) * trState.view.scale + trState.viewport.w / 2;
    const sy = (m.y - trState.view.cy) * trState.view.scale + trState.viewport.h / 2;
    return { x: sx, y: sy };
  }

  function screenToLatLon(sx, sy) {
    const mx = trState.view.cx + (sx - trState.viewport.w / 2) / trState.view.scale;
    const my = trState.view.cy + (sy - trState.viewport.h / 2) / trState.view.scale;
    return mercToLatLon(mx, my);
  }

  function bearingDeg(a, b) {
    if (!a || !b) return null;
    const toRad = d => d * Math.PI / 180;
    const f1 = toRad(a.lat), f2 = toRad(b.lat), dl = toRad(b.lon - a.lon);
    const y = Math.sin(dl) * Math.cos(f2);
    const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function compassDir(deg) {
    if (deg === null || deg === undefined || !Number.isFinite(deg)) return '—';
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round(deg / 45) % 8];
  }

  function convexHull(points) {
    if (points.length <= 2) return points;
    const pts = [...points].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const cross = (o, a, b) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);
    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    upper.pop();
    lower.pop();
    return lower.concat(upper);
  }

  function pointInPoly(lat, lon, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const yi = poly[i][0], xi = poly[i][1];
      const yj = poly[j][0], xj = poly[j][1];
      const intersect = ((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function smoothPath(pts) {
    if (!pts || pts.length < 2) return '';
    if (pts.length === 2) {
      return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)} L${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`;
    }
    let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      d += ` Q${pts[i].x.toFixed(1)},${pts[i].y.toFixed(1)} ${xc.toFixed(1)},${yc.toFixed(1)}`;
    }
    const last = pts[pts.length - 1];
    d += ` L${last.x.toFixed(1)},${last.y.toFixed(1)}`;
    return d;
  }

  function polylinePath(scrPts) {
    if (!scrPts || scrPts.length < 2) return '';
    return scrPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  }

  // Exact arc-length point & tangent angle along a curved screen polyline
  function polylinePointAndAngle(scrPts, fraction = 0.5) {
    if (!scrPts || scrPts.length < 2) return null;
    const segLens = [];
    let total = 0;
    for (let i = 0; i < scrPts.length - 1; i++) {
      const len = Math.hypot(scrPts[i + 1].x - scrPts[i].x, scrPts[i + 1].y - scrPts[i].y);
      segLens.push(len);
      total += len;
    }
    if (total < 1) return { x: scrPts[0].x, y: scrPts[0].y, angle: 0, totalPx: 0 };
    const target = Math.max(0, Math.min(total, total * fraction));
    let acc = 0;
    for (let i = 0; i < segLens.length; i++) {
      const seg = segLens[i];
      if (acc + seg >= target || i === segLens.length - 1) {
        const t = seg > 0 ? (target - acc) / seg : 0;
        const a = scrPts[i], b = scrPts[i + 1];
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI,
          totalPx: total
        };
      }
      acc += seg;
    }
    return null;
  }

  // Arc-length interpolation on [lat, lon] geometry for smooth road-following animation
  function geoPointAtFraction(latLonPts, fraction) {
    if (!latLonPts || !latLonPts.length) return null;
    if (latLonPts.length === 1) return { lat: latLonPts[0][0], lon: latLonPts[0][1] };
    const segs = [];
    let total = 0;
    for (let i = 0; i < latLonPts.length - 1; i++) {
      const d = Math.hypot(latLonPts[i + 1][0] - latLonPts[i][0], latLonPts[i + 1][1] - latLonPts[i][1]);
      segs.push(d);
      total += d;
    }
    if (total === 0) return { lat: latLonPts[0][0], lon: latLonPts[0][1] };
    const target = Math.max(0, Math.min(total, total * fraction));
    let acc = 0;
    for (let i = 0; i < segs.length; i++) {
      if (acc + segs[i] >= target || i === segs.length - 1) {
        const t = segs[i] > 0 ? (target - acc) / segs[i] : 0;
        return {
          lat: latLonPts[i][0] + (latLonPts[i + 1][0] - latLonPts[i][0]) * t,
          lon: latLonPts[i][1] + (latLonPts[i + 1][1] - latLonPts[i][1]) * t
        };
      }
      acc += segs[i];
    }
    const last = latLonPts[latLonPts.length - 1];
    return { lat: last[0], lon: last[1] };
  }

  // ---------- Offline India Geo Index ----------
  function ensureGeoIndex() {
    const masterLen = (typeof state !== 'undefined' && state.master) ? state.master.length : 0;
    if (trState.geoIndex && trState.geoMasterLen === masterLen) return trState.geoIndex;

    const mapData = (typeof window !== 'undefined' && window.INDIA_MAP_DATA)
      ? window.INDIA_MAP_DATA
      : { BOUNDS: { minLat: 6.4, maxLat: 37.3, minLon: 67.8, maxLon: 97.6 }, STATES: [], RIVERS: [], CITIES: [], HIGHWAYS: [], ARTERIALS: [] };
    const districtsMap = new Map();
    const citiesMap = new Map();
    const masterPoints = [];

    for (const c of (mapData.CITIES || [])) {
      const [lat, lon, name, district, stateName, tier] = c;
      const ck = `${name.toLowerCase()}|${stateName.toLowerCase()}`;
      citiesMap.set(ck, { lat, lon, name, district, state: stateName, tier, count: 0, isStatic: true });
      const dk = `${district.toLowerCase()}|${stateName.toLowerCase()}`;
      if (!districtsMap.has(dk)) {
        districtsMap.set(dk, { name: district, state: stateName, sumLat: lat, sumLon: lon, n: 1, pts: [[lat, lon]], isStatic: true });
      }
    }

    if (typeof state !== 'undefined' && Array.isArray(state.master)) {
      for (const o of state.master) {
        const oc = coord(`${val(o, 'Outlet_Latitude')},${val(o, 'Outlet_Longitude')}`);
        if (!oc) continue;
        if (oc.lat < 5 || oc.lat > 38 || oc.lon < 66 || oc.lon > 99) continue;
        const stName = titleCase(val(o, 'State_Name', 'State'));
        const distName = titleCase(val(o, 'District_Name', 'District'));
        const cityName = titleCase(val(o, 'City_Name', 'City'));
        const outletName = val(o, 'Outlet Name', 'Outlet_Name');
        masterPoints.push({ lat: oc.lat, lon: oc.lon, name: outletName, id: val(o, 'OutletId', 'Outlet_ID'), city: cityName, district: distName, state: stName });

        if (distName) {
          const dk = `${distName.toLowerCase()}|${stName.toLowerCase()}`;
          if (!districtsMap.has(dk)) {
            districtsMap.set(dk, { name: distName, state: stName, sumLat: 0, sumLon: 0, n: 0, pts: [], isStatic: false });
          }
          const dObj = districtsMap.get(dk);
          dObj.sumLat += oc.lat;
          dObj.sumLon += oc.lon;
          dObj.n += 1;
          if (dObj.pts.length < 400) dObj.pts.push([oc.lat, oc.lon]);
        }

        if (cityName) {
          const ck = `${cityName.toLowerCase()}|${stName.toLowerCase()}`;
          if (!citiesMap.has(ck)) {
            citiesMap.set(ck, { lat: oc.lat, lon: oc.lon, sumLat: oc.lat, sumLon: oc.lon, name: cityName, district: distName, state: stName, tier: 3, count: 1, isStatic: false });
          } else {
            const cObj = citiesMap.get(ck);
            cObj.count += 1;
            if (!cObj.isStatic) {
              cObj.sumLat = (cObj.sumLat || cObj.lat) + oc.lat;
              cObj.sumLon = (cObj.sumLon || cObj.lon) + oc.lon;
              cObj.lat = cObj.sumLat / cObj.count;
              cObj.lon = cObj.sumLon / cObj.count;
            }
          }
        }
      }
    }

    const districts = [...districtsMap.values()].map(d => {
      const lat = d.sumLat / d.n;
      const lon = d.sumLon / d.n;
      let hull = [];
      if (d.pts.length >= 3) {
        const cleanPts = d.pts.filter(p => Math.abs(p[0] - lat) < 1.2 && Math.abs(p[1] - lon) < 1.2);
        if (cleanPts.length >= 3) hull = convexHull(cleanPts);
      }
      return { name: d.name, state: d.state, lat, lon, count: d.n, hull };
    });

    const cities = [...citiesMap.values()].sort((a, b) => a.tier - b.tier || b.count - a.count || a.name.localeCompare(b.name));

    trState.geoIndex = {
      bounds: mapData.BOUNDS,
      states: mapData.STATES || [],
      rivers: mapData.RIVERS || [],
      highways: mapData.HIGHWAYS || [],
      arterials: mapData.ARTERIALS || [],
      districts,
      cities,
      masterPoints
    };
    trState.geoMasterLen = masterLen;
    populateStateJump();
    return trState.geoIndex;
  }

  function populateStateJump() {
    const sel = $('trStateJumpSelect');
    if (!sel || !trState.geoIndex) return;
    const prev = sel.value;
    const sorted = [...trState.geoIndex.states].sort((a, b) => a.name.localeCompare(b.name));
    sel.innerHTML = '<option value="">Jump to Indian State…</option>' + sorted.map(s => `<option value="${esc(s.code)}">${esc(s.name)} (${esc(s.zone)})</option>`).join('');
    if (prev) sel.value = prev;
  }

  function titleCase(str) {
    if (!str) return '';
    return String(str).trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  }

  function lookupGeoContext(lat, lon) {
    const geo = ensureGeoIndex();
    let stateName = '';
    for (const s of geo.states) {
      if (pointInPoly(lat, lon, s.poly)) { stateName = s.name; break; }
    }
    let nearestCity = null, bestCityD = Infinity;
    for (const c of geo.cities) {
      const d = haversine({ lat, lon }, { lat: c.lat, lon: c.lon });
      if (d !== null && d < bestCityD) { bestCityD = d; nearestCity = c; }
    }
    let nearestDist = null, bestDistD = Infinity;
    for (const dt of geo.districts) {
      const d = haversine({ lat, lon }, { lat: dt.lat, lon: dt.lon });
      if (d !== null && d < bestDistD) { bestDistD = d; nearestDist = dt; }
    }
    return {
      state: stateName || (nearestCity && bestCityD < 120000 ? nearestCity.state : '') || (nearestDist && bestDistD < 120000 ? nearestDist.state : ''),
      district: (nearestCity && bestCityD < 20000 && nearestCity.district ? nearestCity.district : '') || (nearestDist && bestDistD < 90000 ? nearestDist.name : '') || (nearestCity && bestCityD < 80000 ? nearestCity.district : ''),
      city: nearestCity && bestCityD < 60000 ? nearestCity.name : ''
    };
  }

  // ---------- Missing Data Overrides & Custom Draggable Via-Points ----------
  function loadOverrides() {
    try { return JSON.parse(localStorage.getItem(ROUTE_OVERRIDES_KEY) || '{}') || {}; } catch { return {}; }
  }
  function saveOverrides(all) {
    try { localStorage.setItem(ROUTE_OVERRIDES_KEY, JSON.stringify(all)); } catch {}
  }
  function routeDayKey(d) { return `${d._date}|${key(d._user)}`; }
  function getDayOverrides(d) { return loadOverrides()[routeDayKey(d)] || {}; }
  function setDayOverride(d, stopKey, coordStr, labelNote) {
    const all = loadOverrides();
    const rk = routeDayKey(d);
    if (!all[rk]) all[rk] = {};
    if (!coordStr) delete all[rk][stopKey];
    else all[rk][stopKey] = { coord: coordStr, note: labelNote || 'Manually entered' };
    saveOverrides(all);
  }
  function clearDayOverrides(d) {
    const all = loadOverrides();
    delete all[routeDayKey(d)];
    saveOverrides(all);
  }

  function loadAllVias() {
    try { return JSON.parse(localStorage.getItem(ROUTE_VIAS_KEY) || '{}') || {}; } catch { return {}; }
  }
  function saveAllVias(all) {
    try { localStorage.setItem(ROUTE_VIAS_KEY, JSON.stringify(all)); } catch {}
  }
  function getDayVias(d) { return loadAllVias()[routeDayKey(d)] || {}; }
  function setLegVia(d, legKey, viaList) {
    const all = loadAllVias();
    const rk = routeDayKey(d);
    if (!all[rk]) all[rk] = {};
    if (!viaList || !viaList.length) delete all[rk][legKey];
    else all[rk][legKey] = viaList;
    if (Object.keys(all[rk]).length === 0) delete all[rk];
    saveAllVias(all);
  }
  function clearDayVias(d) {
    const all = loadAllVias();
    delete all[routeDayKey(d)];
    saveAllVias(all);
  }

  // ---------- Real Street-Following Road Routing Engine (OSRM / OSM) ----------
  function buildLegCacheKey(waypoints) {
    return waypoints.map(p => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(';');
  }

  async function fetchRoadSegment(waypoints) {
    if (!waypoints || waypoints.length < 2) return null;
    const ck = buildLegCacheKey(waypoints);
    if (trState.roadCache.has(ck)) return trState.roadCache.get(ck);

    // If start and end are virtually the same spot (no vias), skip API call
    if (waypoints.length === 2) {
      const dm = haversine(waypoints[0], waypoints[1]) || 0;
      if (dm < 25) {
        const trivial = {
          pts: [[waypoints[0].lat, waypoints[0].lon], [waypoints[1].lat, waypoints[1].lon]],
          distanceKm: dm / 1000,
          durationMin: 0,
          roads: ['Same location'],
          isRoad: true
        };
        trState.roadCache.set(ck, trivial);
        return trivial;
      }
    }

    const coordParam = waypoints.map(p => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
    const query = `?overview=full&geometries=geojson&steps=true&alternatives=false`;

    for (const base of ROUTING_ENDPOINTS) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 9000) : null;
        const resp = await fetch(`${base}${coordParam}${query}`, ctrl ? { signal: ctrl.signal } : undefined);
        if (timer) clearTimeout(timer);
        if (!resp.ok) continue;
        const data = await resp.json();
        if (data && data.code === 'Ok' && data.routes && data.routes[0] && data.routes[0].geometry) {
          const route = data.routes[0];
          const geoCoords = route.geometry.coordinates || [];
          // Convert GeoJSON [lon, lat] -> [lat, lon]
          const pts = geoCoords.map(c => [c[1], c[0]]);
          // Extract clean road/street names
          const roadSet = new Set();
          for (const leg of (route.legs || [])) {
            for (const step of (leg.steps || [])) {
              const nm = [step.ref, step.name].filter(Boolean).join(' ').trim();
              if (nm && nm.length > 1 && !roadSet.has(nm)) roadSet.add(nm);
              if (roadSet.size >= 4) break;
            }
          }
          const result = {
            pts: pts.length >= 2 ? pts : waypoints.map(p => [p.lat, p.lon]),
            distanceKm: (route.distance || 0) / 1000,
            durationMin: Math.round((route.duration || 0) / 60),
            roads: [...roadSet],
            isRoad: true
          };
          trState.roadCache.set(ck, result);
          persistRoadCache();
          return result;
        }
      } catch {
        // Try next routing endpoint
      }
    }
    return null;
  }

  async function resolveRoadRoutesForTour(tour) {
    if (!tour || !tour.legs.length) {
      trState.routeStatus = 'idle';
      updateRouteStatusPill();
      return;
    }

    const reqId = ++trState.routeReqId;
    if (!trState.layers.roadRoute) {
      // Reset legs to direct GPS straight lines
      for (const leg of tour.legs) {
        leg.pts = [[leg.from.lat, leg.from.lon], ...(leg.vias || []).map(v => [v.lat, v.lon]), [leg.to.lat, leg.to.lon]];
        leg.roadKm = null;
        leg.durationMin = null;
        leg.roads = [];
        leg.isRoad = false;
      }
      recomputeTourRoadTotals(tour);
      trState.routeStatus = 'direct';
      updateRouteStatusPill();
      renderSummaryAndLegend(tour);
      renderItineraryTable(tour);
      drawMap();
      return;
    }

    trState.routeStatus = 'loading';
    updateRouteStatusPill();

    // Fetch legs with polite concurrency (3 parallel)
    let roadSuccessCount = 0;
    const legs = tour.legs;
    let cursor = 0;

    async function worker() {
      while (cursor < legs.length) {
        const i = cursor++;
        const leg = legs[i];
        const wps = [
          { lat: leg.from.lat, lon: leg.from.lon },
          ...(leg.vias || []).map(v => ({ lat: v.lat, lon: v.lon })),
          { lat: leg.to.lat, lon: leg.to.lon }
        ];
        const seg = await fetchRoadSegment(wps);
        if (reqId !== trState.routeReqId) return; // Stale request
        if (seg) {
          leg.pts = seg.pts;
          leg.roadKm = seg.distanceKm;
          leg.durationMin = seg.durationMin;
          leg.roads = seg.roads;
          leg.isRoad = true;
          roadSuccessCount++;
        } else {
          leg.pts = wps.map(p => [p.lat, p.lon]);
          leg.roadKm = null;
          leg.durationMin = null;
          leg.roads = [];
          leg.isRoad = false;
        }
        // Live progressive redraw as legs resolve!
        recomputeTourRoadTotals(tour);
        drawMap();
      }
    }

    const workers = [];
    const numWorkers = Math.min(3, legs.length);
    for (let w = 0; w < numWorkers; w++) workers.push(worker());
    await Promise.all(workers);

    if (reqId !== trState.routeReqId) return;
    recomputeTourRoadTotals(tour);
    trState.routeStatus = roadSuccessCount === legs.length ? 'road' : (roadSuccessCount > 0 ? 'partial' : 'direct');
    updateRouteStatusPill();
    renderSummaryAndLegend(tour);
    renderItineraryTable(tour);
    drawMap();
  }

  function recomputeTourRoadTotals(tour) {
    if (!tour) return;
    let cumRoad = 0;
    let totalMin = 0;
    let hasAnyRoad = false;
    if (tour.stops.length) {
      tour.stops[0].roadKm = 0;
      tour.stops[0].roadCumKm = 0;
      tour.stops[0].roadDurationMin = 0;
      tour.stops[0].roads = [];
      tour.stops[0].isRoadLeg = false;
    }
    for (const leg of tour.legs) {
      const kmUsed = leg.isRoad && leg.roadKm !== null ? leg.roadKm : leg.km;
      if (leg.isRoad) hasAnyRoad = true;
      cumRoad += kmUsed;
      totalMin += (leg.durationMin || 0);
      leg.to.roadKm = leg.isRoad ? leg.roadKm : null;
      leg.to.roadCumKm = cumRoad;
      leg.to.roadDurationMin = leg.isRoad ? leg.durationMin : null;
      leg.to.roads = leg.roads || [];
      leg.to.isRoadLeg = !!leg.isRoad;
    }
    tour.roadTotalKm = hasAnyRoad ? cumRoad : null;
    tour.roadTotalMin = hasAnyRoad ? totalMin : null;
  }

  function updateRouteStatusPill() {
    const pill = $('trRouteModePill');
    const resetBtn = $('trResetViasBtn');
    if (pill) {
      if (trState.routeStatus === 'loading') {
        pill.className = 'tr-route-pill tr-pill-loading';
        pill.textContent = '⏳ Routing along closest streets…';
      } else if (trState.routeStatus === 'road') {
        pill.className = 'tr-route-pill tr-pill-road';
        pill.textContent = '🛣 Snapped to Streets · Drag line handle to adjust';
      } else if (trState.routeStatus === 'partial') {
        pill.className = 'tr-route-pill tr-pill-partial';
        pill.textContent = '🛣 Partial Street Route (offline fallback on some legs)';
      } else if (trState.routeStatus === 'direct') {
        pill.className = 'tr-route-pill tr-pill-direct';
        pill.textContent = '📐 Direct GPS Line';
      } else {
        pill.className = 'tr-route-pill hidden';
      }
    }
    if (resetBtn) {
      const hasVias = !!(trState.tour && trState.tour.hasVias);
      resetBtn.classList.toggle('hidden', !hasVias);
    }
  }

  // ---------- Build Chronological Tour for an Employee-Day ----------
  function buildEmployeeTour(d) {
    if (!d) return null;
    const overrides = getDayOverrides(d);
    const dayVias = getDayVias(d);
    const stops = [];
    const missingItems = [];
    const masterMap = lookupMaster();
    const empOrders = allOrderRecords().filter(o => o._date === d._date && key(o._user) === key(d._user));
    const orderedOutletIds = new Set(empOrders.map(o => key(o._outletId)));

    // 1. Attendance Stop (reconciles UserPerformance.csv + Attendance.csv)
    const rawAttCoord = coord(d._attendanceLocation)
      || coord(val(d._raw, 'Attendance_Location', 'Location'))
      || coord(val(d._attendanceRaw, 'Location', 'Attendance_Location'));
    const ovAtt = overrides.attendance ? coord(overrides.attendance.coord) : null;
    const attCoord = ovAtt || rawAttCoord;
    const attPresent = d._attendance && key(d._attendance) !== 'absent';
    const beatName = val(d._raw, 'Working_Beat', 'Beat', 'Beat_Name') || val(d._attendanceRaw, 'Beat_Name', 'Beat') || '';
    if (attCoord) {
      const ctx = lookupGeoContext(attCoord.lat, attCoord.lon);
      stops.push({
        id: 'attendance',
        type: 'attendance',
        timeMin: d._attendanceTime ? (timeMinutes(d._attendanceTime) ?? -10) : -10,
        sortGroup: 0,
        timeLabel: timeDisplay(d._attendanceTime),
        name: 'Attendance Check-In',
        shortName: 'Attendance',
        subLabel: beatName || d._attendance || 'Marked',
        lat: attCoord.lat,
        lon: attCoord.lon,
        coordSource: ovAtt ? `Manual (${overrides.attendance.note})` : 'UserPerformance / Attendance GPS',
        isManual: !!ovAtt,
        state: ctx.state,
        district: ctx.district,
        city: ctx.city || d._attendanceCity || '',
        outletId: '',
        details: `Attendance: ${d._attendance || 'Marked'} · Beat: ${beatName || '—'}`
      });
    } else {
      missingItems.push({
        key: 'attendance',
        type: 'attendance',
        label: `Attendance Check-In (${timeDisplay(d._attendanceTime)})`,
        reason: attPresent ? 'Attendance GPS coordinates not available in report' : 'Attendance not marked / GPS missing'
      });
    }

    // 2. Newly Created Outlets on this Date by this Employee
    const empNameNorm = employeeKey(d._name);
    const empUserKey = key(d._user);
    const visitTimeByOutlet = new Map();
    for (const v of (d._allVisits || [])) {
      if (v._outletId && v._startMin !== null && v._startMin !== undefined) {
        const ok = key(v._outletId);
        if (!visitTimeByOutlet.has(ok) || v._startMin < visitTimeByOutlet.get(ok)) {
          visitTimeByOutlet.set(ok, v._startMin);
        }
      }
    }
    const newOutletsToday = [];
    const newOutletIdsSeen = new Set();
    if (typeof state !== 'undefined' && Array.isArray(state.master)) {
      for (const o of state.master) {
        const cDate = dateISO(val(o, 'Created Date', 'Created_Date'));
        if (cDate !== d._date) continue;
        const createdBy = val(o, 'Created By', 'Name');
        const createdUser = val(o, 'Username');
        const matchUser = (createdBy && employeeKey(createdBy) === empNameNorm) ||
                          (createdUser && key(createdUser).includes(empUserKey));
        if (!matchUser) continue;
        const oid = val(o, 'OutletId', 'Outlet_ID');
        if (newOutletIdsSeen.has(oid)) continue;
        newOutletIdsSeen.add(oid);
        const oc = coord(`${val(o, 'Outlet_Latitude')},${val(o, 'Outlet_Longitude')}`);
        newOutletsToday.push({ o, oid, oc, fallbackTime: visitTimeByOutlet.get(key(oid)) });
      }
    }
    for (const v of (d._allVisits || [])) {
      if (v._createdDate && dateISO(v._createdDate) === d._date && v._outletId && !newOutletIdsSeen.has(v._outletId)) {
        newOutletIdsSeen.add(v._outletId);
        const m = masterMap.get(v._outletId);
        const oc = m ? coord(`${val(m, 'Outlet_Latitude')},${val(m, 'Outlet_Longitude')}`) : coord(v._outletCoord || v._callCoord);
        newOutletsToday.push({ o: m || {}, oid: v._outletId, oc, fallbackName: v._outletName, fallbackTime: v._startMin });
      }
    }

    newOutletsToday.forEach((item, idx) => {
      const ovKey = `newOutlet_${item.oid || idx}`;
      const ovC = overrides[ovKey] ? coord(overrides[ovKey].coord) : null;
      const c = ovC || item.oc;
      const oName = val(item.o, 'Outlet Name', 'Outlet_Name') || item.fallbackName || `New Outlet ${item.oid}`;
      if (c) {
        const ctx = lookupGeoContext(c.lat, c.lon);
        stops.push({
          id: ovKey,
          type: 'newOutlet',
          timeMin: item.fallbackTime !== undefined && item.fallbackTime !== null ? item.fallbackTime - 0.5 : (d._attendanceTime ? (timeMinutes(d._attendanceTime) ?? 540) + 1 : 540),
          sortGroup: 1,
          timeLabel: item.fallbackTime ? clockLabel(item.fallbackTime) : dateLabel(d._date),
          name: oName,
          shortName: oName.length > 18 ? oName.slice(0, 17) + '…' : oName,
          subLabel: `New Outlet Added · ID ${item.oid}`,
          lat: c.lat,
          lon: c.lon,
          coordSource: ovC ? `Manual (${overrides[ovKey].note})` : 'Outlet Master GPS',
          isManual: !!ovC,
          state: titleCase(val(item.o, 'State_Name')) || ctx.state,
          district: titleCase(val(item.o, 'District_Name')) || ctx.district,
          city: titleCase(val(item.o, 'City_Name')) || ctx.city,
          outletId: item.oid,
          details: `Newly onboarded on ${dateLabel(d._date)} · Beat: ${val(item.o, 'Beat Name') || '—'}`
        });
      } else {
        missingItems.push({
          key: ovKey,
          type: 'newOutlet',
          label: `New Outlet: ${oName} (ID ${item.oid})`,
          reason: 'Outlet coordinates missing in Outlet Master'
        });
      }
    });

    // 3. Chronological Outlet Visits
    const orderedVisits = [...(d._allVisits || [])].sort((a, b) => (a._startMin ?? 9999) - (b._startMin ?? 9999));
    const visitedOutletIds = new Set();
    orderedVisits.forEach((v, idx) => {
      if (v._outletId) visitedOutletIds.add(key(v._outletId));
      const isPjp = key(val(v, 'Pjp_Outlet')) === 'yes';
      const isProductive = !!(v._orderFlag || (v._orderAmount && v._orderAmount > 0) || (v._outletId && orderedOutletIds.has(key(v._outletId))));
      const stopType = isPjp
        ? (isProductive ? 'pjpProductive' : 'pjpNonProductive')
        : (isProductive ? 'nonPjpProductive' : 'nonPjpNonProd');

      const ovKey = `visit_${idx}_${v._outletId || idx}`;
      const ovC = overrides[ovKey] ? coord(overrides[ovKey].coord) : null;
      const callC = coord(v._callCoord);
      const orderC = coord(v._orderCoord);
      const outletC = coord(v._outletCoord);
      const finalC = ovC || callC || orderC || outletC;
      const coordSource = ovC ? `Manual (${overrides[ovKey].note})`
        : callC ? 'Start Call GPS'
        : orderC ? 'Order Call GPS'
        : outletC ? 'Outlet Master GPS (Call GPS missing)' : '';

      if (finalC) {
        const ctx = lookupGeoContext(finalC.lat, finalC.lon);
        const dur = val(v, 'Time_Spent_hh:mm:ss') || '—';
        const oName = v._outletName || `Outlet ${v._outletId}`;
        stops.push({
          id: ovKey,
          type: stopType,
          timeMin: v._startMin ?? (600 + idx),
          sortGroup: 1,
          timeLabel: v._start ? timeDisplay(v._start) : '—',
          endLabel: v._end ? timeDisplay(v._end) : '',
          name: oName,
          shortName: oName.length > 18 ? oName.slice(0, 17) + '…' : oName,
          subLabel: `${isPjp ? 'PJP' : 'Non-PJP'} · ${isProductive ? 'Productive' : 'Non-Productive'} · ${v._grade || 'Unverified'}`,
          lat: finalC.lat,
          lon: finalC.lon,
          coordSource,
          isManual: !!ovC,
          state: titleCase(v._state) || ctx.state,
          district: titleCase(v._district) || ctx.district,
          city: titleCase(v._city) || ctx.city,
          outletId: v._outletId,
          isNewOutlet: !!v._isNewOutlet,
          isGeoVerified: ['Gold', 'Silver'].includes(v._grade) && v._callType === 'Physical',
          duration: dur,
          orderAmount: v._orderAmount || 0,
          distanceFromOutlet: v._distance,
          details: `Time spent: ${dur} · Dist to Outlet: ${v._distance !== null && v._distance !== undefined ? Math.round(v._distance) + ' m' : '—'} · Call: ${v._callType || 'Unknown'}${v._orderAmount ? ` · Order ₹${v._orderAmount.toLocaleString('en-IN')}` : ''}`
        });
      } else {
        missingItems.push({
          key: ovKey,
          type: stopType,
          label: `Outlet Visit: ${v._outletName || v._outletId} (${v._start ? timeDisplay(v._start) : 'No time'})`,
          reason: 'Call GPS and Outlet Master GPS are both missing'
        });
      }
    });

    // 4. Standalone Stock Audit / Activities
    const empKeyStd = stockAuditEmployeeKey(d._name);
    const extraAudits = (model.stockAudits || []).filter(a =>
      a._date === d._date && stockAuditEmployeeKey(a._name) === empKeyStd && !visitedOutletIds.has(key(a._outletId))
    );
    extraAudits.forEach((a, idx) => {
      const m = masterMap.get(a._outletId);
      const ovKey = `activity_${a._outletId || idx}`;
      const ovC = overrides[ovKey] ? coord(overrides[ovKey].coord) : null;
      const c = ovC || (m ? coord(`${val(m, 'Outlet_Latitude')},${val(m, 'Outlet_Longitude')}`) : null);
      if (c) {
        const ctx = lookupGeoContext(c.lat, c.lon);
        const oName = a._outlet || `Outlet ${a._outletId}`;
        stops.push({
          id: ovKey,
          type: 'activity',
          timeMin: timeMinutes(a._time) ?? (720 + idx),
          sortGroup: 1,
          timeLabel: a._time ? timeDisplay(a._time) : '—',
          name: oName,
          shortName: oName.length > 18 ? oName.slice(0, 17) + '…' : oName,
          subLabel: `Stock Audit Activity · ${a._skuCount} SKUs`,
          lat: c.lat,
          lon: c.lon,
          coordSource: ovC ? `Manual (${overrides[ovKey].note})` : 'Outlet Master GPS',
          isManual: !!ovC,
          state: titleCase(val(m, 'State_Name')) || ctx.state,
          district: titleCase(val(m, 'District_Name')) || ctx.district,
          city: titleCase(val(m, 'City_Name')) || ctx.city,
          outletId: a._outletId,
          details: `Stock Audit (${a._status}) · ${a._skuCount} unique SKUs`
        });
      }
    });

    // 4b. First/Last Call Location Tracking fallback from UserPerformance.csv when outlet_time_spent has no visit rows
    if (!orderedVisits.length && d._raw) {
      const fcLat = val(d._raw, 'First_Call_latitude'), fcLon = val(d._raw, 'First_Call_longitude');
      const lcLat = val(d._raw, 'Last_Call_latitude'), lcLon = val(d._raw, 'Last_Call_longitude');
      const fcC = (fcLat && fcLon) ? coord(`${fcLat},${fcLon}`) : null;
      const lcC = (lcLat && lcLon) ? coord(`${lcLat},${lcLon}`) : null;
      if (fcC) {
        const ctx = lookupGeoContext(fcC.lat, fcC.lon);
        stops.push({
          id: 'loc_first_call',
          type: 'locationTrack',
          timeMin: timeMinutes(d._firstCall) ?? 660,
          sortGroup: 1,
          timeLabel: timeDisplay(d._firstCall),
          name: 'First Call GPS Point',
          shortName: 'First Call',
          subLabel: 'Location Tracking · UserPerformance',
          lat: fcC.lat,
          lon: fcC.lon,
          coordSource: 'UserPerformance First_Call GPS',
          isManual: false,
          state: ctx.state,
          district: ctx.district,
          city: ctx.city,
          outletId: '',
          details: `Reported TC: ${d._totalCalls ?? '—'} · PC: ${d._productive ?? '—'}`
        });
      }
      if (lcC && (!fcC || (haversine(fcC, lcC) || 0) > 30)) {
        const ctx = lookupGeoContext(lcC.lat, lcC.lon);
        stops.push({
          id: 'loc_last_call',
          type: 'locationTrack',
          timeMin: timeMinutes(d._lastCall) ?? 960,
          sortGroup: 1,
          timeLabel: timeDisplay(d._lastCall),
          name: 'Last Call GPS Point',
          shortName: 'Last Call',
          subLabel: 'Location Tracking · UserPerformance',
          lat: lcC.lat,
          lon: lcC.lon,
          coordSource: 'UserPerformance Last_Call GPS',
          isManual: false,
          state: ctx.state,
          district: ctx.district,
          city: ctx.city,
          outletId: '',
          details: `Last call recorded at ${timeDisplay(d._lastCall)}`
        });
      }
    }

    // 5. EOD Stop (from UserPerformance.csv EOD_Location or Attendance.csv / Manual Override)
    const rawEodCoord = coord(d._eodLocation)
      || coord(val(d._raw, 'EOD_Location'))
      || coord(val(d._attendanceRaw, 'EOD_Location'));
    const ovEod = overrides.eod ? coord(overrides.eod.coord) : null;
    const eodCoord = ovEod || rawEodCoord;
    if (eodCoord) {
      const ctx = lookupGeoContext(eodCoord.lat, eodCoord.lon);
      stops.push({
        id: 'eod',
        type: 'eod',
        timeMin: d._eod ? (timeMinutes(d._eod) ?? 1440) : 1440,
        sortGroup: 2,
        timeLabel: d._eod ? timeDisplay(d._eod) : 'EOD (Manual)',
        name: 'End of Day (EOD)',
        shortName: 'EOD',
        subLabel: d._eodComment || (d._eod ? 'EOD Submitted' : 'Manual EOD'),
        lat: eodCoord.lat,
        lon: eodCoord.lon,
        coordSource: ovEod ? `Manual (${overrides.eod.note})` : 'UserPerformance EOD GPS',
        isManual: !!ovEod,
        state: ctx.state,
        district: ctx.district,
        city: ctx.city || '',
        outletId: '',
        details: `EOD Time: ${timeDisplay(d._eod)} · Remarks: ${d._eodComment || '—'}`
      });
    } else {
      missingItems.push({
        key: 'eod',
        type: 'eod',
        label: `End of Day (EOD${d._eod ? ' · ' + timeDisplay(d._eod) : ' · Time Missing'})`,
        reason: 'EOD GPS coordinates are missing for this employee-day'
      });
    }

    stops.sort((a, b) => a.sortGroup - b.sortGroup || (a.timeMin - b.timeMin));

    let cumulativeKm = 0;
    const legs = [];
    stops.forEach((s, i) => {
      s.seq = i + 1;
      s.roadKm = null;
      s.roadCumKm = null;
      s.roadDurationMin = null;
      s.roads = [];
      s.isRoadLeg = false;
      if (i === 0) {
        s.legKm = 0;
        s.cumKm = 0;
        s.bearing = null;
        s.compass = 'START';
      } else {
        const prev = stops[i - 1];
        const legKey = `${prev.id}->${s.id}`;
        const vias = Array.isArray(dayVias[legKey]) ? dayVias[legKey] : [];
        const distM = haversine({ lat: prev.lat, lon: prev.lon }, { lat: s.lat, lon: s.lon }) || 0;
        const km = distM / 1000;
        cumulativeKm += km;
        const brg = distM > 2 ? bearingDeg({ lat: prev.lat, lon: prev.lon }, { lat: s.lat, lon: s.lon }) : null;
        s.legKm = km;
        s.cumKm = cumulativeKm;
        s.bearing = brg;
        s.compass = brg !== null ? `${compassDir(brg)} (${Math.round(brg)}°)` : 'Same spot';
        legs.push({
          idx: i - 1,
          legKey,
          from: prev,
          to: s,
          vias,
          pts: [[prev.lat, prev.lon], ...vias.map(v => [v.lat, v.lon]), [s.lat, s.lon]],
          km,
          distM,
          roadKm: null,
          durationMin: null,
          roads: [],
          isRoad: false,
          bearing: brg,
          compass: compassDir(brg)
        });
      }
    });

    const counts = {
      attendance: stops.filter(s => s.type === 'attendance').length,
      pjpProductive: stops.filter(s => s.type === 'pjpProductive').length,
      pjpNonProductive: stops.filter(s => s.type === 'pjpNonProductive').length,
      nonPjpProductive: stops.filter(s => s.type === 'nonPjpProductive').length,
      nonPjpNonProd: stops.filter(s => s.type === 'nonPjpNonProd').length,
      newOutlet: stops.filter(s => s.type === 'newOutlet').length,
      locationTrack: stops.filter(s => s.type === 'locationTrack').length,
      activity: stops.filter(s => s.type === 'activity').length,
      eod: stops.filter(s => s.type === 'eod').length
    };

    const callStops = stops.filter(s => ['pjpProductive', 'pjpNonProductive', 'nonPjpProductive', 'nonPjpNonProd'].includes(s.type));
    const uniqueVisitOutlets = new Set(callStops.map(s => s.outletId || s.name)).size;
    const geoVerifiedOutlets = new Set(callStops.filter(s => s.isGeoVerified).map(s => s.outletId || s.name)).size;
    const activeStates = new Set(stops.map(s => (s.state || '').toLowerCase()).filter(Boolean));

    return {
      day: d,
      stops,
      legs,
      missingItems,
      counts,
      activeStates,
      gpsTotalKm: cumulativeKm,
      roadTotalKm: null,
      roadTotalMin: null,
      reportedKm: d._distanceTravelled,
      totalCalls: callStops.length,
      totalActivities: counts.activity,
      totalNewOutlets: counts.newOutlet,
      totalUniqueOutlets: uniqueVisitOutlets,
      totalGeoOutlets: geoVerifiedOutlets,
      hasOverrides: Object.keys(overrides).length > 0,
      hasVias: Object.keys(dayVias).length > 0
    };
  }

  // ---------- Viewport Fitting & Camera Helpers ----------
  function fitPoints(points, paddingRatio = 0.2, minSpanDeg = 0.035) {
    if (!points || !points.length) { fitIndia(); return; }
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const p of points) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    if (maxLat - minLat < minSpanDeg) {
      const mid = (minLat + maxLat) / 2;
      minLat = mid - minSpanDeg / 2;
      maxLat = mid + minSpanDeg / 2;
    }
    if (maxLon - minLon < minSpanDeg) {
      const mid = (minLon + maxLon) / 2;
      minLon = mid - minSpanDeg / 2;
      maxLon = mid + minSpanDeg / 2;
    }
    const tl = latLonToMerc(maxLat, minLon);
    const br = latLonToMerc(minLat, maxLon);
    const dx = Math.max(br.x - tl.x, 1e-6);
    const dy = Math.max(br.y - tl.y, 1e-6);
    const padFactor = 1 - paddingRatio * 2;
    const scaleX = (trState.viewport.w * padFactor) / dx;
    const scaleY = (trState.viewport.h * padFactor) / dy;
    trState.view.cx = (tl.x + br.x) / 2;
    trState.view.cy = (tl.y + br.y) / 2;
    trState.view.scale = Math.max(600, Math.min(2500000, Math.min(scaleX, scaleY)));
  }

  function fitIndia() {
    const b = ensureGeoIndex().bounds;
    fitPoints([{ lat: b.minLat, lon: b.minLon }, { lat: b.maxLat, lon: b.maxLon }], 0.06, 10);
  }

  function fitRoute() {
    if (trState.tour && trState.tour.stops.length) {
      const pts = [...trState.tour.stops];
      for (const leg of (trState.tour.legs || [])) {
        for (const p of (leg.pts || [])) pts.push({ lat: p[0], lon: p[1] });
      }
      fitPoints(pts, 0.2, 0.045);
    } else {
      fitIndia();
    }
  }

  function fitStateByCode(code) {
    const geo = ensureGeoIndex();
    const st = geo.states.find(s => s.code === code);
    if (st && st.poly.length) {
      fitPoints(st.poly.map(p => ({ lat: p[0], lon: p[1] })), 0.12, 1.0);
      drawMap();
    }
  }

  function fitRouteState() {
    const geo = ensureGeoIndex();
    if (trState.tour && trState.tour.stops.length) {
      const first = trState.tour.stops[0];
      const st = geo.states.find(s => s.name.toLowerCase() === (first.state || '').toLowerCase() || pointInPoly(first.lat, first.lon, s.poly));
      if (st && st.poly.length) {
        fitPoints(st.poly.map(p => ({ lat: p[0], lon: p[1] })), 0.12, 1.5);
        return;
      }
    }
    fitIndia();
  }

  function fitRouteDistrict() {
    if (trState.tour && trState.tour.stops.length) fitPoints(trState.tour.stops, 0.25, 0.28);
    else fitIndia();
  }

  function zoomBy(factor, anchorSx, anchorSy) {
    const oldScale = trState.view.scale;
    const newScale = Math.max(600, Math.min(3500000, oldScale * factor));
    if (anchorSx !== undefined && anchorSy !== undefined) {
      const mx = trState.view.cx + (anchorSx - trState.viewport.w / 2) / oldScale;
      const my = trState.view.cy + (anchorSy - trState.viewport.h / 2) / oldScale;
      trState.view.scale = newScale;
      trState.view.cx = mx - (anchorSx - trState.viewport.w / 2) / newScale;
      trState.view.cy = my - (anchorSy - trState.viewport.h / 2) / newScale;
    } else {
      trState.view.scale = newScale;
    }
    drawMap();
  }

  // ---------- Online Slippy Map Tile Layer ----------
  function renderStreetTileImages(W, H) {
    if (!trState.layers.streetTiles) return '';
    const z = Math.max(4, Math.min(17, Math.round(Math.log2(trState.view.scale / 256))));
    const n = Math.pow(2, z);
    const tilePx = trState.view.scale / n;
    const minMx = trState.view.cx - (W / 2) / trState.view.scale;
    const maxMx = trState.view.cx + (W / 2) / trState.view.scale;
    const minMy = trState.view.cy - (H / 2) / trState.view.scale;
    const maxMy = trState.view.cy + (H / 2) / trState.view.scale;

    const txMin = Math.max(0, Math.floor(minMx * n));
    const txMax = Math.min(n - 1, Math.floor(maxMx * n));
    const tyMin = Math.max(0, Math.floor(minMy * n));
    const tyMax = Math.min(n - 1, Math.floor(maxMy * n));

    if ((txMax - txMin + 1) * (tyMax - tyMin + 1) > 48) return '';
    const imgs = [];
    for (let tx = txMin; tx <= txMax; tx++) {
      for (let ty = tyMin; ty <= tyMax; ty++) {
        const sx = (tx / n - trState.view.cx) * trState.view.scale + W / 2;
        const sy = (ty / n - trState.view.cy) * trState.view.scale + H / 2;
        const url = `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
        imgs.push(`<image href="${url}" x="${sx.toFixed(1)}" y="${sy.toFixed(1)}" width="${(tilePx + 0.6).toFixed(1)}" height="${(tilePx + 0.6).toFixed(1)}" preserveAspectRatio="none"/>`);
      }
    }
    return `<g class="tr-tiles" opacity="0.95">${imgs.join('')}</g>`;
  }

  // ---------- India Overview Inset Mini-Map ----------
  function drawMiniMap(W, H, tlLL, brLL) {
    const mini = $('trMiniMapSvg');
    if (!mini) return;
    const geo = ensureGeoIndex();
    const mw = 132, mh = 148;
    mini.setAttribute('viewBox', `0 0 ${mw} ${mh}`);
    const b = geo.bounds;
    const tlM = latLonToMerc(b.maxLat, b.minLon);
    const brM = latLonToMerc(b.minLat, b.maxLon);
    const dx = brM.x - tlM.x, dy = brM.y - tlM.y;
    const pad = 8;
    const sc = Math.min((mw - pad * 2) / dx, (mh - pad * 2) / dy);
    const ox = (mw - dx * sc) / 2;
    const oy = (mh - dy * sc) / 2;
    const projMini = (la, lo) => {
      const m = latLonToMerc(la, lo);
      return { x: ox + (m.x - tlM.x) * sc, y: oy + (m.y - tlM.y) * sc };
    };

    const activeStates = trState.tour?.activeStates || new Set();
    const polys = geo.states.map(st => {
      const pts = st.poly.map(([la, lo]) => {
        const p = projMini(la, lo);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ');
      const isAct = activeStates.has(st.name.toLowerCase());
      return `<polygon points="${pts}" fill="${isAct ? '#bfdbfe' : '#f1ebdc'}" stroke="${isAct ? '#2563eb' : '#94a3b8'}" stroke-width="${isAct ? 0.9 : 0.45}"/>`;
    }).join('');

    const vpTL = projMini(tlLL.lat, tlLL.lon);
    const vpBR = projMini(brLL.lat, brLL.lon);
    const rx = Math.max(2, Math.min(mw - 8, vpTL.x));
    const ry = Math.max(2, Math.min(mh - 8, vpTL.y));
    const rw = Math.max(6, Math.min(mw - rx - 2, vpBR.x - vpTL.x));
    const rh = Math.max(6, Math.min(mh - ry - 2, vpBR.y - vpTL.y));

    let routeDot = '';
    if (trState.tour && trState.tour.stops.length) {
      const s0 = trState.tour.stops[0];
      const dp = projMini(s0.lat, s0.lon);
      routeDot = `<circle cx="${dp.x.toFixed(1)}" cy="${dp.y.toFixed(1)}" r="3" fill="#e11d48" stroke="#ffffff" stroke-width="1"/>`;
    }

    mini.innerHTML = `
      <rect x="0" y="0" width="${mw}" height="${mh}" fill="#dbeefe"/>
      ${polys}
      <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="rgba(225,29,72,0.14)" stroke="#e11d48" stroke-width="1.3" rx="1.5"/>
      ${routeDot}
      <text x="6" y="13" font-size="8" font-weight="800" fill="#334155" letter-spacing="0.6">INDIA LOCATOR</text>
    `;

    mini._invMini = (mx, my) => {
      const normX = tlM.x + (mx - ox) / sc;
      const normY = tlM.y + (my - oy) / sc;
      return mercToLatLon(normX, normY);
    };
  }

  // ---------- Main Cartographic SVG Map Renderer ----------
  function computeScaleBar() {
    const center = mercToLatLon(trState.view.cx, trState.view.cy);
    const metersPerWorldPx = (40075016.686 * Math.cos(center.lat * Math.PI / 180)) / trState.view.scale;
    const targetMeters = metersPerWorldPx * 110;
    const niceSteps = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000];
    let chosen = niceSteps[0];
    for (const s of niceSteps) if (s <= targetMeters * 1.4) chosen = s;
    const px = Math.max(28, Math.round(chosen / metersPerWorldPx));
    const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
    return { px, label };
  }

  function drawMap() {
    const svg = $('trMapSvg');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width > 100 && rect.height > 100) {
      trState.viewport.w = Math.round(rect.width);
      trState.viewport.h = Math.round(rect.height);
    }
    const W = trState.viewport.w, H = trState.viewport.h;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const geo = ensureGeoIndex();
    const tlLL = screenToLatLon(0, 0);
    const brLL = screenToLatLon(W, H);
    const spanLon = Math.abs(brLL.lon - tlLL.lon);
    const isStreetMode = trState.layers.streetTiles;
    const inView = (lat, lon, pad = 0.6) =>
      lat >= brLL.lat - pad && lat <= tlLL.lat + pad && lon >= tlLL.lon - pad && lon <= brLL.lon + pad;

    const parts = [];

    parts.push(`<defs>
      <filter id="trPinShadow" x="-40%" y="-30%" width="180%" height="180%">
        <feDropShadow dx="0" dy="2.5" stdDeviation="2.4" flood-color="#0f172a" flood-opacity="0.34"/>
      </filter>
      <filter id="trCoastShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="2" stdDeviation="3.5" flood-color="#6495c4" flood-opacity="0.35"/>
      </filter>
      <linearGradient id="trSeaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#d7ecfc"/>
        <stop offset="50%" stop-color="#cde5f8"/>
        <stop offset="100%" stop-color="#c0dcf4"/>
      </linearGradient>
      <radialGradient id="trUrbanGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#e9dec8" stop-opacity="0.72"/>
        <stop offset="70%" stop-color="#efe6d4" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#efe6d4" stop-opacity="0"/>
      </radialGradient>
    </defs>`);

    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#trSeaGrad)"/>`);

    if (!isStreetMode && spanLon > 12) {
      const arab = projectToScreen(15.5, 69.2);
      const bengal = projectToScreen(14.8, 88.2);
      const indOc = projectToScreen(7.4, 78.5);
      parts.push(`<g class="tr-water-labels" pointer-events="none" font-style="italic" font-weight="700" letter-spacing="2.4" fill="#6b9bc2" opacity="0.72" font-size="11">
        <text x="${arab.x.toFixed(1)}" y="${arab.y.toFixed(1)}" text-anchor="middle">ARABIAN SEA</text>
        <text x="${bengal.x.toFixed(1)}" y="${bengal.y.toFixed(1)}" text-anchor="middle">BAY OF BENGAL</text>
        <text x="${indOc.x.toFixed(1)}" y="${indOc.y.toFixed(1)}" text-anchor="middle">INDIAN OCEAN</text>
      </g>`);
    }

    // Layer 1: Offline Indian States Polygons (always rendered underneath so offline fallback is seamless!)
    const activeStates = trState.tour?.activeStates || new Set();
    if (trState.layers.states) {
      const statePolys = [];
      const stateLabels = [];
      for (const st of geo.states) {
        const pts = st.poly.map(([la, lo]) => {
          const p = projectToScreen(la, lo);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        }).join(' ');
        const isActive = activeStates.has(st.name.toLowerCase());
        const fillVal = isActive && spanLon > 3 ? '#f7eed8' : st.fill;
        const strokeVal = isActive ? '#8d7a5c' : '#bca989';
        statePolys.push(`<polygon points="${pts}" fill="${fillVal}" stroke="${strokeVal}" stroke-width="${spanLon > 10 ? 1.0 : 1.5}" stroke-linejoin="round"><title>${esc(st.name)} · Capital: ${esc(st.capital)} (${esc(st.zone)} Zone)</title></polygon>`);

        if (!isStreetMode && spanLon > 1.0) {
          const lp = projectToScreen(st.label[0], st.label[1]);
          if (lp.x > 16 && lp.x < W - 16 && lp.y > 16 && lp.y < H - 16) {
            const fs = spanLon > 20 ? 9 : spanLon > 10 ? 10.5 : 13;
            const labelTxt = spanLon > 24 ? st.code : st.name.toUpperCase();
            stateLabels.push(`<text x="${lp.x.toFixed(1)}" y="${lp.y.toFixed(1)}" text-anchor="middle" font-size="${fs}" font-weight="800" letter-spacing="1.1" fill="${isActive ? '#475569' : '#857458'}" opacity="${spanLon > 4.5 ? 0.84 : 0.42}" pointer-events="none">${esc(labelTxt)}</text>`);
          }
        }
      }
      parts.push(`<g class="tr-states" ${!isStreetMode && spanLon > 6 ? 'filter="url(#trCoastShadow)"' : ''}>${statePolys.join('')}</g>`);
      if (stateLabels.length) parts.push(`<g class="tr-state-labels">${stateLabels.join('')}</g>`);
    }

    // Online Street Tiles Overlay (when enabled; sits neatly above offline base & below routes/pins)
    if (isStreetMode) {
      parts.push(renderStreetTileImages(W, H));
    }

    // Subtle Graticule Grid (offline vector mode)
    if (!isStreetMode) {
      const gridStep = spanLon > 15 ? 4 : spanLon > 5 ? 1 : spanLon > 1.5 ? 0.25 : spanLon > 0.35 ? 0.05 : 0.01;
      const gStartLat = Math.floor(brLL.lat / gridStep) * gridStep;
      const gStartLon = Math.floor(tlLL.lon / gridStep) * gridStep;
      const gridLines = [];
      for (let la = gStartLat; la <= tlLL.lat + gridStep; la += gridStep) {
        const p = projectToScreen(la, tlLL.lon);
        if (p.y >= 0 && p.y <= H) {
          gridLines.push(`<line x1="0" y1="${p.y.toFixed(1)}" x2="${W}" y2="${p.y.toFixed(1)}" stroke="#b8a990" stroke-opacity="0.22" stroke-width="0.65" stroke-dasharray="3,5"/>`);
          gridLines.push(`<text x="6" y="${(p.y - 3).toFixed(1)}" font-size="8.5" fill="#7c6d54" opacity="0.65">${la.toFixed(gridStep < 0.1 ? 2 : 1)}°N</text>`);
        }
      }
      for (let lo = gStartLon; lo <= brLL.lon + gridStep; lo += gridStep) {
        const p = projectToScreen(tlLL.lat, lo);
        if (p.x >= 0 && p.x <= W) {
          gridLines.push(`<line x1="${p.x.toFixed(1)}" y1="0" x2="${p.x.toFixed(1)}" y2="${H}" stroke="#b8a990" stroke-opacity="0.22" stroke-width="0.65" stroke-dasharray="3,5"/>`);
          gridLines.push(`<text x="${(p.x + 4).toFixed(1)}" y="${H - 30}" font-size="8.5" fill="#7c6d54" opacity="0.65">${lo.toFixed(gridStep < 0.1 ? 2 : 1)}°E</text>`);
        }
      }
      parts.push(`<g class="tr-grid">${gridLines.join('')}</g>`);
    }

    // Layer 2: Districts (subtle overlay on both offline & street tiles)
    if (trState.layers.districts && spanLon < 13) {
      const distPolys = [];
      const distLabels = [];
      for (const dt of geo.districts) {
        if (!inView(dt.lat, dt.lon, 1.5)) continue;
        if (dt.hull && dt.hull.length >= 3) {
          const pts = dt.hull.map(([la, lo]) => {
            const p = projectToScreen(la, lo);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          }).join(' ');
          distPolys.push(`<polygon points="${pts}" fill="${isStreetMode ? '#2563eb' : '#dfcfa8'}" fill-opacity="${isStreetMode ? 0.04 : 0.28}" stroke="${isStreetMode ? '#3b82f6' : '#bda476'}" stroke-opacity="${isStreetMode ? 0.45 : 0.9}" stroke-width="1" stroke-dasharray="4,3"><title>${esc(dt.name)} District, ${esc(dt.state)} (${dt.count} outlets)</title></polygon>`);
        }
        const dp = projectToScreen(dt.lat, dt.lon);
        if (!isStreetMode && dp.x > 25 && dp.x < W - 25 && dp.y > 25 && dp.y < H - 35 && spanLon < 6.5) {
          distLabels.push(`<text x="${dp.x.toFixed(1)}" y="${(dp.y - 8).toFixed(1)}" text-anchor="middle" font-size="${spanLon < 1.2 ? 10.5 : 9.2}" font-weight="700" font-style="italic" fill="#80694c" opacity="0.78" stroke="#f8f5ee" stroke-width="2.5" paint-order="stroke" pointer-events="none">${esc(dt.name)} Dist.</text>`);
        }
      }
      parts.push(`<g class="tr-districts">${distPolys.join('')}${distLabels.join('')}</g>`);
    }

    // Layer 3 & 4: Offline Rivers, Urban Halos & Highways (when not using Street Tiles)
    if (!isStreetMode && spanLon < 2.2) {
      const halos = [];
      for (const c of geo.cities) {
        if (c.tier > 2 || !inView(c.lat, c.lon, 0.3)) continue;
        const p = projectToScreen(c.lat, c.lon);
        const r = Math.max(18, Math.min(95, (c.tier === 1 ? 0.09 : 0.045) * trState.view.scale / 360));
        halos.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}" fill="url(#trUrbanGlow)" pointer-events="none"/>`);
      }
      if (halos.length) parts.push(`<g class="tr-urban-zones">${halos.join('')}</g>`);
    }

    if (!isStreetMode && trState.layers.rivers) {
      const riverEls = [];
      for (const rv of geo.rivers) {
        const scrPts = rv.pts.map(([la, lo]) => projectToScreen(la, lo));
        const dStr = smoothPath(scrPts);
        const rw = spanLon > 10 ? 1.5 : spanLon > 2 ? 2.6 : 4.6;
        riverEls.push(`<path d="${dStr}" fill="none" stroke="#9ad0f5" stroke-width="${rw}" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"><title>${esc(rv.name)} River</title></path>`);
        if (spanLon < 6 && scrPts.length >= 2) {
          const mp = scrPts[Math.floor(scrPts.length / 2)];
          if (mp.x > 30 && mp.x < W - 30 && mp.y > 30 && mp.y < H - 40) {
            riverEls.push(`<text x="${(mp.x + 6).toFixed(1)}" y="${(mp.y - 4).toFixed(1)}" font-size="8.5" font-style="italic" font-weight="700" fill="#3b82b6" opacity="0.82" pointer-events="none">${esc(rv.name)}</text>`);
          }
        }
      }
      parts.push(`<g class="tr-rivers">${riverEls.join('')}</g>`);
    }

    if (!isStreetMode && trState.layers.highways) {
      const roadLines = [];
      if (spanLon < 2.0) {
        for (const ar of geo.arterials) {
          const scrPts = ar.pts.map(([la, lo]) => projectToScreen(la, lo));
          const dStr = smoothPath(scrPts);
          roadLines.push(`<path d="${dStr}" fill="none" stroke="#ffffff" stroke-width="4.2" stroke-opacity="0.72" stroke-linecap="round"/>`);
          roadLines.push(`<path d="${dStr}" fill="none" stroke="#f2c48d" stroke-width="2.2" stroke-opacity="0.9" stroke-linecap="round"/>`);
        }
      }
      for (const hw of geo.highways) {
        const scrPts = hw.pts.map(([la, lo]) => projectToScreen(la, lo));
        const dStr = smoothPath(scrPts);
        const strokeW = spanLon > 10 ? 1.4 : spanLon > 2 ? 2.4 : 3.6;
        roadLines.push(`<path d="${dStr}" fill="none" stroke="#ffffff" stroke-width="${strokeW + 1.8}" stroke-opacity="0.75" stroke-linecap="round" stroke-linejoin="round"/>`);
        roadLines.push(`<path d="${dStr}" fill="none" stroke="#e49b52" stroke-width="${strokeW}" stroke-opacity="0.88" stroke-linecap="round" stroke-linejoin="round"/>`);
        if (spanLon < 8 && scrPts.length >= 2) {
          const visPt = scrPts.find(p => p.x > 40 && p.x < W - 40 && p.y > 40 && p.y < H - 45);
          if (visPt) {
            roadLines.push(`<g pointer-events="none"><rect x="${(visPt.x - 16).toFixed(1)}" y="${(visPt.y - 8).toFixed(1)}" width="32" height="15" rx="3.5" fill="#fef3c7" stroke="#d97706" stroke-width="0.9"/><text x="${visPt.x.toFixed(1)}" y="${(visPt.y + 2.8).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="800" fill="#92400e">${esc(hw.name)}</text></g>`);
          }
        }
      }
      parts.push(`<g class="tr-highways">${roadLines.join('')}</g>`);
    }

    // Layer 5: Background Outlet Master Landmarks
    if (trState.layers.outlets && spanLon < 1.8) {
      const dotEls = [];
      let drawn = 0;
      for (const mp of geo.masterPoints) {
        if (!inView(mp.lat, mp.lon, 0.05)) continue;
        const p = projectToScreen(mp.lat, mp.lon);
        dotEls.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.4" fill="#475569" fill-opacity="0.48" stroke="#ffffff" stroke-width="0.7"><title>${esc(mp.name)} (${esc(mp.city || mp.district)})</title></circle>`);
        if (++drawn >= 450) break;
      }
      parts.push(`<g class="tr-master-outlets">${dotEls.join('')}</g>`);
    }

    // Layer 6: Offline Cities
    if (!isStreetMode && trState.layers.cities) {
      const cityEls = [];
      const placedBoxes = [];
      const maxTier = spanLon > 14 ? 1 : spanLon > 3.5 ? 2 : 3;
      for (const c of geo.cities) {
        if (c.tier > maxTier) continue;
        if (!inView(c.lat, c.lon, 0.2)) continue;
        const p = projectToScreen(c.lat, c.lon);
        if (p.x < 14 || p.x > W - 14 || p.y < 14 || p.y > H - 36) continue;
        const estW = c.name.length * 6.6 + 14;
        const box = { x1: p.x - estW / 2, x2: p.x + estW / 2, y1: p.y - 16, y2: p.y + 8 };
        if (placedBoxes.some(b => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2))) continue;
        placedBoxes.push(box);
        const r = c.tier === 1 ? 3.8 : c.tier === 2 ? 2.8 : 2.1;
        const fs = c.tier === 1 ? 12 : c.tier === 2 ? 10.8 : 9.8;
        const fw = c.tier === 1 ? 800 : c.tier === 2 ? 700 : 600;
        cityEls.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="#ffffff" stroke="#334155" stroke-width="1.3"/>`);
        cityEls.push(`<text x="${(p.x + r + 5).toFixed(1)}" y="${(p.y + 3.8).toFixed(1)}" font-size="${fs}" font-weight="${fw}" fill="#0f172a" stroke="#f8f5ee" stroke-width="3.2" paint-order="stroke" pointer-events="none">${esc(c.name)}</text>`);
      }
      parts.push(`<g class="tr-cities">${cityEls.join('')}</g>`);
    }

    // Layer 7: Street-Following Connected Employee Route + Draggable Handles + Numbered Pins
    const tour = trState.tour;
    if (tour && tour.stops.length) {
      const screenStops = tour.stops.map(s => ({ stop: s, p: projectToScreen(s.lat, s.lon) }));
      for (let i = 0; i < screenStops.length; i++) {
        let overlapCount = 0;
        for (let j = 0; j < i; j++) {
          if (Math.hypot(screenStops[i].p.x - screenStops[j].p.x, screenStops[i].p.y - screenStops[j].p.y) < 18) overlapCount++;
        }
        if (overlapCount > 0) {
          const angle = (overlapCount * 68 - 35) * Math.PI / 180;
          screenStops[i].dispX = screenStops[i].p.x + Math.cos(angle) * 22;
          screenStops[i].dispY = screenStops[i].p.y + Math.sin(angle) * 22;
          screenStops[i].isOffset = true;
        } else {
          screenStops[i].dispX = screenStops[i].p.x;
          screenStops[i].dispY = screenStops[i].p.y;
          screenStops[i].isOffset = false;
        }
      }

      const lineParts = [];
      const arrowParts = [];
      const legLabelParts = [];
      const handleParts = [];

      for (const leg of tour.legs) {
        const legPtsLL = (leg.pts && leg.pts.length >= 2)
          ? leg.pts
          : [[leg.from.lat, leg.from.lon], [leg.to.lat, leg.to.lon]];
        const scrPts = legPtsLL.map(([la, lo]) => projectToScreen(la, lo));
        const dPath = polylinePath(scrPts);
        const isHighlightedLeg = trState.selectedStopId === leg.to.id || trState.hoveredStopId === leg.to.id;
        const isRoad = leg.isRoad;

        // White casing + rich street-map royal blue core + animated directional flow dashes
        lineParts.push(`<path d="${dPath}" fill="none" stroke="#ffffff" stroke-width="${isHighlightedLeg ? 9 : 7.4}" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>`);
        lineParts.push(`<path d="${dPath}" fill="none" stroke="${isHighlightedLeg ? '#0284c7' : '#2563eb'}" stroke-width="${isHighlightedLeg ? 5.2 : 4.2}" stroke-linecap="round" stroke-linejoin="round" ${!isRoad && trState.layers.roadRoute ? 'stroke-dasharray="7,5"' : ''}/>`);
        lineParts.push(`<path class="tr-flow-line" d="${dPath}" fill="none" stroke="#bae6fd" stroke-width="1.6" stroke-dasharray="6,11" stroke-linecap="round" pointer-events="none"/>`);

        // Midpoint along actual curved road geometry
        const midInfo = polylinePointAndAngle(scrPts, 0.5);
        if (midInfo && midInfo.totalPx > 28) {
          // Place directional arrow slightly ahead of midpoint so it doesn't collide with drag handle
          const arrowInfo = polylinePointAndAngle(scrPts, 0.66) || midInfo;
          arrowParts.push(`<g transform="translate(${arrowInfo.x.toFixed(1)},${arrowInfo.y.toFixed(1)}) rotate(${arrowInfo.angle.toFixed(1)})" pointer-events="none"><polygon points="8,0 -5,-5.5 -2,0 -5,5.5" fill="${isHighlightedLeg ? '#0369a1' : '#1d4ed8'}" stroke="#ffffff" stroke-width="1.1"/></g>`);

          // Draggable midpoint handle to let the user move the line onto another street!
          if (midInfo.totalPx > 46 && trState.layers.roadRoute) {
            handleParts.push(`<g class="tr-leg-handle" data-leg-idx="${leg.idx}" transform="translate(${midInfo.x.toFixed(1)},${midInfo.y.toFixed(1)})" style="cursor:move">
              <circle r="11" fill="transparent"/>
              <circle r="5.5" fill="#ffffff" stroke="#1d4ed8" stroke-width="2.2"/>
              <circle r="2" fill="#2563eb"/>
              <title>Drag to move route onto a different street (${esc(leg.from.shortName || leg.from.name)} → ${esc(leg.to.shortName || leg.to.name)})</title>
            </g>`);
          }

          // Leg distance & road duration pill
          const shownKm = leg.isRoad && leg.roadKm !== null ? leg.roadKm : leg.km;
          if (midInfo.totalPx > 76 && shownKm >= 0.04) {
            const kmTxt = shownKm >= 1 ? `${shownKm.toFixed(1)} km` : `${Math.round(shownKm * 1000)} m`;
            const durTxt = leg.isRoad && leg.durationMin ? ` · ${leg.durationMin}m` : '';
            const txt = kmTxt + durTxt;
            const tw = txt.length * 5.7 + 14;
            const lx = midInfo.x;
            const ly = midInfo.y - 17;
            legLabelParts.push(`<g pointer-events="none"><rect x="${(lx - tw / 2).toFixed(1)}" y="${(ly - 9).toFixed(1)}" width="${tw.toFixed(1)}" height="17" rx="8.5" fill="rgba(255,255,255,0.96)" stroke="${isHighlightedLeg ? '#0284c7' : '#93c5fd'}" stroke-width="1.1"/><text x="${lx.toFixed(1)}" y="${(ly + 2.8).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="800" fill="#1e40af">${esc(txt)}</text></g>`);
          }
        }

        // Render user-placed custom via-point nodes (draggable & double-click to remove)
        (leg.vias || []).forEach((v, vi) => {
          const vp = projectToScreen(v.lat, v.lon);
          handleParts.push(`<g class="tr-via-node" data-leg-idx="${leg.idx}" data-via-idx="${vi}" transform="translate(${vp.x.toFixed(1)},${vp.y.toFixed(1)})" style="cursor:move">
            <circle r="11" fill="transparent"/>
            <circle r="6" fill="#f59e0b" stroke="#ffffff" stroke-width="2"/>
            <title>Custom route waypoint · Drag to move · Double-click to remove</title>
          </g>`);
        });
      }

      // Live elastic drag preview while moving a route line
      if (trState.draggingLeg && trState.draggingLeg.previewLat !== undefined) {
        const leg = tour.legs[trState.draggingLeg.legIdx];
        if (leg) {
          const a = projectToScreen(leg.from.lat, leg.from.lon);
          const m = projectToScreen(trState.draggingLeg.previewLat, trState.draggingLeg.previewLon);
          const b = projectToScreen(leg.to.lat, leg.to.lon);
          lineParts.push(`<polyline points="${a.x.toFixed(1)},${a.y.toFixed(1)} ${m.x.toFixed(1)},${m.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}" fill="none" stroke="#f59e0b" stroke-width="3.2" stroke-dasharray="6,5"/>`);
          handleParts.push(`<circle cx="${m.x.toFixed(1)}" cy="${m.y.toFixed(1)}" r="7" fill="#f59e0b" stroke="#ffffff" stroke-width="2.2" pointer-events="none"/>`);
        }
      }

      parts.push(`<g class="tr-route-lines">${lineParts.join('')}${arrowParts.join('')}${legLabelParts.join('')}${handleParts.join('')}</g>`);

      const tethers = screenStops.filter(s => s.isOffset).map(s =>
        `<line x1="${s.p.x.toFixed(1)}" y1="${s.p.y.toFixed(1)}" x2="${s.dispX.toFixed(1)}" y2="${s.dispY.toFixed(1)}" stroke="#475569" stroke-width="1.1" stroke-dasharray="2,2"/>`
      );
      if (tethers.length) parts.push(`<g class="tr-tethers">${tethers.join('')}</g>`);

      // Numbered Glossy Teardrop Pins + Stop Callouts
      const pinEls = [];
      const calloutBoxes = [];
      for (const item of screenStops) {
        const s = item.stop;
        const st = STOP_TYPES[s.type] || STOP_TYPES.activity;
        const isSel = trState.selectedStopId === s.id;
        const sc = isSel ? 1.26 : 1;

        let callout = '';
        if (trState.layers.labels && spanLon < 2.2) {
          const lbl = s.shortName || s.name;
          const cw = lbl.length * 5.8 + 14;
          const cx = item.dispX + 16;
          const cy = item.dispY - 24;
          const box = { x1: cx, x2: cx + cw, y1: cy - 9, y2: cy + 9 };
          const collides = calloutBoxes.some(b => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2));
          if (!collides || isSel || s.type === 'attendance' || s.type === 'eod') {
            calloutBoxes.push(box);
            callout = `<g pointer-events="none"><rect x="${cx.toFixed(1)}" y="${(cy - 9).toFixed(1)}" width="${cw.toFixed(1)}" height="18" rx="4" fill="rgba(255,255,255,0.95)" stroke="${st.color}" stroke-width="1"/><text x="${(cx + 6).toFixed(1)}" y="${(cy + 3.2).toFixed(1)}" font-size="9.2" font-weight="700" fill="#0f172a">${esc(lbl)}</text></g>`;
          }
        }

        pinEls.push(`${callout}<g class="tr-pin" data-stop-id="${esc(s.id)}" transform="translate(${item.dispX.toFixed(1)},${item.dispY.toFixed(1)}) scale(${sc})" style="cursor:pointer" filter="url(#trPinShadow)">
          ${isSel ? `<circle cx="0" cy="-19" r="19" fill="${st.color}" opacity="0.22"/>` : ''}
          <path d="M0,0 C-5.5,-8.5 -12.5,-14.5 -12.5,-21.5 A12.5,12.5 0 1,1 12.5,-21.5 C12.5,-14.5 5.5,-8.5 0,0 Z" fill="${st.color}" stroke="${isSel ? '#0f172a' : st.stroke}" stroke-width="${isSel ? 2.2 : 1.3}"/>
          <circle cx="-3.5" cy="-25.5" r="3" fill="#ffffff" opacity="0.22" pointer-events="none"/>
          <text x="0" y="-18" text-anchor="middle" font-size="10.5" font-weight="800" fill="${st.textColor}" pointer-events="none">${s.seq}</text>
          <title>#${s.seq} ${esc(st.label)}: ${esc(s.name)} (${esc(s.timeLabel)})</title>
        </g>`);
      }
      parts.push(`<g class="tr-pins">${pinEls.join('')}</g>`);

      // Road-Following Animated Tour Beacon
      if (trState.isPlaying && tour.legs.length >= 1) {
        const totalSegs = tour.legs.length;
        const segFloat = Math.min(totalSegs - 0.0001, trState.animProgress * totalSegs);
        const idx = Math.floor(segFloat);
        const t = segFloat - idx;
        const leg = tour.legs[idx];
        const geoPt = geoPointAtFraction(leg.pts, t);
        if (geoPt) {
          const bp = projectToScreen(geoPt.lat, geoPt.lon);
          parts.push(`<g pointer-events="none">
            <circle cx="${bp.x.toFixed(1)}" cy="${bp.y.toFixed(1)}" r="15" fill="#2563eb" opacity="0.25"/>
            <circle cx="${bp.x.toFixed(1)}" cy="${bp.y.toFixed(1)}" r="7" fill="#1d4ed8" stroke="#ffffff" stroke-width="2.4"/>
          </g>`);
        }
      }
    }

    svg.innerHTML = parts.join('');

    // Wire Pin clicks
    svg.querySelectorAll('.tr-pin').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        if (trState.pickTargetKey) return;
        selectStop(el.dataset.stopId, false);
      });
    });

    // Wire Draggable Leg Midpoint Handles & Via-Point Nodes
    svg.querySelectorAll('.tr-leg-handle').forEach(el => {
      el.addEventListener('mousedown', e => {
        if (e.button !== 0 || trState.pickTargetKey) return;
        e.stopPropagation();
        trState.draggingLeg = { legIdx: Number(el.dataset.legIdx), viaIdx: null };
        svg.style.cursor = 'move';
      });
    });

    svg.querySelectorAll('.tr-via-node').forEach(el => {
      el.addEventListener('mousedown', e => {
        if (e.button !== 0 || trState.pickTargetKey) return;
        e.stopPropagation();
        trState.draggingLeg = { legIdx: Number(el.dataset.legIdx), viaIdx: Number(el.dataset.viaIdx) };
        svg.style.cursor = 'move';
      });
      el.addEventListener('dblclick', e => {
        e.stopPropagation();
        if (!trState.tour) return;
        const leg = trState.tour.legs[Number(el.dataset.legIdx)];
        if (!leg) return;
        const vi = Number(el.dataset.viaIdx);
        const nextVias = (leg.vias || []).filter((_, idx) => idx !== vi);
        setLegVia(trState.tour.day, leg.legKey, nextVias);
        leg.vias = nextVias;
        trState.tour.hasVias = Object.keys(getDayVias(trState.tour.day)).length > 0;
        if (typeof showToast === 'function') showToast('Removed custom street waypoint and restored shortest street route.');
        resolveRoadRoutesForTour(trState.tour);
      });
    });

    const sb = computeScaleBar();
    const sbEl = $('trScaleBar');
    if (sbEl) sbEl.innerHTML = `<div class="tr-scale-line" style="width:${sb.px}px"></div><span>${esc(sb.label)}</span>`;
    drawMiniMap(W, H, tlLL, brLL);
  }

  // ---------- Stop Selection, Popup Card & Timeline Scrubber ----------
  function updateScrubberUI() {
    const bar = $('trScrubberBar');
    const slider = $('trScrubberSlider');
    const lbl = $('trScrubberLabel');
    if (!bar || !slider || !lbl) return;
    const stops = trState.tour?.stops || [];
    if (!stops.length) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    slider.min = 1;
    slider.max = stops.length;
    const curIdx = trState.selectedStopId ? stops.findIndex(s => s.id === trState.selectedStopId) : -1;
    slider.value = curIdx >= 0 ? curIdx + 1 : 1;
    if (curIdx >= 0) {
      const s = stops[curIdx];
      lbl.textContent = `Stop ${s.seq} of ${stops.length}: ${s.name} (${s.timeLabel})`;
    } else {
      lbl.textContent = `${stops.length} geo-located stop${stops.length === 1 ? '' : 's'} · Drag slider or step through tour`;
    }
  }

  function stepStop(delta) {
    const stops = trState.tour?.stops || [];
    if (!stops.length) return;
    const curIdx = trState.selectedStopId ? stops.findIndex(s => s.id === trState.selectedStopId) : -1;
    let nextIdx;
    if (curIdx === -1) nextIdx = delta > 0 ? 0 : stops.length - 1;
    else nextIdx = Math.max(0, Math.min(stops.length - 1, curIdx + delta));
    selectStop(stops[nextIdx].id, true);
  }

  function selectStop(stopId, shouldCenter = true) {
    trState.selectedStopId = stopId;
    const popup = $('trMapPopup');
    if (!trState.tour || !stopId) {
      if (popup) popup.classList.add('hidden');
      drawMap();
      highlightItineraryRow();
      updateScrubberUI();
      return;
    }
    const stop = trState.tour.stops.find(s => s.id === stopId);
    if (!stop) { if (popup) popup.classList.add('hidden'); return; }
    if (shouldCenter) {
      const m = latLonToMerc(stop.lat, stop.lon);
      trState.view.cx = m.x;
      trState.view.cy = m.y;
      if (trState.view.scale < 220000) trState.view.scale = 220000;
    }
    drawMap();
    highlightItineraryRow();
    updateScrubberUI();

    if (popup) {
      const st = STOP_TYPES[stop.type] || STOP_TYPES.activity;
      const locParts = [stop.city, stop.district, stop.state].filter(Boolean).join(', ') || 'Location resolved from GPS';
      const legDistVal = stop.seq === 1
        ? 'Start Point'
        : (stop.isRoadLeg && stop.roadKm !== null
            ? `${stop.roadKm.toFixed(2)} km by road${stop.roadDurationMin ? ` (~${stop.roadDurationMin} min)` : ''}`
            : (stop.legKm >= 1 ? `${stop.legKm.toFixed(2)} km (GPS)` : `${Math.round(stop.legKm * 1000)} m (GPS)`));
      const viaRoadNote = stop.roads && stop.roads.length ? `<div><small>Via Street / Road</small><b>${esc(stop.roads.slice(0, 3).join(' → '))}</b></div>` : '';
      popup.innerHTML = `
        <div class="tr-popup-head">
          <span class="tr-popup-seq" style="background:${st.color};color:${st.textColor};border:1px solid ${st.stroke}">#${stop.seq}</span>
          <div class="tr-popup-titles">
            <strong>${esc(stop.name)}${stop.isNewOutlet ? ' <span class="badge-new">NEW</span>' : ''}</strong>
            <span>${esc(st.label)} · ${esc(stop.timeLabel)}${stop.endLabel ? ' – ' + esc(stop.endLabel) : ''}</span>
          </div>
          <button type="button" class="tr-popup-close" id="trPopupClose" aria-label="Close popup">×</button>
        </div>
        <div class="tr-popup-grid">
          <div><small>Geo Place</small><b>${esc(locParts)}</b></div>
          <div><small>Coordinates</small><b>${stop.lat.toFixed(5)}, ${stop.lon.toFixed(5)}</b></div>
          <div><small>Leg Distance</small><b>${esc(legDistVal)}</b></div>
          <div><small>Cumulative / Bearing</small><b>${(stop.roadCumKm ?? stop.cumKm).toFixed(2)} km · ${esc(stop.compass)}</b></div>
          ${viaRoadNote}
        </div>
        <div class="tr-popup-foot">${esc(stop.details)} · <em>${esc(stop.coordSource)}</em></div>`;
      popup.classList.remove('hidden');
      $('trPopupClose')?.addEventListener('click', () => selectStop(null, false));
    }
  }

  function highlightItineraryRow() {
    document.querySelectorAll('#trItineraryTable tbody tr').forEach(tr => {
      tr.classList.toggle('tr-row-active', tr.dataset.stopId === trState.selectedStopId);
    });
  }

  // ---------- Pick-on-Map Mode for Missing Data ----------
  function setPickMode(slotKey, slotLabel) {
    trState.pickTargetKey = slotKey;
    trState.pickTargetLabel = slotLabel || '';
    const banner = $('trPickBanner');
    const svg = $('trMapSvg');
    if (slotKey) {
      if (banner) {
        banner.innerHTML = `<span>📍 <b>Click anywhere on the Street / India Map</b> to set coordinates for <b>${esc(slotLabel)}</b></span><button type="button" class="button button-ghost" id="trCancelPickBtn">Cancel</button>`;
        banner.classList.remove('hidden');
        $('trCancelPickBtn')?.addEventListener('click', () => setPickMode(null, ''));
      }
      if (svg) svg.style.cursor = 'crosshair';
      $('trMapViewport')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      if (banner) banner.classList.add('hidden');
      if (svg) svg.style.cursor = 'grab';
    }
  }

  // ---------- Road-Following Tour Animation ----------
  function stopTourAnimation() {
    trState.isPlaying = false;
    if (trState.animTimer) { clearInterval(trState.animTimer); trState.animTimer = null; }
    const btn = $('trPlayBtn');
    if (btn) btn.textContent = '▶ Play Tour';
  }

  function toggleTourAnimation() {
    if (trState.isPlaying) { stopTourAnimation(); drawMap(); return; }
    if (!trState.tour || trState.tour.stops.length < 2) {
      if (typeof showToast === 'function') showToast('At least 2 geo-located stops are needed to play the route tour.');
      return;
    }
    fitRoute();
    trState.isPlaying = true;
    trState.animProgress = 0;
    const btn = $('trPlayBtn');
    if (btn) btn.textContent = '⏸ Pause Tour';
    trState.animTimer = setInterval(() => {
      trState.animProgress += 0.01;
      if (trState.animProgress >= 1) {
        trState.animProgress = 1;
        drawMap();
        stopTourAnimation();
        return;
      }
      drawMap();
    }, 45);
  }

  // ---------- UI Rendering ----------
  function populateSelectors(daily) {
    const empSel = $('trEmployeeSelect');
    const dateSel = $('trDateSelect');
    if (!empSel || !dateSel) return;

    const allDaily = (daily && daily.length) ? daily : (model.daily || []);
    if (!allDaily.length) {
      empSel.innerHTML = '<option value="">No employee records</option>';
      dateSel.innerHTML = '<option value="">No dates</option>';
      return;
    }

    const empMap = new Map();
    for (const d of allDaily) {
      const ek = `${key(d._user)}|||${d._name}`;
      if (!empMap.has(ek)) empMap.set(ek, { key: ek, user: d._user, name: d._name, zone: d._zone, days: [] });
      empMap.get(ek).days.push(d);
    }
    const emps = [...empMap.values()].sort((a, b) => a.name.localeCompare(b.name));

    const globalEmp = $('employeeFilter')?.value;
    if (globalEmp && globalEmp !== 'all') {
      const [gUser, gName] = globalEmp.split('|||');
      const match = emps.find(e => key(e.user) === key(gUser) && e.name === gName);
      if (match) trState.selectedUserKey = match.key;
    }

    if (!trState.selectedUserKey || !empMap.has(trState.selectedUserKey)) {
      const withRoute = emps.find(e => e.days.some(d => (d._allVisits && d._allVisits.length > 0) && (d._attendanceLocation || val(d._raw, 'Location'))));
      trState.selectedUserKey = (withRoute || emps[0]).key;
    }

    empSel.innerHTML = emps.map(e => `<option value="${esc(e.key)}" ${e.key === trState.selectedUserKey ? 'selected' : ''}>${esc(e.name)} (${esc(e.user)} · ${esc(e.zone || '—')})</option>`).join('');
    empSel.value = trState.selectedUserKey;

    const curEmp = empMap.get(trState.selectedUserKey) || emps[0];
    const dates = [...new Set(curEmp.days.map(d => d._date))].filter(Boolean).sort().reverse();
    if (!trState.selectedDate || !dates.includes(trState.selectedDate)) {
      const bestDay = curEmp.days
        .slice()
        .sort((a, b) => b._date.localeCompare(a._date))
        .find(d => (d._allVisits && d._allVisits.length > 0) || d._attendanceLocation || val(d._raw, 'Location'));
      trState.selectedDate = bestDay ? bestDay._date : dates[0];
    }

    dateSel.innerHTML = dates.map(dt => {
      const rec = curEmp.days.find(x => x._date === dt);
      const visitsN = rec && rec._allVisits ? rec._allVisits.length : 0;
      return `<option value="${esc(dt)}" ${dt === trState.selectedDate ? 'selected' : ''}>${dateLabel(dt)} (${visitsN} visit${visitsN === 1 ? '' : 's'})</option>`;
    }).join('');
    dateSel.value = trState.selectedDate;
  }

  function renderSummaryAndLegend(tour) {
    const sumEl = $('trSummaryStats');
    const legEl = $('trLegend');
    if (!sumEl || !legEl) return;
    if (!tour) {
      sumEl.innerHTML = '<div class="muted">Select an employee and date to view their travel route.</div>';
      legEl.innerHTML = '';
      return;
    }

    const d = tour.day;
    const roadSub = tour.roadTotalKm !== null
      ? `Street Route: ${tour.roadTotalKm.toFixed(2)} Km${tour.roadTotalMin ? ` (~${tour.roadTotalMin} min)` : ''} · Direct GPS: ${tour.gpsTotalKm.toFixed(2)} Km`
      : `Direct GPS Legs: ${tour.gpsTotalKm.toFixed(2)} Km`;
    const primaryDist = tour.reportedKm !== null && tour.reportedKm !== undefined
      ? `${tour.reportedKm.toFixed(2)} Km`
      : `${(tour.roadTotalKm ?? tour.gpsTotalKm).toFixed(2)} Km`;

    sumEl.innerHTML = `
      <div class="tr-stat-row">
        <div class="tr-stat-item"><span>User Name:</span> <b>${esc(d._name)}</b> <small class="muted">(${esc(d._user)} · ${esc(d._zone || '—')})</small></div>
        <div class="tr-stat-item"><span>Total Distance:</span> <b>${primaryDist}</b><small>${esc(roadSub)}</small></div>
        <div class="tr-stat-item"><span>Total OUTLET visited:</span> <b>${tour.totalCalls}</b><small>Calls ${tour.totalCalls} + Activities ${tour.totalActivities} + Newly added ${tour.totalNewOutlets} = ${tour.totalCalls + tour.totalActivities + tour.totalNewOutlets}</small></div>
      </div>
      <div class="tr-stat-row tr-stat-row-sub">
        <div class="tr-stat-item"><span>Total Geo OUTLET visited:</span> <b>${tour.totalGeoOutlets}</b><small>Confirmed physical within ≤100 m</small></div>
        <div class="tr-stat-item"><span>Total Unique OUTLET visited:</span> <b>${tour.totalUniqueOutlets}</b></div>
        <div class="tr-stat-item"><span>Route Stops Plotted:</span> <b>${tour.stops.length}</b> <small class="muted">${tour.missingItems.length ? `· ${tour.missingItems.length} missing GPS` : '· Complete route'}</small></div>
      </div>`;

    const legendOrder = [
      ['attendance', false], ['nonPjpProductive', true], ['pjpProductive', true],
      ['nonPjpNonProd', true], ['pjpNonProductive', true], ['activity', true],
      ['newOutlet', true], ['locationTrack', true], ['eod', false]
    ];

    legEl.innerHTML = legendOrder.map(([k, showCount]) => {
      const cfg = STOP_TYPES[k];
      const cnt = tour.counts[k] || 0;
      return `<div class="tr-legend-item">
        <span class="tr-swatch" style="background:${cfg.color};border-color:${cfg.stroke}"></span>
        <span>${esc(cfg.label)}${showCount ? ` ( ${cnt} )` : (cnt ? '' : ' ( missing )')}</span>
      </div>`;
    }).join('');
  }

  function renderMissingDataPanel(tour) {
    const banner = $('trMissingBanner');
    const panel = $('trMissingEditor');
    if (!banner || !panel) return;
    if (!tour) { banner.classList.add('hidden'); panel.classList.add('hidden'); return; }

    if (tour.missingItems.length || tour.hasOverrides) {
      banner.classList.remove('hidden');
      const missNames = tour.missingItems.map(m => m.label).join(' · ');
      banner.innerHTML = `
        <div class="tr-missing-msg">
          <strong>${tour.missingItems.length ? '⚠️ Missing Geo-Coordinate Data Detected:' : '✎ Manual Coordinate Overrides Active:'}</strong>
          <span>${tour.missingItems.length ? esc(missNames) : 'Custom coordinates are currently applied to complete this tour.'}</span>
        </div>
        <div class="tr-missing-actions">
          <button type="button" class="button button-primary" id="trToggleMissingBtn">${trState.showMissingEditor ? 'Hide Editor' : '✎ Enter Missing Data'}</button>
          ${tour.hasOverrides ? `<button type="button" class="button button-ghost" id="trClearOverridesBtn">Reset Manual Data</button>` : ''}
        </div>`;
      $('trToggleMissingBtn')?.addEventListener('click', () => {
        trState.showMissingEditor = !trState.showMissingEditor;
        renderMissingDataPanel(tour);
      });
      $('trClearOverridesBtn')?.addEventListener('click', () => {
        clearDayOverrides(tour.day);
        setPickMode(null, '');
        if (typeof showToast === 'function') showToast('Cleared manual route coordinates for this employee-day.');
        updateActiveTour(true);
      });
    } else {
      banner.classList.add('hidden');
    }

    if (!trState.showMissingEditor) { panel.classList.add('hidden'); return; }

    panel.classList.remove('hidden');
    const geo = ensureGeoIndex();
    const cityOptions = geo.cities.slice(0, 280).map(c =>
      `<option value="${c.lat.toFixed(6)},${c.lon.toFixed(6)}">${esc(c.name)} (${esc(c.district || c.state)})</option>`
    ).join('');

    const overrides = getDayOverrides(tour.day);
    const editableSlots = [
      { key: 'attendance', label: 'Attendance Location (Start Point A)', existing: overrides.attendance?.coord || '' },
      { key: 'eod', label: 'EOD Location (End Point E)', existing: overrides.eod?.coord || '' },
      ...tour.missingItems.filter(m => !['attendance', 'eod'].includes(m.key)).map(m => ({
        key: m.key,
        label: m.label,
        existing: overrides[m.key]?.coord || ''
      }))
    ];

    const lastVisitStop = [...tour.stops].reverse().find(s => s.type !== 'eod');
    const attStop = tour.stops.find(s => s.type === 'attendance');

    panel.innerHTML = `
      <div class="tr-editor-head">
        <div>
          <h3>Enter Missing Route Coordinates</h3>
          <p>Choose an Indian City / District, type exact <code>lat, lon</code> coordinates, or click <b>📍 Pick on Map</b> to drop a pin directly on the street map.</p>
        </div>
      </div>
      <div class="tr-editor-grid">
        ${editableSlots.map(slot => `
          <div class="tr-editor-slot" data-slot-key="${esc(slot.key)}">
            <div class="tr-slot-head">
              <label class="tr-slot-label">${esc(slot.label)}</label>
              <button type="button" class="tr-chip tr-pick-btn" data-pick-key="${esc(slot.key)}" data-pick-label="${esc(slot.label)}">📍 Pick on Map</button>
            </div>
            <div class="tr-slot-controls">
              <select class="tr-city-picker" data-for-key="${esc(slot.key)}">
                <option value="">Pick City / District…</option>
                ${cityOptions}
              </select>
              <input type="text" class="tr-coord-input" data-coord-key="${esc(slot.key)}" value="${esc(slot.existing)}" placeholder="e.g. 28.6803, 77.3395">
            </div>
            ${slot.key === 'eod' ? `<div class="tr-slot-quick">
              ${attStop ? `<button type="button" class="text-button tr-quick-fill" data-target="eod" data-val="${attStop.lat.toFixed(6)},${attStop.lon.toFixed(6)}" data-note="Same as Attendance">Use Attendance GPS</button>` : ''}
              ${lastVisitStop ? `<button type="button" class="text-button tr-quick-fill" data-target="eod" data-val="${lastVisitStop.lat.toFixed(6)},${lastVisitStop.lon.toFixed(6)}" data-note="Same as Last Visit">Use Last Visit GPS</button>` : ''}
            </div>` : ''}
          </div>`).join('')}
      </div>
      <div class="tr-editor-footer">
        <span class="muted" id="trEditorStatus">Enter coordinates and click Apply to plot connected street route legs.</span>
        <button type="button" class="button button-primary" id="trApplyMissingBtn">Apply & Update Route</button>
      </div>`;

    panel.querySelectorAll('.tr-city-picker').forEach(sel => {
      sel.addEventListener('change', () => {
        if (!sel.value) return;
        const inp = panel.querySelector(`input[data-coord-key="${sel.dataset.forKey}"]`);
        if (inp) { inp.value = sel.value; inp.dataset.note = sel.options[sel.selectedIndex].text; }
      });
    });

    panel.querySelectorAll('.tr-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => setPickMode(btn.dataset.pickKey, btn.dataset.pickLabel));
    });

    panel.querySelectorAll('.tr-quick-fill').forEach(btn => {
      btn.addEventListener('click', () => {
        const inp = panel.querySelector(`input[data-coord-key="${btn.dataset.target}"]`);
        if (inp) { inp.value = btn.dataset.val; inp.dataset.note = btn.dataset.note; }
      });
    });

    $('trApplyMissingBtn')?.addEventListener('click', () => {
      let invalid = false;
      panel.querySelectorAll('.tr-coord-input').forEach(inp => {
        const raw = inp.value.trim();
        const k = inp.dataset.coordKey;
        if (!raw) { setDayOverride(tour.day, k, ''); return; }
        const parsed = coord(raw);
        if (!parsed) { invalid = true; inp.style.borderColor = '#dc2626'; }
        else { inp.style.borderColor = ''; setDayOverride(tour.day, k, `${parsed.lat.toFixed(6)},${parsed.lon.toFixed(6)}`, inp.dataset.note || 'Manual GPS'); }
      });
      if (invalid) {
        const stEl = $('trEditorStatus');
        if (stEl) stEl.textContent = 'Invalid coordinate format. Use valid latitude, longitude (e.g. 28.6803, 77.3395).';
        return;
      }
      setPickMode(null, '');
      if (typeof showToast === 'function') showToast('Route coordinates updated and routed along streets.');
      updateActiveTour(true);
    });
  }

  function renderItineraryTable(tour) {
    const tbl = $('trItineraryTable');
    if (!tbl) return;
    const headers = ['Seq', 'Stop Type', 'Time', 'Location / Outlet', 'State / District / City', 'Route / Street Path', 'Leg Distance', 'Cumulative', 'Bearing', 'Audit & Source'];
    if (!tour || (!tour.stops.length && !tour.missingItems.length)) {
      tbl.innerHTML = table(headers, []);
      return;
    }

    const rows = tour.stops.map(s => {
      const cfg = STOP_TYPES[s.type] || STOP_TYPES.activity;
      const place = [s.city, s.district, s.state].filter(Boolean).join(', ') || '—';
      const roadText = s.seq === 1
        ? '<span class="muted">Tour Origin</span>'
        : (s.isRoadLeg && s.roads && s.roads.length
            ? `<div class="strong-cell">${esc(s.roads.slice(0, 3).join(' → '))}</div><div class="muted">${s.roadDurationMin ? `Est. ${s.roadDurationMin} min drive` : 'Street route'}</div>`
            : `<span class="muted">${s.isRoadLeg ? 'Local street' : 'Direct GPS path'}</span>`);
      const legText = s.seq === 1
        ? 'Start (A)'
        : (s.isRoadLeg && s.roadKm !== null
            ? `<b>${s.roadKm >= 1 ? s.roadKm.toFixed(2) + ' km' : Math.round(s.roadKm * 1000) + ' m'}</b><div class="muted">GPS: ${s.legKm.toFixed(2)} km</div>`
            : `<b>${s.legKm >= 1 ? s.legKm.toFixed(2) + ' km' : Math.round(s.legKm * 1000) + ' m'}</b>`);
      const cumVal = s.roadCumKm !== null && s.roadCumKm !== undefined ? s.roadCumKm : s.cumKm;
      return `<tr class="tr-itinerary-row ${trState.selectedStopId === s.id ? 'tr-row-active' : ''}" data-stop-id="${esc(s.id)}" style="cursor:pointer">
        <td><span class="tr-seq-pill" style="background:${cfg.color};color:${cfg.textColor};border:1px solid ${cfg.stroke}">${s.seq}</span></td>
        <td><span class="tr-type-tag" style="border-left:3px solid ${cfg.color}">${esc(cfg.label)}</span></td>
        <td>${esc(s.timeLabel)}${s.endLabel ? `<div class="muted">to ${esc(s.endLabel)}</div>` : ''}</td>
        <td><div class="strong-cell">${esc(s.name)}${s.isNewOutlet ? ' <span class="badge-new">NEW</span>' : ''}</div><div class="muted">${esc(s.subLabel)}</div></td>
        <td>${esc(place)}<div class="muted"><code>${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}</code></div></td>
        <td>${roadText}</td>
        <td>${legText}</td>
        <td>${cumVal.toFixed(2)} km</td>
        <td>${esc(s.compass)}</td>
        <td>${esc(s.details)}<div class="muted">${esc(s.coordSource)}</div></td>
      </tr>`;
    });

    for (const m of tour.missingItems) {
      const cfg = STOP_TYPES[m.type] || STOP_TYPES.activity;
      rows.push(`<tr class="tr-row-missing">
        <td><span class="tr-seq-pill tr-seq-missing">?</span></td>
        <td><span class="tr-type-tag" style="border-left:3px solid ${cfg.color}">${esc(cfg.label)}</span></td>
        <td>—</td>
        <td><div class="strong-cell">${esc(m.label)}</div><div class="muted">Not plotted on map</div></td>
        <td><span class="status missing">Data Missing</span></td>
        <td>—</td><td>—</td><td>—</td><td>—</td>
        <td>${esc(m.reason)}</td>
      </tr>`);
    }

    tbl.innerHTML = table(headers, rows);
    tbl.querySelectorAll('tr.tr-itinerary-row').forEach(tr => {
      tr.addEventListener('click', () => selectStop(tr.dataset.stopId, true));
      tr.addEventListener('mouseenter', () => { trState.hoveredStopId = tr.dataset.stopId; drawMap(); });
      tr.addEventListener('mouseleave', () => { trState.hoveredStopId = null; drawMap(); });
    });
  }

  function updateActiveTour(shouldFit = true) {
    stopTourAnimation();
    setPickMode(null, '');
    const empSel = $('trEmployeeSelect');
    const dateSel = $('trDateSelect');
    if (!empSel || !dateSel || !model.daily) return;

    if (empSel.value) trState.selectedUserKey = empSel.value;
    if (dateSel.value) trState.selectedDate = dateSel.value;
    const [uKey, uName] = (trState.selectedUserKey || '').split('|||');
    const dayRec = model.daily.find(d => d._date === trState.selectedDate && key(d._user) === uKey && d._name === uName)
      || model.daily.find(d => d._date === trState.selectedDate && key(d._user) === uKey);

    trState.tour = buildEmployeeTour(dayRec);
    trState.selectedStopId = null;
    $('trMapPopup')?.classList.add('hidden');

    renderSummaryAndLegend(trState.tour);
    renderMissingDataPanel(trState.tour);
    renderItineraryTable(trState.tour);
    updateScrubberUI();
    if (shouldFit) fitRoute();
    drawMap();
    resolveRoadRoutesForTour(trState.tour);
  }

  // ---------- Wire Events ----------
  function wireTravelRouteEvents() {
    if (trState.wired) return;
    trState.wired = true;

    const empSel = $('trEmployeeSelect');
    const dateSel = $('trDateSelect');
    empSel?.addEventListener('change', () => {
      trState.selectedUserKey = empSel.value;
      trState.selectedDate = '';
      populateSelectors(filtered().daily);
      updateActiveTour(true);
    });
    dateSel?.addEventListener('change', () => updateActiveTour(true));
    $('trUpdateBtn')?.addEventListener('click', () => updateActiveTour(true));
    $('trPrevDayBtn')?.addEventListener('click', () => {
      if (dateSel && dateSel.selectedIndex < dateSel.options.length - 1) { dateSel.selectedIndex += 1; updateActiveTour(true); }
    });
    $('trNextDayBtn')?.addEventListener('click', () => {
      if (dateSel && dateSel.selectedIndex > 0) { dateSel.selectedIndex -= 1; updateActiveTour(true); }
    });

    $('trZoomIn')?.addEventListener('click', () => zoomBy(1.65));
    $('trZoomOut')?.addEventListener('click', () => zoomBy(1 / 1.65));
    $('trZoomFit')?.addEventListener('click', () => { fitRoute(); drawMap(); });
    $('trZoomIndia')?.addEventListener('click', () => { fitIndia(); drawMap(); });

    $('trScopeRoute')?.addEventListener('click', () => { fitRoute(); drawMap(); });
    $('trScopeDistrict')?.addEventListener('click', () => { fitRouteDistrict(); drawMap(); });
    $('trScopeState')?.addEventListener('click', () => { fitRouteState(); drawMap(); });
    $('trScopeIndia')?.addEventListener('click', () => { fitIndia(); drawMap(); });

    $('trStateJumpSelect')?.addEventListener('change', e => {
      if (e.target.value) fitStateByCode(e.target.value);
    });

    $('trResetViasBtn')?.addEventListener('click', () => {
      if (!trState.tour) return;
      clearDayVias(trState.tour.day);
      if (typeof showToast === 'function') showToast('Restored automatic shortest street route for all legs.');
      updateActiveTour(false);
    });

    $('trPlayBtn')?.addEventListener('click', toggleTourAnimation);
    $('trStepPrevStop')?.addEventListener('click', () => stepStop(-1));
    $('trStepNextStop')?.addEventListener('click', () => stepStop(1));
    $('trScrubberSlider')?.addEventListener('input', e => {
      const idx = Number(e.target.value) - 1;
      const stops = trState.tour?.stops || [];
      if (stops[idx]) selectStop(stops[idx].id, true);
    });

    $('trOpenMissingEditorBtn')?.addEventListener('click', () => {
      trState.showMissingEditor = !trState.showMissingEditor;
      renderMissingDataPanel(trState.tour);
    });

    document.querySelectorAll('[data-tr-layer]').forEach(chk => {
      chk.addEventListener('change', () => {
        const layerName = chk.dataset.trLayer;
        trState.layers[layerName] = chk.checked;
        if (layerName === 'roadRoute') {
          resolveRoadRoutesForTour(trState.tour);
        } else {
          drawMap();
        }
      });
    });

    const mini = $('trMiniMapSvg');
    if (mini) {
      mini.addEventListener('click', e => {
        if (!mini._invMini) return;
        const rect = mini.getBoundingClientRect();
        const mx = (e.clientX - rect.left) * (132 / rect.width);
        const my = (e.clientY - rect.top) * (148 / rect.height);
        const ll = mini._invMini(mx, my);
        const m = latLonToMerc(ll.lat, ll.lon);
        trState.view.cx = m.x;
        trState.view.cy = m.y;
        drawMap();
      });
    }

    const svg = $('trMapSvg');
    if (svg) {
      svg.addEventListener('mousedown', e => {
        if (e.button !== 0 || trState.draggingLeg) return;
        trState.dragging = true;
        trState.dragMoved = false;
        trState.dragStart = { x: e.clientX, y: e.clientY, cx: trState.view.cx, cy: trState.view.cy };
        if (!trState.pickTargetKey) svg.style.cursor = 'grabbing';
      });
      if (typeof window.addEventListener === 'function') window.addEventListener('mousemove', e => {
        const rect = svg.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;

        // Live drag of a route line handle to move the street route!
        if (trState.draggingLeg) {
          const ll = screenToLatLon(sx, sy);
          trState.draggingLeg.previewLat = ll.lat;
          trState.draggingLeg.previewLon = ll.lon;
          const curEl = $('trCursorGeo');
          if (curEl) curEl.textContent = `Moving route line → ${ll.lat.toFixed(5)}°N, ${ll.lon.toFixed(5)}°E · Release to snap to street`;
          drawMap();
          return;
        }

        if (trState.dragging && trState.dragStart) {
          const dx = e.clientX - trState.dragStart.x;
          const dy = e.clientY - trState.dragStart.y;
          if (Math.hypot(dx, dy) > 4) trState.dragMoved = true;
          if (!trState.pickTargetKey) {
            trState.view.cx = trState.dragStart.cx - dx / trState.view.scale;
            trState.view.cy = trState.dragStart.cy - dy / trState.view.scale;
            drawMap();
          }
          return;
        }
        if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
          const ll = screenToLatLon(sx, sy);
          const curEl = $('trCursorGeo');
          if (curEl) {
            const ctx = lookupGeoContext(ll.lat, ll.lon);
            const place = [ctx.city, ctx.district, ctx.state].filter(Boolean).join(' · ') || 'Indian Subcontinent';
            curEl.textContent = `${ll.lat.toFixed(4)}°N, ${ll.lon.toFixed(4)}°E  |  ${place}`;
          }
        }
      });
      if (typeof window.addEventListener === 'function') window.addEventListener('mouseup', () => {
        if (trState.draggingLeg) {
          const dl = trState.draggingLeg;
          trState.draggingLeg = null;
          svg.style.cursor = trState.pickTargetKey ? 'crosshair' : 'grab';
          if (trState.tour && dl.previewLat !== undefined) {
            const leg = trState.tour.legs[dl.legIdx];
            if (leg) {
              const nextVias = [...(leg.vias || [])];
              const pt = { lat: dl.previewLat, lon: dl.previewLon };
              if (dl.viaIdx !== null && dl.viaIdx < nextVias.length) nextVias[dl.viaIdx] = pt;
              else nextVias.push(pt);
              leg.vias = nextVias;
              setLegVia(trState.tour.day, leg.legKey, nextVias);
              trState.tour.hasVias = true;
              if (typeof showToast === 'function') showToast('Route adjusted — snapping line to closest street…');
              resolveRoadRoutesForTour(trState.tour);
            }
          } else {
            drawMap();
          }
          return;
        }
        if (trState.dragging) {
          trState.dragging = false;
          trState.dragStart = null;
          svg.style.cursor = trState.pickTargetKey ? 'crosshair' : 'grab';
        }
      });
      svg.addEventListener('click', e => {
        if (!trState.pickTargetKey || trState.dragMoved || !trState.tour) return;
        const rect = svg.getBoundingClientRect();
        const ll = screenToLatLon(e.clientX - rect.left, e.clientY - rect.top);
        const ctx = lookupGeoContext(ll.lat, ll.lon);
        const note = [ctx.city, ctx.district, ctx.state].filter(Boolean).join(', ') || 'Picked on map';
        setDayOverride(trState.tour.day, trState.pickTargetKey, `${ll.lat.toFixed(6)},${ll.lon.toFixed(6)}`, `Map Pick · ${note}`);
        if (typeof showToast === 'function') showToast(`Placed ${trState.pickTargetLabel} at ${ll.lat.toFixed(4)}, ${ll.lon.toFixed(4)} (${note}).`);
        setPickMode(null, '');
        updateActiveTour(false);
      });
      svg.addEventListener('wheel', e => {
        e.preventDefault();
        const rect = svg.getBoundingClientRect();
        zoomBy(e.deltaY < 0 ? 1.32 : 1 / 1.32, e.clientX - rect.left, e.clientY - rect.top);
      }, { passive: false });
      svg.addEventListener('dblclick', e => {
        if (trState.pickTargetKey) return;
        const rect = svg.getBoundingClientRect();
        zoomBy(1.85, e.clientX - rect.left, e.clientY - rect.top);
      });
    }

    if (typeof window.addEventListener === 'function') window.addEventListener('resize', () => {
      if (state.view === 'travelRoute') drawMap();
    });
  }

  // ---------- Public Hooks ----------
  window.renderTravelRoute = function (daily) {
    wireTravelRouteEvents();
    ensureGeoIndex();
    populateSelectors(daily);
    updateActiveTour(true);
  };

  window.openEmployeeTravelRoute = function (d) {
    if (!d) return;
    trState.selectedUserKey = `${key(d._user)}|||${d._name}`;
    trState.selectedDate = d._date;
    const dialog = $('employeeDetailDialog');
    if (dialog && dialog.open) dialog.close();
    if (typeof showView === 'function') showView('travelRoute');
    populateSelectors(model.daily);
    updateActiveTour(true);
  };

  window.getTravelRouteExportData = function () {
    const tour = trState.tour;
    const headers = ['Seq', 'Date', 'Employee', 'User ID', 'Stop Type', 'Time', 'Location / Outlet', 'State', 'District', 'City', 'Latitude', 'Longitude', 'Road Distance (km)', 'Direct GPS Distance (km)', 'Cumulative Distance (km)', 'Est. Drive Time (min)', 'Via Streets / Roads', 'Bearing', 'Coordinate Source', 'Details'];
    if (!tour) return { headers, rows: [] };
    const d = tour.day;
    const rows = tour.stops.map(s => [
      s.seq, d._date, d._name, d._user, (STOP_TYPES[s.type]?.label || s.type), s.timeLabel,
      s.name, s.state || '', s.district || '', s.city || '',
      s.lat.toFixed(6), s.lon.toFixed(6),
      s.isRoadLeg && s.roadKm !== null ? s.roadKm.toFixed(3) : '',
      s.legKm.toFixed(3),
      (s.roadCumKm ?? s.cumKm).toFixed(3),
      s.roadDurationMin ?? '',
      (s.roads || []).join(' -> '),
      s.compass, s.coordSource, s.details
    ]);
    for (const m of tour.missingItems) {
      rows.push(['Missing', d._date, d._name, d._user, (STOP_TYPES[m.type]?.label || m.type), '', m.label, '', '', '', '', '', '', '', '', '', '', '', 'Missing GPS', m.reason]);
    }
    return { headers, rows };
  };

  window.TRAVEL_ROUTE_API = {
    latLonToMerc,
    mercToLatLon,
    bearingDeg,
    compassDir,
    convexHull,
    smoothPath,
    polylinePointAndAngle,
    geoPointAtFraction,
    buildEmployeeTour,
    fetchRoadSegment
  };
})();
