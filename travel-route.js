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
    selectedTeamRepKey: null,
    hoveredStopId: null,
    tour: null,
    teamPoints: [],
    filteredDailyCache: [],
    mode: 'single',       // 'single' | 'team'
    basemap: 'liberty',   // 'liberty' | 'bright' | 'hybrid' | 'terrain' | 'dark' | 'offline'
    speed: 2,
    followCamera: true,
    is3D: false,
    glMap: null,
    glStyleLoaded: false,
    glActiveBasemap: '',
    glMarkers: [],
    glMarkerSig: '',
    glVehicleMarker: null,
    glSearchMarker: null,
    searchPin: null,
    layers: {
      states: true,
      districts: true,
      cities: true,
      rivers: true,
      highways: true,
      outlets: true,
      labels: true,
      streetTiles: true,
      roadRoute: true,
      heatmap: true,
      geofence: true
    },
    view: { cx: 0.719, cy: 0.435, scale: 1200 },
    viewport: { w: 1000, h: 580 },
    dragging: false,
    dragMoved: false,
    dragStart: null,
    draggingLeg: null,
    geoIndex: null,
    geoMasterLen: -1,
    animTimer: null,
    animRafId: null,
    animLastTs: null,
    cameraAnimId: null,
    animProgress: 0,
    isPlaying: false,
    tourCompleted: false,
    showMissingEditor: false,
    pickTargetKey: null,
    pickTargetLabel: '',
    roadCache: new Map(),
    routeReqId: 0,
    routeStatus: 'idle',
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

  // Arc-length interpolation & heading on [lat, lon] geometry for smooth 60fps vehicle playback
  function geoPointAtFraction(latLonPts, fraction) {
    if (!latLonPts || !latLonPts.length) return null;
    if (latLonPts.length === 1) return { lat: latLonPts[0][0], lon: latLonPts[0][1], angle: 0, sliced: latLonPts };
    const segs = [];
    let total = 0;
    for (let i = 0; i < latLonPts.length - 1; i++) {
      const d = Math.hypot(latLonPts[i + 1][0] - latLonPts[i][0], latLonPts[i + 1][1] - latLonPts[i][1]);
      segs.push(d);
      total += d;
    }
    if (total === 0) return { lat: latLonPts[0][0], lon: latLonPts[0][1], angle: 0, sliced: [latLonPts[0]] };
    const target = Math.max(0, Math.min(total, total * fraction));
    let acc = 0;
    const sliced = [latLonPts[0]];
    for (let i = 0; i < segs.length; i++) {
      if (acc + segs[i] >= target || i === segs.length - 1) {
        const t = segs[i] > 0 ? (target - acc) / segs[i] : 0;
        const lat = latLonPts[i][0] + (latLonPts[i + 1][0] - latLonPts[i][0]) * t;
        const lon = latLonPts[i][1] + (latLonPts[i + 1][1] - latLonPts[i][1]) * t;
        sliced.push([lat, lon]);
        const pA = latLonToMerc(latLonPts[i][0], latLonPts[i][1]);
        const pB = latLonToMerc(latLonPts[i + 1][0], latLonPts[i + 1][1]);
        const angle = Math.atan2(pB.y - pA.y, pB.x - pA.x) * 180 / Math.PI;
        return { lat, lon, angle, sliced };
      }
      acc += segs[i];
      sliced.push(latLonPts[i + 1]);
    }
    const last = latLonPts[latLonPts.length - 1];
    return { lat: last[0], lon: last[1], angle: 0, sliced: latLonPts };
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
          outletLat: outletC ? outletC.lat : null,
          outletLon: outletC ? outletC.lon : null,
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

    stops.sort((a, b) => {
      const ga = a.type === 'attendance' ? 0 : a.type === 'eod' ? 2 : 1;
      const gb = b.type === 'attendance' ? 0 : b.type === 'eod' ? 2 : 1;
      if (ga !== gb) return ga - gb;
      return (a.timeMin ?? 0) - (b.timeMin ?? 0);
    });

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

  // ---------- Viewport Fitting, Smooth Camera Transitions & Basemap Tile Engine ----------
  const ZONE_COLORS = {
    West:  { fill: '#f59e0b', stroke: '#b45309' },
    East:  { fill: '#10b981', stroke: '#047857' },
    South: { fill: '#3b82f6', stroke: '#1d4ed8' },
    North: { fill: '#f43f5e', stroke: '#be123c' }
  };

  function animateViewTo(targetCx, targetCy, targetScale, durationMs = 420) {
    if (glAvailable() && trState.glMap) {
      const center = mercToLatLon(targetCx, targetCy);
      const zoom = Math.max(2, Math.min(18.5, Math.log2(Math.max(512, targetScale) / 512)));
      trState.glMap.flyTo({ center: [center.lon, center.lat], zoom, duration: Math.max(250, durationMs), essential: true });
      trState.view.cx = targetCx;
      trState.view.cy = targetCy;
      trState.view.scale = targetScale;
      return;
    }
    if (trState.cameraAnimId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(trState.cameraAnimId);
      trState.cameraAnimId = null;
    }
    if (typeof requestAnimationFrame !== 'function' || durationMs <= 0) {
      trState.view.cx = targetCx;
      trState.view.cy = targetCy;
      trState.view.scale = targetScale;
      drawMap();
      return;
    }
    const startCx = trState.view.cx, startCy = trState.view.cy;
    const startLogS = Math.log(Math.max(100, trState.view.scale));
    const endLogS = Math.log(Math.max(100, targetScale));
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const step = now => {
      const t = Math.min(1, ((now || Date.now()) - startTime) / durationMs);
      const ease = 1 - Math.pow(1 - t, 3);
      trState.view.cx = startCx + (targetCx - startCx) * ease;
      trState.view.cy = startCy + (targetCy - startCy) * ease;
      trState.view.scale = Math.exp(startLogS + (endLogS - startLogS) * ease);
      drawMap();
      if (t < 1) {
        trState.cameraAnimId = requestAnimationFrame(step);
      } else {
        trState.cameraAnimId = null;
      }
    };
    trState.cameraAnimId = requestAnimationFrame(step);
  }

  function computeFitTarget(points, paddingRatio = 0.2, minSpanDeg = 0.035) {
    if (!points || !points.length) return null;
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
    return {
      cx: (tl.x + br.x) / 2,
      cy: (tl.y + br.y) / 2,
      scale: Math.max(600, Math.min(2500000, Math.min(scaleX, scaleY)))
    };
  }

  function fitPoints(points, paddingRatio = 0.2, minSpanDeg = 0.035, animate = false) {
    const target = computeFitTarget(points, paddingRatio, minSpanDeg);
    if (!target) { fitIndia(animate); return; }
    trState.view.cx = target.cx;
    trState.view.cy = target.cy;
    trState.view.scale = target.scale;
    if (glAvailable() && trState.glMap) {
      const center = mercToLatLon(target.cx, target.cy);
      const zoom = Math.max(2, Math.min(18.5, Math.log2(Math.max(512, target.scale) / 512)));
      if (animate) trState.glMap.flyTo({ center: [center.lon, center.lat], zoom, duration: 550, essential: true });
      else trState.glMap.jumpTo({ center: [center.lon, center.lat], zoom });
      return;
    }
    if (animate) animateViewTo(target.cx, target.cy, target.scale);
  }

  function fitIndia(animate = false) {
    const b = ensureGeoIndex().bounds;
    fitPoints([{ lat: b.minLat, lon: b.minLon }, { lat: b.maxLat, lon: b.maxLon }], 0.06, 10, animate);
  }

  function fitRoute(animate = false) {
    if (trState.mode === 'team') {
      if (trState.teamPoints && trState.teamPoints.length) {
        fitPoints(trState.teamPoints, 0.14, 1.5, animate);
        return;
      }
      fitIndia(animate);
      return;
    }
    if (trState.tour && trState.tour.stops.length) {
      const pts = [...trState.tour.stops];
      for (const leg of (trState.tour.legs || [])) {
        for (const p of (leg.pts || [])) pts.push({ lat: p[0], lon: p[1] });
      }
      fitPoints(pts, 0.2, 0.045, animate);
    } else {
      fitIndia(animate);
    }
  }

  function fitStateByCode(code) {
    const geo = ensureGeoIndex();
    const st = geo.states.find(s => s.code === code);
    if (st && st.poly.length) {
      fitPoints(st.poly.map(p => ({ lat: p[0], lon: p[1] })), 0.12, 1.0, true);
    }
  }

  function fitRouteState(animate = true) {
    const geo = ensureGeoIndex();
    if (trState.tour && trState.tour.stops.length) {
      const first = trState.tour.stops[0];
      const st = geo.states.find(s => s.name.toLowerCase() === (first.state || '').toLowerCase() || pointInPoly(first.lat, first.lon, s.poly));
      if (st && st.poly.length) {
        fitPoints(st.poly.map(p => ({ lat: p[0], lon: p[1] })), 0.12, 1.5, animate);
        return;
      }
    }
    fitIndia(animate);
  }

  function fitRouteDistrict(animate = true) {
    if (trState.tour && trState.tour.stops.length) fitPoints(trState.tour.stops, 0.25, 0.28, animate);
    else fitIndia(animate);
  }

  function zoomBy(factor, anchorSx, anchorSy) {
    if (glAvailable() && trState.glMap) {
      const dz = Math.log2(factor);
      trState.glMap.easeTo({ zoom: Math.max(2, Math.min(18.5, trState.glMap.getZoom() + dz)), duration: 220 });
      return;
    }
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

  // ---------- MapLibre GL 3D Vector / Satellite / Heatmap Engine & Instant Place Search ----------
  function glAvailable() {
    return typeof maplibregl !== 'undefined' && typeof document !== 'undefined' && Boolean($('trGlMap')) && trState.basemap !== 'offline';
  }

  function glStyleForBasemap(basemap) {
    if (basemap === 'bright') return 'https://tiles.openfreemap.org/styles/bright';
    if (basemap === 'hybrid') {
      return {
        version: 8,
        sources: {
          sat: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19 },
          trans: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19 },
          lbl: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19 }
        },
        layers: [
          { id: 'sat', type: 'raster', source: 'sat' },
          { id: 'trans', type: 'raster', source: 'trans' },
          { id: 'lbl', type: 'raster', source: 'lbl' }
        ]
      };
    }
    if (basemap === 'terrain') {
      return {
        version: 8,
        sources: { topo: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19 } },
        layers: [{ id: 'topo', type: 'raster', source: 'topo' }]
      };
    }
    if (basemap === 'dark') {
      return {
        version: 8,
        sources: {
          dbase: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16 },
          dlbl: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16 }
        },
        layers: [
          { id: 'dbase', type: 'raster', source: 'dbase' },
          { id: 'dlbl', type: 'raster', source: 'dlbl' }
        ]
      };
    }
    return 'https://tiles.openfreemap.org/styles/liberty';
  }

  function circlePolygonGeoJson(lat, lon, radiusMeters = 100, steps = 40) {
    const coords = [];
    const latRad = lat * Math.PI / 180;
    const dLat = radiusMeters / 111320;
    const dLon = radiusMeters / (111320 * Math.max(0.2, Math.cos(latRad)));
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * Math.PI * 2;
      coords.push([lon + Math.cos(th) * dLon, lat + Math.sin(th) * dLat]);
    }
    return coords;
  }

  function syncGlViewIntoState() {
    if (!trState.glMap) return;
    const c = trState.glMap.getCenter();
    const m = latLonToMerc(c.lat, c.lng);
    trState.view.cx = m.x;
    trState.view.cy = m.y;
    trState.view.scale = 512 * Math.pow(2, trState.glMap.getZoom());
    const el = $('trGlMap');
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 100 && r.height > 100) {
        trState.viewport.w = Math.round(r.width);
        trState.viewport.h = Math.round(r.height);
      }
    }
  }

  function ensureGlMap() {
    if (!glAvailable()) return null;
    const container = $('trGlMap');
    container.classList.remove('hidden');
    if (trState.glMap) {
      if (trState.glActiveBasemap !== trState.basemap) {
        trState.glActiveBasemap = trState.basemap;
        trState.glStyleLoaded = false;
        trState.glMarkerSig = '';
        trState.glMap.setStyle(glStyleForBasemap(trState.basemap));
      }
      setTimeout(() => trState.glMap && trState.glMap.resize(), 30);
      return trState.glMap;
    }

    const initCenter = mercToLatLon(trState.view.cx, trState.view.cy);
    const initZoom = Math.max(2, Math.min(18, Math.log2(Math.max(512, trState.view.scale) / 512)));
    trState.glActiveBasemap = trState.basemap;
    const map = new maplibregl.Map({
      container,
      style: glStyleForBasemap(trState.basemap),
      center: [initCenter.lon, initCenter.lat],
      zoom: initZoom,
      pitch: trState.is3D ? 50 : 0,
      bearing: 0,
      attributionControl: false
    });
    trState.glMap = map;

    map.on('style.load', () => {
      trState.glStyleLoaded = true;
      trState.glMarkerSig = '';
      syncGlLayers();
    });
    map.on('move', () => {
      syncGlViewIntoState();
      const sb = computeScaleBar();
      const sbEl = $('trScaleBar');
      if (sbEl) sbEl.innerHTML = `<div class="tr-scale-line" style="width:${sb.px}px"></div><span>${esc(sb.label)}</span>`;
      const tlLL = screenToLatLon(0, 0), brLL = screenToLatLon(trState.viewport.w, trState.viewport.h);
      drawMiniMap(trState.viewport.w, trState.viewport.h, tlLL, brLL);
    });
    map.on('mousemove', e => {
      const lat = e.lngLat.lat, lon = e.lngLat.lng;
      const curEl = $('trCursorGeo');
      if (curEl) {
        const ctx = lookupGeoContext(lat, lon);
        const place = [ctx.city, ctx.district, ctx.state].filter(Boolean).join(' · ') || 'India';
        curEl.textContent = `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E  |  ${place} (Zoom ${map.getZoom().toFixed(1)})`;
      }
    });
    map.on('click', e => {
      if (!trState.pickTargetKey || !trState.tour) return;
      const lat = e.lngLat.lat, lon = e.lngLat.lng;
      const ctx = lookupGeoContext(lat, lon);
      const note = [ctx.city, ctx.district, ctx.state].filter(Boolean).join(', ') || 'Picked on map';
      setDayOverride(trState.tour.day, trState.pickTargetKey, `${lat.toFixed(6)},${lon.toFixed(6)}`, `Map Pick · ${note}`);
      if (typeof showToast === 'function') showToast(`Placed ${trState.pickTargetLabel} at ${lat.toFixed(4)}, ${lon.toFixed(4)} (${note}).`);
      setPickMode(null, '');
      updateActiveTour(false);
    });
    map.on('error', evt => {
      // If OpenFreeMap vector style blocked by firewall, seamlessly fall back to Esri Street Raster inside WebGL
      if (evt && evt.error && /openfreemap|style/i.test(String(evt.error.message || '')) && ['liberty', 'bright'].includes(trState.basemap)) {
        trState.basemap = 'terrain';
        trState.glActiveBasemap = 'terrain';
        if ($('trBasemapSelect')) $('trBasemapSelect').value = 'terrain';
        map.setStyle(glStyleForBasemap('terrain'));
      }
    });
    return map;
  }

  function upsertGeoJsonSource(map, id, data) {
    const src = map.getSource(id);
    if (src) { src.setData(data); return; }
    map.addSource(id, { type: 'geojson', data });
  }

  function clearGlMarkers() {
    for (const m of trState.glMarkers) m.remove();
    trState.glMarkers = [];
  }

  function getTourFrameState(tour, progress) {
    if (!tour || !tour.stops || !tour.stops.length) return null;
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    const legs = tour.legs || [];
    if (!legs.length) {
      const only = tour.stops[0];
      return {
        progress: p, legIdx: 0, leg: null, t: p,
        geoPt: { lat: only.lat, lon: only.lon, angle: 0, sliced: [[only.lat, only.lon]] },
        fromStop: only, toStop: only, activeStop: only,
        simMin: only.timeMin || 540, cumKm: 0,
        cumOrders: only.orderAmount || 0, arrived: p >= 1
      };
    }

    const weights = legs.map(l => 0.35 + Math.sqrt(Math.max(0.05, l.isRoad && l.roadKm !== null ? l.roadKm : l.km)));
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    let legIdx = legs.length - 1;
    let localT = 1;
    let accW = 0;
    const targetW = p * totalW;
    for (let i = 0; i < legs.length; i++) {
      if (p < 1 && accW + weights[i] >= targetW) {
        legIdx = i;
        localT = Math.max(0, Math.min(1, (targetW - accW) / weights[i]));
        break;
      }
      accW += weights[i];
    }
    if (p >= 1) { legIdx = legs.length - 1; localT = 1; }

    const leg = legs[legIdx];
    const geoPt = geoPointAtFraction(leg.pts, localT) || { lat: leg.from.lat, lon: leg.from.lon, angle: 0, sliced: [] };
    const fromTime = leg.from.timeMin || 540;
    const toTime = leg.to.timeMin > fromTime ? leg.to.timeMin : fromTime + (leg.durationMin || 15);
    const simMin = Math.round(fromTime + (toTime - fromTime) * localT);
    const kmPrior = legIdx > 0 ? (legs[legIdx - 1].to.roadCumKm ?? legs[legIdx - 1].to.cumKm) : 0;
    const legKmNow = (leg.isRoad && leg.roadKm !== null ? leg.roadKm : leg.km) * localT;
    const arrivedStopCount = p >= 1 ? tour.stops.length : (legIdx + (localT >= 0.85 ? 2 : 1));
    const cumOrders = tour.stops.slice(0, Math.min(tour.stops.length, arrivedStopCount)).reduce((s, x) => s + (x.orderAmount || 0), 0);

    return {
      progress: p,
      legIdx,
      leg,
      t: localT,
      geoPt,
      fromStop: tour.stops[0],
      toStop: tour.stops[tour.stops.length - 1],
      activeStop: localT >= 0.9 ? leg.to : leg.from,
      simMin,
      cumKm: kmPrior + legKmNow,
      cumOrders,
      arrived: p >= 1
    };
  }

  function updateGlTourVehicle(tour, progress) {
    if (!trState.glMap || !trState.glStyleLoaded) return;
    if ((!trState.isPlaying && !trState.tourCompleted) || trState.mode !== 'single' || !tour || !tour.legs.length) {
      if (trState.glVehicleMarker) { trState.glVehicleMarker.remove(); trState.glVehicleMarker = null; }
      upsertGeoJsonSource(trState.glMap, 'tr-gl-completed', { type: 'FeatureCollection', features: [] });
      return;
    }
    const frame = getTourFrameState(tour, progress);
    if (!frame || !frame.geoPt) return;
    const completedFeatures = [];
    for (let k = 0; k < frame.legIdx; k++) {
      const coords = (tour.legs[k].pts || []).map(([la, lo]) => [lo, la]);
      if (coords.length >= 2) completedFeatures.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } });
    }
    if (frame.geoPt.sliced && frame.geoPt.sliced.length >= 2) {
      completedFeatures.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: frame.geoPt.sliced.map(([la, lo]) => [lo, la]) } });
    }
    upsertGeoJsonSource(trState.glMap, 'tr-gl-completed', { type: 'FeatureCollection', features: completedFeatures });

    if (!trState.glVehicleMarker) {
      const el = document.createElement('div');
      el.className = 'tr-gl-vehicle';
      el.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16"><polygon points="20,12 6,5 9,12 6,19" fill="#34d399" stroke="#ffffff" stroke-width="1.3"/></svg>`;
      trState.glVehicleMarker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([frame.geoPt.lon, frame.geoPt.lat])
        .addTo(trState.glMap);
    } else {
      trState.glVehicleMarker.setLngLat([frame.geoPt.lon, frame.geoPt.lat]);
    }
    const svgEl = trState.glVehicleMarker.getElement()?.querySelector('svg');
    if (svgEl) svgEl.style.transform = `rotate(${(frame.geoPt.angle || 0).toFixed(1)}deg)`;
    updateTourHud(tour, progress, frame);
  }

  function syncGlLayers() {
    const map = ensureGlMap();
    if (!map || !trState.glStyleLoaded) return;

    const geo = ensureGeoIndex();
    const snap = trState.teamSnap || buildTeamSnapshot(trState.filteredDailyCache);

    // 1. Master Outlets layer
    const outletFeats = (trState.layers.outlets ? geo.masterPoints.slice(0, 3500) : []).map(mp => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [mp.lon, mp.lat] },
      properties: { name: mp.name, city: mp.city || mp.district || '' }
    }));
    upsertGeoJsonSource(map, 'tr-gl-outlets', { type: 'FeatureCollection', features: outletFeats });
    if (!map.getLayer('tr-gl-outlets-circle')) {
      map.addLayer({
        id: 'tr-gl-outlets-circle', type: 'circle', source: 'tr-gl-outlets', minzoom: 10,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 15, 4.5], 'circle-color': '#475569', 'circle-opacity': 0.55, 'circle-stroke-width': 1, 'circle-stroke-color': '#ffffff' }
      });
    }

    // 2. Heatmap GPU Layer (Secondary Orders & Visits)
    const heatFeats = (trState.layers.heatmap ? (snap.heatPoints || []) : []).map(hp => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [hp.lon, hp.lat] },
      properties: { w: hp.weight || 1 }
    }));
    upsertGeoJsonSource(map, 'tr-gl-heat', { type: 'FeatureCollection', features: heatFeats });
    if (!map.getLayer('tr-gl-heat-layer')) {
      map.addLayer({
        id: 'tr-gl-heat-layer', type: 'heatmap', source: 'tr-gl-heat', maxzoom: 15,
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 'w'], 1, 0.25, 8, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 13, 1.4],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 14, 13, 30],
          'heatmap-opacity': 0.62,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(33,102,172,0)', 0.25, '#fde047', 0.55, '#fb923c', 0.85, '#ef4444', 1, '#b91c1c']
        }
      });
    }

    // 3. Zone / District Territory Polygons
    const zoneFeats = [];
    if (trState.mode === 'team' && trState.layers.geofence) {
      const byZone = new Map();
      for (const r of (snap.reps || [])) {
        for (const pt of r.coords) {
          if (!byZone.has(r.zone)) byZone.set(r.zone, []);
          byZone.get(r.zone).push([pt.lat, pt.lon]);
        }
      }
      for (const [zn, ptsLL] of byZone.entries()) {
        if (ptsLL.length < 3) continue;
        const hull = convexHull(ptsLL).map(([la, lo]) => [lo, la]);
        hull.push(hull[0]);
        const zc = ZONE_COLORS[zn] || { fill: '#6366f1', stroke: '#4338ca' };
        zoneFeats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [hull] }, properties: { fill: zc.fill, stroke: zc.stroke } });
      }
    } else if (trState.layers.districts) {
      for (const dt of geo.districts) {
        if (!dt.hull || dt.hull.length < 3) continue;
        const ring = dt.hull.map(([la, lo]) => [lo, la]);
        ring.push(ring[0]);
        zoneFeats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { fill: '#2563eb', stroke: '#3b82f6' } });
      }
    }
    upsertGeoJsonSource(map, 'tr-gl-zones', { type: 'FeatureCollection', features: zoneFeats });
    if (!map.getLayer('tr-gl-zones-fill')) {
      map.addLayer({ id: 'tr-gl-zones-fill', type: 'fill', source: 'tr-gl-zones', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.025 } });
      map.addLayer({ id: 'tr-gl-zones-line', type: 'line', source: 'tr-gl-zones', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1.1, 'line-dasharray': [4, 3], 'line-opacity': 0.35 } });
    }

    // 4. Route, Geofences & Completed Tour Source
    const tour = trState.mode === 'single' ? trState.tour : null;
    const routeFeats = [];
    const geoFenceFeats = [];
    const tetherFeats = [];
    if (tour && tour.stops.length) {
      for (const leg of tour.legs) {
        const coords = (leg.pts && leg.pts.length >= 2 ? leg.pts : [[leg.from.lat, leg.from.lon], [leg.to.lat, leg.to.lon]]).map(([la, lo]) => [lo, la]);
        routeFeats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { isRoad: leg.isRoad ? 1 : 0 } });
      }
      if (trState.layers.geofence) {
        for (const s of tour.stops) {
          if (s.outletLat && s.outletLon) {
            const clr = s.isGeoVerified ? '#16a34a' : '#dc2626';
            geoFenceFeats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [circlePolygonGeoJson(s.outletLat, s.outletLon, 100)] }, properties: { clr } });
            tetherFeats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[s.lon, s.lat], [s.outletLon, s.outletLat]] }, properties: { clr } });
          }
        }
      }
    }
    upsertGeoJsonSource(map, 'tr-gl-geofences', { type: 'FeatureCollection', features: geoFenceFeats });
    if (!map.getLayer('tr-gl-gf-fill')) {
      map.addLayer({ id: 'tr-gl-gf-fill', type: 'fill', source: 'tr-gl-geofences', paint: { 'fill-color': ['get', 'clr'], 'fill-opacity': 0.14 } });
      map.addLayer({ id: 'tr-gl-gf-line', type: 'line', source: 'tr-gl-geofences', paint: { 'line-color': ['get', 'clr'], 'line-width': 1.5, 'line-dasharray': [3, 2] } });
    }
    upsertGeoJsonSource(map, 'tr-gl-tethers', { type: 'FeatureCollection', features: tetherFeats });
    if (!map.getLayer('tr-gl-tether-line')) {
      map.addLayer({ id: 'tr-gl-tether-line', type: 'line', source: 'tr-gl-tethers', paint: { 'line-color': ['get', 'clr'], 'line-width': 1.6, 'line-dasharray': [2, 2] } });
    }
    upsertGeoJsonSource(map, 'tr-gl-route', { type: 'FeatureCollection', features: routeFeats });
    if (!map.getLayer('tr-gl-route-casing')) {
      map.addLayer({ id: 'tr-gl-route-casing', type: 'line', source: 'tr-gl-route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.92 } });
      map.addLayer({ id: 'tr-gl-route-core', type: 'line', source: 'tr-gl-route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#2563eb', 'line-width': 4.4 } });
    }
    upsertGeoJsonSource(map, 'tr-gl-completed', { type: 'FeatureCollection', features: [] });
    if (!map.getLayer('tr-gl-completed-line')) {
      map.addLayer({ id: 'tr-gl-completed-line', type: 'line', source: 'tr-gl-completed', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#10b981', 'line-width': 5.6 } });
    }

    // 5. Markers (only rebuild when structural signature changes)
    const sig = [
      trState.mode,
      trState.selectedUserKey,
      trState.selectedDate,
      trState.selectedStopId,
      trState.selectedTeamRepKey,
      trState.layers.labels,
      trState.layers.roadRoute,
      trState.routeReqId,
      trState.routeStatus,
      trState.searchPin ? `${trState.searchPin.lat},${trState.searchPin.lon}` : ''
    ].join('|');

    if (sig !== trState.glMarkerSig) {
      trState.glMarkerSig = sig;
      clearGlMarkers();

      if (trState.mode === 'team') {
        for (const rep of (snap.reps || [])) {
          const isProd = rep.orderAmount > 0;
          const clr = isProd ? '#16a34a' : rep.physVisits > 0 ? '#2563eb' : rep.calls > 0 ? '#d97706' : '#e11d48';
          const el = document.createElement('div');
          el.className = 'tr-gl-team-marker';
          const labelTxt = trState.layers.labels
            ? `<div class="tr-gl-team-pill">${esc(rep.name.split(' ')[0])}${isProd ? ` · ₹${Math.round(rep.orderAmount).toLocaleString('en-IN')}` : ` (${rep.calls})`}</div>`
            : '';
          el.innerHTML = `<div class="tr-gl-team-inner"><div class="tr-gl-team-dot" style="background:${clr}">${esc(rep.initials)}</div>${labelTxt}</div>`;
          el.addEventListener('click', ev => { ev.stopPropagation(); selectTeamRep(rep.key); });
          el.addEventListener('mouseenter', ev => {
            const vr = $('trMapViewport')?.getBoundingClientRect();
            if (!vr) return;
            showHoverTooltip(`<b>${esc(rep.name)}</b> (${esc(rep.zone)})<div>Calls: <b>${rep.calls}</b> · PC: <b>${rep.productive}</b> · Physical: <b>${rep.physVisits}</b></div><div style="color:#4ade80;font-weight:700;">Secondary: ₹${Math.round(rep.orderAmount).toLocaleString('en-IN')}</div>`, ev.clientX - vr.left, ev.clientY - vr.top);
          });
          el.addEventListener('mouseleave', () => showHoverTooltip(''));
          const mk = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([rep.lon, rep.lat]).addTo(map);
          if (trState.selectedTeamRepKey === rep.key) el.style.zIndex = '10';
          trState.glMarkers.push(mk);
        }
      } else if (tour && tour.stops.length) {
        // Group co-located stops (<20m) so pins fan out gently while exact tip points cleanly
        const colocOffsets = [];
        for (let i = 0; i < tour.stops.length; i++) {
          let overlap = 0;
          for (let j = 0; j < i; j++) {
            const dm = haversine({ lat: tour.stops[i].lat, lon: tour.stops[i].lon }, { lat: tour.stops[j].lat, lon: tour.stops[j].lon }) || 0;
            if (dm < 25) overlap++;
          }
          if (overlap > 0) {
            const ang = (overlap * 65 - 30) * Math.PI / 180;
            colocOffsets.push([Math.round(Math.cos(ang) * 18), Math.round(Math.sin(ang) * 14)]);
          } else {
            colocOffsets.push([0, 0]);
          }
        }

        // Precision Bottom-Tip SVG Teardrop Stop Markers
        tour.stops.forEach((s, idx) => {
          const st = STOP_TYPES[s.type] || STOP_TYPES.activity;
          const isSel = trState.selectedStopId === s.id;
          const [ox, oy] = colocOffsets[idx];
          const el = document.createElement('div');
          el.className = 'tr-gl-pin-wrap';
          if (isSel) el.style.zIndex = '20';
          else if (s.orderAmount > 0 || s.type === 'attendance' || s.type === 'eod') el.style.zIndex = '10';

          const amtTag = s.orderAmount > 0 ? ` · ₹${Math.round(s.orderAmount).toLocaleString('en-IN')}` : '';
          const showBadge = trState.layers.labels && (isSel || ox === 0 || s.orderAmount > 0 || s.type === 'attendance' || s.type === 'eod');
          const badge = showBadge
            ? `<div class="tr-gl-pin-badge ${s.orderAmount > 0 ? 'has-order' : ''}" style="border-color:${st.color}">${esc((s.shortName || s.name) + amtTag)}</div>`
            : '';

          el.innerHTML = `<div class="tr-gl-pin-inner" style="${isSel ? 'transform:scale(1.2);' : ''}">
            <svg class="tr-gl-pin-svg" viewBox="-15 -36 30 38" width="30" height="38">
              <circle cx="0" cy="0" r="2.2" fill="#0f172a" opacity="0.4"/>
              <path d="M0,0 C-5.5,-8.5 -12.5,-14.5 -12.5,-21.5 A12.5,12.5 0 1,1 12.5,-21.5 C12.5,-14.5 5.5,-8.5 0,0 Z" fill="${st.color}" stroke="${isSel ? '#0f172a' : '#ffffff'}" stroke-width="${isSel ? 2.2 : 1.7}"/>
              <text x="0" y="-17.5" text-anchor="middle" font-size="10.5" font-weight="800" fill="${st.textColor}" font-family="Manrope,sans-serif">${s.seq}</text>
            </svg>${badge}</div>`;
          el.addEventListener('click', ev => { ev.stopPropagation(); if (!trState.pickTargetKey) selectStop(s.id, false); });
          el.addEventListener('mouseenter', ev => {
            const vr = $('trMapViewport')?.getBoundingClientRect();
            if (!vr) return;
            showHoverTooltip(`<b>#${s.seq} ${esc(s.name)}</b><div>${esc(st.label)} · ${esc(s.timeLabel)}</div>${s.orderAmount > 0 ? `<div style="color:#4ade80;font-weight:700;">Secondary Order: ₹${Math.round(s.orderAmount).toLocaleString('en-IN')}</div>` : ''}<div style="color:#94a3b8;">Click pin for GPS & outlet audit</div>`, ev.clientX - vr.left, ev.clientY - vr.top);
          });
          el.addEventListener('mouseleave', () => showHoverTooltip(''));
          trState.glMarkers.push(new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [ox, oy] }).setLngLat([s.lon, s.lat]).addTo(map));
        });

        // Draggable road waypoint handles on legs
        if (trState.layers.roadRoute) {
          for (const leg of tour.legs) {
            const pts = leg.pts && leg.pts.length >= 2 ? leg.pts : [[leg.from.lat, leg.from.lon], [leg.to.lat, leg.to.lon]];
            const mid = pts[Math.floor(pts.length / 2)];
            if (leg.km >= 0.08) {
              const hel = document.createElement('div');
              hel.style.cssText = 'width:12px;height:12px;border-radius:50%;background:#fff;border:2.5px solid #1d4ed8;cursor:move;box-shadow:0 1px 4px rgba(0,0,0,.35)';
              hel.title = `Drag to move route onto another street (${leg.from.shortName} → ${leg.to.shortName})`;
              const hm = new maplibregl.Marker({ element: hel, draggable: true }).setLngLat([mid[1], mid[0]]).addTo(map);
              hm.on('dragend', () => {
                const ll = hm.getLngLat();
                const nextVias = [...(leg.vias || []), { lat: ll.lat, lon: ll.lng }];
                leg.vias = nextVias;
                setLegVia(tour.day, leg.legKey, nextVias);
                tour.hasVias = true;
                resolveRoadRoutesForTour(tour);
              });
              trState.glMarkers.push(hm);
            }
          }
        }
      }

      if (trState.searchPin) {
        const sp = trState.searchPin;
        const selEl = document.createElement('div');
        selEl.innerHTML = `<div style="background:#ef4444;color:#fff;padding:4px 8px;border-radius:999px;font:800 11px sans-serif;border:2px solid #fff;box-shadow:0 4px 12px rgba(239,68,68,0.45);white-space:nowrap;">📍 ${esc(sp.name)}</div>`;
        trState.glMarkers.push(new maplibregl.Marker({ element: selEl, anchor: 'bottom' }).setLngLat([sp.lon, sp.lat]).addTo(map));
      }
    }

    updateGlTourVehicle(tour, trState.animProgress);
  }

  // Instant Place / City / Area / Pincode / Outlet Search (Offline + OpenStreetMap Nominatim India)
  let _searchDebounce = null;
  function renderPlaceSearchResults(items) {
    const box = $('trPlaceResults');
    if (!box) return;
    if (!items.length) {
      box.innerHTML = '<div style="padding:10px;color:#64748b;font-size:11.5px;">No matching places found in India.</div>';
      box.classList.remove('hidden');
      return;
    }
    box.innerHTML = items.map((it, i) => `
      <button type="button" class="tr-place-item" data-place-idx="${i}">
        <div><strong>${esc(it.title)}</strong><small>${esc(it.sub || '')}</small></div>
        <span class="tr-place-tag">${esc(it.tag || 'Place')}</span>
      </button>`).join('');
    box.classList.remove('hidden');
    box._items = items;
    box.querySelectorAll('[data-place-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const picked = box._items?.[Number(btn.dataset.placeIdx)];
        if (picked) flyToSearchPlace(picked);
      });
    });
  }

  function flyToSearchPlace(place) {
    $('trPlaceResults')?.classList.add('hidden');
    if ($('trPlaceSearchInput')) $('trPlaceSearchInput').value = place.title;
    $('trPlaceClearBtn')?.classList.remove('hidden');
    trState.searchPin = { lat: place.lat, lon: place.lon, name: place.title };
    trState.glMarkerSig = '';
    const zoomTarget = place.zoom || 13.5;
    const scaleTarget = 512 * Math.pow(2, zoomTarget);
    const m = latLonToMerc(place.lat, place.lon);
    animateViewTo(m.x, m.y, scaleTarget, 650);
    drawMap();
  }

  function searchLocalPlaces(qStr) {
    const q = qStr.trim().toLowerCase();
    if (!q) return [];
    const geo = ensureGeoIndex();
    const out = [];
    for (const c of geo.cities) {
      if (c.name.toLowerCase().includes(q) || (c.district && c.district.toLowerCase().includes(q))) {
        out.push({ title: c.name, sub: `${c.district || ''} ${c.state || ''}`.trim(), tag: 'City', lat: c.lat, lon: c.lon, zoom: 11.8 });
        if (out.length >= 4) break;
      }
    }
    for (const st of geo.states) {
      if (st.name.toLowerCase().includes(q) || (st.capital && st.capital.toLowerCase().includes(q))) {
        out.push({ title: st.name, sub: `Capital: ${st.capital} · ${st.zone} Zone`, tag: 'State', lat: st.label[0], lon: st.label[1], zoom: 7.4 });
      }
    }
    for (const dt of geo.districts) {
      if (dt.name.toLowerCase().includes(q)) {
        out.push({ title: `${dt.name} District`, sub: `${dt.state} (${dt.count} outlets)`, tag: 'District', lat: dt.lat, lon: dt.lon, zoom: 10.6 });
        if (out.length >= 8) break;
      }
    }
    for (const mp of geo.masterPoints) {
      if ((mp.name && mp.name.toLowerCase().includes(q)) || (mp.city && mp.city.toLowerCase().includes(q))) {
        out.push({ title: mp.name, sub: [mp.city, mp.district, mp.state].filter(Boolean).join(', '), tag: 'Outlet', lat: mp.lat, lon: mp.lon, zoom: 15.2 });
        if (out.length >= 10) break;
      }
    }
    return out.slice(0, 8);
  }

  function handlePlaceSearchInput(valStr) {
    const q = valStr.trim();
    $('trPlaceClearBtn')?.classList.toggle('hidden', !q);
    if (!q) {
      $('trPlaceResults')?.classList.add('hidden');
      return;
    }
    const local = searchLocalPlaces(q);
    if (local.length) renderPlaceSearchResults(local);

    clearTimeout(_searchDebounce);
    if (q.length < 3 || typeof fetch !== 'function') return;
    _searchDebounce = setTimeout(async () => {
      try {
        const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&limit=6&q=${encodeURIComponent(q)}`, {
          headers: { Accept: 'application/json' }
        });
        if (!resp.ok) return;
        const rows = await resp.json();
        const remote = (rows || []).map(r => {
          const nm = (r.display_name || '').split(',')[0].trim();
          const sub = (r.display_name || '').split(',').slice(1, 4).join(',').trim();
          const z = ['city', 'state', 'administrative'].includes(r.type) ? 11.2 : 14.2;
          return { title: nm || q, sub, tag: r.type || 'Area', lat: Number(r.lat), lon: Number(r.lon), zoom: z };
        }).filter(x => Number.isFinite(x.lat) && Number.isFinite(x.lon));
        const seen = new Set(local.map(x => `${x.title.toLowerCase()}|${x.tag}`));
        const merged = [...local, ...remote.filter(r => !seen.has(`${r.title.toLowerCase()}|${r.tag}`))].slice(0, 9);
        if ($('trPlaceSearchInput')?.value.trim()) renderPlaceSearchResults(merged);
      } catch {}
    }, 300);
  }

  // ---------- Persistent Zero-Flicker Slippy Basemap Tile Engine (No API Key Required) ----------
  const tileUrlFor = (style, z, x, y) => {
    if (style === 'osm') return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    if (style === 'hybrid') return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    if (style === 'hybrid_trans') return `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`;
    if (style === 'hybrid_labels') return `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`;
    if (style === 'terrain') return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
    if (style === 'dark') return `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${y}/${x}`;
    if (style === 'dark_labels') return `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/${z}/${y}/${x}`;
    // Default realistic streets: Esri World Street Map (falls back cleanly to OSM if needed)
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
  };

  function syncTileLayer(W, H) {
    const container = $('trTileLayer');
    if (!container || typeof document === 'undefined') return;
    if (trState.basemap === 'offline' || !trState.layers.streetTiles) {
      if (container.childElementCount > 0) container.innerHTML = '';
      return;
    }

    const z = Math.max(4, Math.min(18, Math.round(Math.log2(trState.view.scale / 256))));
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
    if ((txMax - txMin + 1) * (tyMax - tyMin + 1) > 64) return;

    const needed = new Map();
    const layers = trState.basemap === 'hybrid'
      ? ['hybrid', 'hybrid_trans', 'hybrid_labels']
      : trState.basemap === 'dark'
        ? ['dark', 'dark_labels']
        : [trState.basemap];

    for (let li = 0; li < layers.length; li++) {
      const layerStyle = layers[li];
      for (let tx = txMin; tx <= txMax; tx++) {
        for (let ty = tyMin; ty <= tyMax; ty++) {
          const sx = (tx / n - trState.view.cx) * trState.view.scale + W / 2;
          const sy = (ty / n - trState.view.cy) * trState.view.scale + H / 2;
          const tKey = `${layerStyle}|${z}|${tx}|${ty}`;
          needed.set(tKey, { layerStyle, layerZ: li + 1, z, tx, ty, sx, sy, w: tilePx + 0.8, h: tilePx + 0.8 });
        }
      }
    }

    // Reuse existing cached tile DOM nodes cleanly so pan/zoom/animation NEVER flickers
    const existingByKey = new Map();
    for (const node of [...container.children]) {
      const k = node.dataset?.tileKey;
      if (!k || !needed.has(k)) {
        container.removeChild(node);
      } else {
        existingByKey.set(k, node);
      }
    }

    const isOverlay = ls => ls === 'hybrid_trans' || ls === 'hybrid_labels' || ls === 'dark_labels';
    for (const [k, info] of needed.entries()) {
      let img = existingByKey.get(k);
      if (!img) {
        img = document.createElement('img');
        img.className = 'tr-tile-img';
        img.alt = '';
        img.decoding = 'async';
        img.dataset.tileKey = k;
        img.onload = () => img.classList.add('loaded');
        img.onerror = () => {
          if (!img.dataset.osmFallback && !isOverlay(info.layerStyle)) {
            img.dataset.osmFallback = '1';
            img.src = `https://tile.openstreetmap.org/${info.z}/${info.tx}/${info.ty}.png`;
          }
        };
        img.src = tileUrlFor(info.layerStyle, info.z, info.tx, info.ty);
        container.appendChild(img);
      }
      img.style.left = `${info.sx.toFixed(1)}px`;
      img.style.top = `${info.sy.toFixed(1)}px`;
      img.style.width = `${info.w.toFixed(1)}px`;
      img.style.height = `${info.h.toFixed(1)}px`;
      img.style.zIndex = String(info.layerZ);
    }
  }

  // ---------- Live Secondary Team & Heat Snapshot Builder ----------
  function buildTeamSnapshot(dailyRows) {
    const rows = (dailyRows && dailyRows.length) ? dailyRows : (model.daily || []);
    const byRep = new Map();
    const heatPoints = [];

    for (const d of rows) {
      const repKey = `${key(d._user)}|||${d._name}`;
      let rec = byRep.get(repKey);
      if (!rec) {
        rec = {
          key: repKey,
          user: d._user,
          name: d._name,
          zone: canonicalZone ? canonicalZone(d._zone) : (d._zone || 'Unassigned'),
          desig: d._designation || '',
          days: 0,
          calls: 0,
          productive: 0,
          physVisits: 0,
          orderAmount: 0,
          orderCount: 0,
          bestDate: d._date,
          bestDateCalls: -1,
          coords: [],
          primaryCoord: null,
          city: ''
        };
        byRep.set(repKey, rec);
      }
      rec.days += 1;
      const dayCalls = d._allVisits ? d._allVisits.length : (d._totalCalls || 0);
      rec.calls += dayCalls;
      rec.productive += (d._productive || 0);
      rec.physVisits += (d._verifiedPhysicalCount || 0);
      rec.orderAmount += (d._orderReportAmount || 0);
      rec.orderCount += (d._orderReportCount || 0);
      if (dayCalls >= rec.bestDateCalls && d._date) {
        rec.bestDateCalls = dayCalls;
        rec.bestDate = d._date;
      }

      const tryCoords = [];
      for (const v of (d._allVisits || [])) {
        const c = coord(v._callCoord) || coord(v._orderCoord) || coord(v._outletCoord);
        if (c) {
          tryCoords.push(c);
          const amt = v._orderAmount || 0;
          heatPoints.push({ lat: c.lat, lon: c.lon, weight: 1 + Math.min(8, amt / 6000) });
        }
      }
      const attC = coord(d._attendanceLocation) || coord(val(d._raw, 'Attendance_Location', 'Location'));
      if (attC) tryCoords.push(attC);
      const fcC = d._raw ? coord(`${val(d._raw, 'First_Call_latitude')},${val(d._raw, 'First_Call_longitude')}`) : null;
      if (fcC) tryCoords.push(fcC);

      if (tryCoords.length) {
        rec.coords.push(...tryCoords);
        rec.primaryCoord = tryCoords[0];
        if (!rec.city) {
          const ctx = lookupGeoContext(rec.primaryCoord.lat, rec.primaryCoord.lon);
          rec.city = d._firstCallCity || d._attendanceCity || ctx.city || ctx.district || ctx.state || '';
        }
      }
    }

    const out = [];
    for (const rec of byRep.values()) {
      if (rec.coords.length > 1) {
        const avgLat = rec.coords.reduce((s, p) => s + p.lat, 0) / rec.coords.length;
        const avgLon = rec.coords.reduce((s, p) => s + p.lon, 0) / rec.coords.length;
        rec.lat = avgLat;
        rec.lon = avgLon;
      } else if (rec.primaryCoord) {
        rec.lat = rec.primaryCoord.lat;
        rec.lon = rec.primaryCoord.lon;
      } else {
        continue;
      }
      const ctx = lookupGeoContext(rec.lat, rec.lon);
      rec.state = ctx.state;
      rec.district = ctx.district;
      rec.initials = (rec.name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
      out.push(rec);
    }

    return { reps: out.sort((a, b) => b.orderAmount - a.orderAmount || b.calls - a.calls), heatPoints };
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

  function showHoverTooltip(html, sx, sy) {
    const tt = $('trHoverTooltip');
    if (!tt) return;
    if (!html) { tt.classList.add('hidden'); return; }
    tt.innerHTML = html;
    tt.style.left = `${Math.max(10, Math.min(trState.viewport.w - 270, sx + 14))}px`;
    tt.style.top = `${Math.max(10, Math.min(trState.viewport.h - 110, sy - 14))}px`;
    tt.classList.remove('hidden');
  }

  function updateTourHud(tour, progress, frameIn) {
    const hud = $('trTourHud');
    if (!hud) return;
    if ((!trState.isPlaying && !trState.tourCompleted) || trState.mode !== 'single' || !tour || !tour.legs.length) {
      hud.classList.add('hidden');
      return;
    }
    const frame = frameIn || getTourFrameState(tour, progress);
    if (!frame || !frame.leg) { hud.classList.add('hidden'); return; }
    const leg = frame.leg;
    const totalSegs = tour.legs.length;
    const roadUsed = (leg.roads && leg.roads.length) ? leg.roads.slice(0, 2).join(' → ') : (leg.isRoad ? 'City Street' : 'Direct GPS Route');
    const pillTxt = frame.arrived
      ? `🏁 ARRIVED AT ${String(frame.toStop.shortName || 'EOD').toUpperCase()}`
      : `LIVE TOUR · ${trState.speed}×`;

    hud.innerHTML = `
      <span class="tr-hud-pill">${esc(pillTxt)}</span>
      <div class="tr-hud-metric"><small>Sim Clock</small><b>${esc(clockLabel(frame.simMin))}</b></div>
      <div class="tr-hud-metric"><small>${frame.arrived ? 'Completed Route' : `Leg ${frame.legIdx + 1}/${totalSegs}`}</small><b>${esc(frame.arrived ? `${frame.fromStop.shortName} → ${frame.toStop.shortName}` : `${leg.from.shortName || leg.from.name} → ${leg.to.shortName || leg.to.name}`)}</b></div>
      <div class="tr-hud-metric"><small>Via Street / Road</small><b>${esc(roadUsed)}</b></div>
      <div class="tr-hud-metric"><small>Distance · Orders</small><b>${frame.cumKm.toFixed(1)} km · ₹${Math.round(frame.cumOrders).toLocaleString('en-IN')}</b></div>`;
    hud.classList.remove('hidden');

    const slider = $('trScrubberSlider');
    const sLbl = $('trScrubberLabel');
    if (slider && sLbl && frame.activeStop) {
      slider.value = String(frame.activeStop.seq);
      sLbl.textContent = frame.arrived
        ? `Tour Complete (${frame.fromStop.shortName} → ${frame.toStop.shortName}): ${frame.cumKm.toFixed(1)} km`
        : `Stop ${frame.activeStop.seq} of ${tour.stops.length}: ${frame.activeStop.name} (${frame.activeStop.timeLabel})`;
    }
  }

  function drawMap() {
    if (glAvailable()) {
      const svgEl = $('trMapSvg');
      const tileEl = $('trTileLayer');
      if (svgEl) svgEl.style.display = 'none';
      if (tileEl) tileEl.style.display = 'none';
      syncGlLayers();
      const sb = computeScaleBar();
      const sbEl = $('trScaleBar');
      if (sbEl) sbEl.innerHTML = `<div class="tr-scale-line" style="width:${sb.px}px"></div><span>${esc(sb.label)}</span>`;
      const tlLL = screenToLatLon(0, 0), brLL = screenToLatLon(trState.viewport.w, trState.viewport.h);
      drawMiniMap(trState.viewport.w, trState.viewport.h, tlLL, brLL);
      return;
    }
    if ($('trGlMap')) $('trGlMap').classList.add('hidden');
    const svg = $('trMapSvg');
    if (!svg) return;
    svg.style.display = 'block';
    if ($('trTileLayer')) $('trTileLayer').style.display = 'block';
    const rect = svg.getBoundingClientRect();
    if (rect.width > 100 && rect.height > 100) {
      trState.viewport.w = Math.round(rect.width);
      trState.viewport.h = Math.round(rect.height);
    }
    const W = trState.viewport.w, H = trState.viewport.h;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    // Sync persistent flicker-free raster tile layer underneath SVG
    syncTileLayer(W, H);

    const geo = ensureGeoIndex();
    const tlLL = screenToLatLon(0, 0);
    const brLL = screenToLatLon(W, H);
    const spanLon = Math.abs(brLL.lon - tlLL.lon);
    const isRasterTiles = trState.basemap !== 'offline' && trState.layers.streetTiles;
    const isDarkTheme = trState.basemap === 'dark' || trState.basemap === 'hybrid';
    const inView = (lat, lon, pad = 0.6) =>
      lat >= brLL.lat - pad && lat <= tlLL.lat + pad && lon >= tlLL.lon - pad && lon <= brLL.lon + pad;

    const parts = [];

    parts.push(`<defs>
      <filter id="trPinShadow" x="-40%" y="-30%" width="180%" height="180%">
        <feDropShadow dx="0" dy="2.5" stdDeviation="2.4" flood-color="#0f172a" flood-opacity="0.38"/>
      </filter>
      <filter id="trGlowRoute" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="0" stdDeviation="3.2" flood-color="#10b981" flood-opacity="0.72"/>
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
      <radialGradient id="trSalesHeatBlob" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f97316" stop-opacity="0.46"/>
        <stop offset="45%" stop-color="#eab308" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#eab308" stop-opacity="0"/>
      </radialGradient>
    </defs>`);

    // Offline India Ocean background only when raster basemap is turned off
    if (!isRasterTiles) {
      parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#trSeaGrad)"/>`);
      if (spanLon > 12) {
        const arab = projectToScreen(15.5, 69.2);
        const bengal = projectToScreen(14.8, 88.2);
        const indOc = projectToScreen(7.4, 78.5);
        parts.push(`<g class="tr-water-labels" pointer-events="none" font-style="italic" font-weight="700" letter-spacing="2.4" fill="#6b9bc2" opacity="0.72" font-size="11">
          <text x="${arab.x.toFixed(1)}" y="${arab.y.toFixed(1)}" text-anchor="middle">ARABIAN SEA</text>
          <text x="${bengal.x.toFixed(1)}" y="${bengal.y.toFixed(1)}" text-anchor="middle">BAY OF BENGAL</text>
          <text x="${indOc.x.toFixed(1)}" y="${indOc.y.toFixed(1)}" text-anchor="middle">INDIAN OCEAN</text>
        </g>`);
      }
    }

    // Layer 1: Indian States Polygons (solid fills in offline mode; crisp subtle boundaries on live basemaps)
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
        const fillVal = isRasterTiles ? 'transparent' : (isActive && spanLon > 3 ? '#f7eed8' : st.fill);
        const strokeVal = isRasterTiles
          ? (isDarkTheme ? 'rgba(148,163,184,0.42)' : 'rgba(51,65,85,0.28)')
          : (isActive ? '#8d7a5c' : '#bca989');
        statePolys.push(`<polygon points="${pts}" fill="${fillVal}" stroke="${strokeVal}" stroke-width="${spanLon > 10 ? 1.0 : 1.3}" stroke-linejoin="round"><title>${esc(st.name)} · Capital: ${esc(st.capital)} (${esc(st.zone)} Zone)</title></polygon>`);

        if (!isRasterTiles && spanLon > 1.0) {
          const lp = projectToScreen(st.label[0], st.label[1]);
          if (lp.x > 16 && lp.x < W - 16 && lp.y > 16 && lp.y < H - 16) {
            const fs = spanLon > 20 ? 9 : spanLon > 10 ? 10.5 : 13;
            const labelTxt = spanLon > 24 ? st.code : st.name.toUpperCase();
            stateLabels.push(`<text x="${lp.x.toFixed(1)}" y="${lp.y.toFixed(1)}" text-anchor="middle" font-size="${fs}" font-weight="800" letter-spacing="1.1" fill="${isActive ? '#475569' : '#857458'}" opacity="${spanLon > 4.5 ? 0.84 : 0.42}" pointer-events="none">${esc(labelTxt)}</text>`);
          }
        }
      }
      parts.push(`<g class="tr-states" ${!isRasterTiles && spanLon > 6 ? 'filter="url(#trCoastShadow)"' : ''}>${statePolys.join('')}</g>`);
      if (stateLabels.length) parts.push(`<g class="tr-state-labels">${stateLabels.join('')}</g>`);
    }

    // Subtle Graticule Grid (offline vector mode)
    if (!isRasterTiles) {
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
          distPolys.push(`<polygon points="${pts}" fill="${isRasterTiles ? '#2563eb' : '#dfcfa8'}" fill-opacity="${isRasterTiles ? 0.04 : 0.28}" stroke="${isRasterTiles ? '#38bdf8' : '#bda476'}" stroke-opacity="${isRasterTiles ? 0.45 : 0.9}" stroke-width="1" stroke-dasharray="4,3"><title>${esc(dt.name)} District, ${esc(dt.state)} (${dt.count} outlets)</title></polygon>`);
        }
        const dp = projectToScreen(dt.lat, dt.lon);
        if (!isRasterTiles && dp.x > 25 && dp.x < W - 25 && dp.y > 25 && dp.y < H - 35 && spanLon < 6.5) {
          distLabels.push(`<text x="${dp.x.toFixed(1)}" y="${(dp.y - 8).toFixed(1)}" text-anchor="middle" font-size="${spanLon < 1.2 ? 10.5 : 9.2}" font-weight="700" font-style="italic" fill="#80694c" opacity="0.78" stroke="#f8f5ee" stroke-width="2.5" paint-order="stroke" pointer-events="none">${esc(dt.name)} Dist.</text>`);
        }
      }
      parts.push(`<g class="tr-districts">${distPolys.join('')}${distLabels.join('')}</g>`);
    }

    // Layer 3 & 4: Offline Rivers, Urban Halos & Highways (only in Offline Atlas mode)
    if (!isRasterTiles && spanLon < 2.2) {
      const halos = [];
      for (const c of geo.cities) {
        if (c.tier > 2 || !inView(c.lat, c.lon, 0.3)) continue;
        const p = projectToScreen(c.lat, c.lon);
        const r = Math.max(18, Math.min(95, (c.tier === 1 ? 0.09 : 0.045) * trState.view.scale / 360));
        halos.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}" fill="url(#trUrbanGlow)" pointer-events="none"/>`);
      }
      if (halos.length) parts.push(`<g class="tr-urban-zones">${halos.join('')}</g>`);
    }

    if (!isRasterTiles && trState.layers.rivers) {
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

    if (!isRasterTiles && trState.layers.highways) {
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
        dotEls.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.6" fill="${isDarkTheme ? '#cbd5e1' : '#475569'}" fill-opacity="0.52" stroke="#ffffff" stroke-width="0.75"><title>${esc(mp.name)} (${esc(mp.city || mp.district)})</title></circle>`);
        if (++drawn >= 450) break;
      }
      parts.push(`<g class="tr-master-outlets">${dotEls.join('')}</g>`);
    }

    // Layer 6: Offline Cities
    if (!isRasterTiles && trState.layers.cities) {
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

    // Layer 6b: Dynamic Secondary Sales Heatmap Overlay
    const snap = trState.teamSnap || buildTeamSnapshot(trState.filteredDailyCache);
    if (trState.layers.heatmap && snap.heatPoints && snap.heatPoints.length) {
      const heatEls = [];
      for (const hp of snap.heatPoints) {
        if (!inView(hp.lat, hp.lon, 0.8)) continue;
        const p = projectToScreen(hp.lat, hp.lon);
        const rad = Math.max(14, Math.min(54, 14 + hp.weight * 4.5));
        heatEls.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${rad.toFixed(1)}" fill="url(#trSalesHeatBlob)" pointer-events="none"/>`);
      }
      if (heatEls.length) parts.push(`<g class="tr-heatmap">${heatEls.join('')}</g>`);
    }

    // ============ MODE A: LIVE SECONDARY TEAM TERRITORY VIEW ============
    if (trState.mode === 'team') {
      const reps = snap.reps || [];
      // Zone Territory Convex Hulls
      if (trState.layers.geofence && reps.length) {
        const byZone = new Map();
        for (const r of reps) {
          for (const pt of r.coords) {
            if (!byZone.has(r.zone)) byZone.set(r.zone, []);
            byZone.get(r.zone).push([pt.lat, pt.lon]);
          }
        }
        const zPolys = [];
        for (const [zn, ptsLL] of byZone.entries()) {
          if (ptsLL.length < 3) continue;
          const hull = convexHull(ptsLL);
          const zc = ZONE_COLORS[zn] || { fill: '#6366f1', stroke: '#4338ca' };
          const sPts = hull.map(([la, lo]) => { const p = projectToScreen(la, lo); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(' ');
          zPolys.push(`<polygon points="${sPts}" fill="${zc.fill}" fill-opacity="0.09" stroke="${zc.stroke}" stroke-opacity="0.65" stroke-width="1.6" stroke-dasharray="5,4"/>`);
        }
        if (zPolys.length) parts.push(`<g class="tr-zone-hulls">${zPolys.join('')}</g>`);
      }

      // Dynamic Live Rep Beacons
      const teamEls = [];
      const labelBoxes = [];
      for (const rep of reps) {
        if (!inView(rep.lat, rep.lon, 0.5)) continue;
        const p = projectToScreen(rep.lat, rep.lon);
        const isSel = trState.selectedTeamRepKey === rep.key;
        const isProd = rep.orderAmount > 0;
        const clr = isProd ? '#16a34a' : rep.physVisits > 0 ? '#2563eb' : rep.calls > 0 ? '#d97706' : '#e11d48';
        const rCore = isSel ? 15 : (isProd ? 13 : 11);

        let ordChip = '';
        if (trState.layers.labels && spanLon < 16) {
          const shortNm = rep.name.split(' ')[0];
          const amtTxt = rep.orderAmount > 0 ? `${shortNm} · ₹${Math.round(rep.orderAmount).toLocaleString('en-IN')}` : `${shortNm} (${rep.calls})`;
          const cw = amtTxt.length * 5.8 + 14;
          const cx = p.x + rCore + 6;
          const cy = p.y - 10;
          const box = { x1: cx, x2: cx + cw, y1: cy - 9, y2: cy + 9 };
          if (isSel || !labelBoxes.some(b => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2))) {
            labelBoxes.push(box);
            ordChip = `<g pointer-events="none"><rect x="${cx.toFixed(1)}" y="${(cy - 9).toFixed(1)}" width="${cw.toFixed(1)}" height="18" rx="5" fill="${isDarkTheme ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.96)'}" stroke="${clr}" stroke-width="1.2"/><text x="${(cx + 6).toFixed(1)}" y="${(cy + 3).toFixed(1)}" font-size="9.5" font-weight="800" fill="${isDarkTheme ? '#f8fafc' : '#0f172a'}">${esc(amtTxt)}</text></g>`;
          }
        }

        teamEls.push(`${ordChip}<g class="tr-team-beacon" data-rep-key="${esc(rep.key)}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})" style="cursor:pointer" filter="url(#trPinShadow)">
          <circle class="tr-team-pulse" r="${rCore + 3}" fill="${clr}"/>
          <circle r="${rCore}" fill="${clr}" stroke="${isSel ? '#facc15' : '#ffffff'}" stroke-width="${isSel ? 3 : 2}"/>
          <text y="3.5" text-anchor="middle" font-size="9" font-weight="800" fill="#ffffff" pointer-events="none">${esc(rep.initials)}</text>
        </g>`);
      }
      parts.push(`<g class="tr-team-layer">${teamEls.join('')}</g>`);
      updateTourHud(null, 0);
    }

    // ============ MODE B: SINGLE REP STREET TOUR VIEW ============
    const tour = trState.mode === 'single' ? trState.tour : null;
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

      // Layer 6c: True 100m Geofence Circles & Storefront Verification Tethers when zoomed in
      if (trState.layers.geofence && spanLon < 0.45) {
        const geoEls = [];
        const centerMerc = mercToLatLon(trState.view.cx, trState.view.cy);
        const metersPerPx = (40075016.686 * Math.cos(centerMerc.lat * Math.PI / 180)) / trState.view.scale;
        const r100Px = Math.max(4, Math.min(180, 100 / Math.max(0.05, metersPerPx)));
        for (const item of screenStops) {
          const s = item.stop;
          if (s.outletLat && s.outletLon) {
            const op = projectToScreen(s.outletLat, s.outletLon);
            const verified = s.isGeoVerified;
            const gClr = verified ? '#16a34a' : '#dc2626';
            geoEls.push(`<circle cx="${op.x.toFixed(1)}" cy="${op.y.toFixed(1)}" r="${r100Px.toFixed(1)}" fill="${gClr}" fill-opacity="0.08" stroke="${gClr}" stroke-opacity="0.55" stroke-width="1.1" stroke-dasharray="3,2" pointer-events="none"/>`);
            geoEls.push(`<polygon points="${op.x.toFixed(1)},${(op.y - 5).toFixed(1)} ${(op.x + 5).toFixed(1)},${op.y.toFixed(1)} ${op.x.toFixed(1)},${(op.y + 5).toFixed(1)} ${(op.x - 5).toFixed(1)},${op.y.toFixed(1)}" fill="${gClr}" stroke="#ffffff" stroke-width="1.1"><title>Outlet Master Location: ${esc(s.name)}</title></polygon>`);
            if (Math.hypot(op.x - item.dispX, op.y - item.dispY) > 6) {
              geoEls.push(`<line x1="${item.dispX.toFixed(1)}" y1="${item.dispY.toFixed(1)}" x2="${op.x.toFixed(1)}" y2="${op.y.toFixed(1)}" stroke="${gClr}" stroke-width="1.3" stroke-dasharray="3,2" opacity="0.75" pointer-events="none"/>`);
            }
          }
        }
        if (geoEls.length) parts.push(`<g class="tr-geofences">${geoEls.join('')}</g>`);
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
        const routeCore = isDarkTheme ? (isHighlightedLeg ? '#38bdf8' : '#0ea5e9') : (isHighlightedLeg ? '#0284c7' : '#2563eb');
        const routeCasing = isDarkTheme ? 'rgba(15,23,42,0.88)' : '#ffffff';

        lineParts.push(`<path d="${dPath}" fill="none" stroke="${routeCasing}" stroke-width="${isHighlightedLeg ? 9 : 7.4}" stroke-linecap="round" stroke-linejoin="round" opacity="0.94"/>`);
        lineParts.push(`<path d="${dPath}" fill="none" stroke="${routeCore}" stroke-width="${isHighlightedLeg ? 5.2 : 4.2}" stroke-linecap="round" stroke-linejoin="round" ${!isRoad && trState.layers.roadRoute ? 'stroke-dasharray="7,5"' : ''}/>`);
        lineParts.push(`<path class="tr-flow-line" d="${dPath}" fill="none" stroke="#bae6fd" stroke-width="1.6" stroke-dasharray="6,11" stroke-linecap="round" pointer-events="none"/>`);

        const midInfo = polylinePointAndAngle(scrPts, 0.5);
        if (midInfo && midInfo.totalPx > 28) {
          const arrowInfo = polylinePointAndAngle(scrPts, 0.66) || midInfo;
          arrowParts.push(`<g transform="translate(${arrowInfo.x.toFixed(1)},${arrowInfo.y.toFixed(1)}) rotate(${arrowInfo.angle.toFixed(1)})" pointer-events="none"><polygon points="8,0 -5,-5.5 -2,0 -5,5.5" fill="${isHighlightedLeg ? '#0369a1' : '#1d4ed8'}" stroke="#ffffff" stroke-width="1.1"/></g>`);

          if (midInfo.totalPx > 46 && trState.layers.roadRoute) {
            handleParts.push(`<g class="tr-leg-handle" data-leg-idx="${leg.idx}" transform="translate(${midInfo.x.toFixed(1)},${midInfo.y.toFixed(1)})" style="cursor:move">
              <circle r="11" fill="transparent"/>
              <circle r="5.5" fill="#ffffff" stroke="#1d4ed8" stroke-width="2.2"/>
              <circle r="2" fill="#2563eb"/>
              <title>Drag to move route onto a different street (${esc(leg.from.shortName || leg.from.name)} → ${esc(leg.to.shortName || leg.to.name)})</title>
            </g>`);
          }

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

        (leg.vias || []).forEach((v, vi) => {
          const vp = projectToScreen(v.lat, v.lon);
          handleParts.push(`<g class="tr-via-node" data-leg-idx="${leg.idx}" data-via-idx="${vi}" transform="translate(${vp.x.toFixed(1)},${vp.y.toFixed(1)})" style="cursor:move">
            <circle r="11" fill="transparent"/>
            <circle r="6" fill="#f59e0b" stroke="#ffffff" stroke-width="2"/>
            <title>Custom route waypoint · Drag to move · Double-click to remove</title>
          </g>`);
        });
      }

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

      // Glowing Completed Trail + Smooth Rotating Vehicle Navigation Arrow during Live Tour Playback (Attendance -> EOD)
      if ((trState.isPlaying || trState.tourCompleted) && tour.legs.length >= 1) {
        const frame = getTourFrameState(tour, trState.animProgress);
        if (frame && frame.geoPt) {
          const completedPaths = [];
          for (let k = 0; k < frame.legIdx; k++) {
            const lPts = (tour.legs[k].pts || []).map(([la, lo]) => projectToScreen(la, lo));
            if (lPts.length >= 2) completedPaths.push(polylinePath(lPts));
          }
          if (frame.geoPt.sliced && frame.geoPt.sliced.length >= 2) {
            completedPaths.push(polylinePath(frame.geoPt.sliced.map(([la, lo]) => projectToScreen(la, lo))));
          }
          if (completedPaths.length) {
            parts.push(`<g filter="url(#trGlowRoute)" pointer-events="none">${completedPaths.map(dp => `<path d="${dp}" fill="none" stroke="#10b981" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}</g>`);
          }
          const bp = projectToScreen(frame.geoPt.lat, frame.geoPt.lon);
          parts.push(`<g transform="translate(${bp.x.toFixed(1)},${bp.y.toFixed(1)})" pointer-events="none" filter="url(#trPinShadow)">
            <circle class="tr-team-pulse" r="19" fill="#10b981"/>
            <circle r="13" fill="#0f172a" stroke="#10b981" stroke-width="2.5"/>
            <g transform="rotate(${(frame.geoPt.angle || 0).toFixed(1)})">
              <polygon points="8,0 -5,-5 -2.5,0 -5,5" fill="#34d399" stroke="#ffffff" stroke-width="0.9"/>
            </g>
          </g>`);
          updateTourHud(tour, trState.animProgress, frame);
        }
      } else {
        updateTourHud(null, 0);
      }

      const tethers = screenStops.filter(s => s.isOffset).map(s =>
        `<line x1="${s.p.x.toFixed(1)}" y1="${s.p.y.toFixed(1)}" x2="${s.dispX.toFixed(1)}" y2="${s.dispY.toFixed(1)}" stroke="#475569" stroke-width="1.1" stroke-dasharray="2,2"/>`
      );
      if (tethers.length) parts.push(`<g class="tr-tethers">${tethers.join('')}</g>`);

      // Numbered Glossy Teardrop Pins + Stop Callouts + Productive ₹ Chips
      const pinEls = [];
      const calloutBoxes = [];
      for (const item of screenStops) {
        const s = item.stop;
        const st = STOP_TYPES[s.type] || STOP_TYPES.activity;
        const isSel = trState.selectedStopId === s.id;
        const sc = isSel ? 1.26 : 1;

        let callout = '';
        if (trState.layers.labels && spanLon < 2.2) {
          const amtTag = s.orderAmount > 0 ? ` · ₹${Math.round(s.orderAmount).toLocaleString('en-IN')}` : '';
          const lbl = (s.shortName || s.name) + amtTag;
          const cw = lbl.length * 5.7 + 14;
          const cx = item.dispX + 16;
          const cy = item.dispY - 24;
          const box = { x1: cx, x2: cx + cw, y1: cy - 9, y2: cy + 9 };
          const collides = calloutBoxes.some(b => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2));
          if (!collides || isSel || s.orderAmount > 0 || s.type === 'attendance' || s.type === 'eod') {
            calloutBoxes.push(box);
            callout = `<g pointer-events="none"><rect x="${cx.toFixed(1)}" y="${(cy - 9).toFixed(1)}" width="${cw.toFixed(1)}" height="18" rx="4.5" fill="${s.orderAmount > 0 ? 'rgba(240,253,244,0.97)' : 'rgba(255,255,255,0.95)'}" stroke="${st.color}" stroke-width="${s.orderAmount > 0 ? 1.4 : 1}"/><text x="${(cx + 6).toFixed(1)}" y="${(cy + 3.2).toFixed(1)}" font-size="9.2" font-weight="800" fill="${s.orderAmount > 0 ? '#14532d' : '#0f172a'}">${esc(lbl)}</text></g>`;
          }
        }

        pinEls.push(`${callout}<g class="tr-pin" data-stop-id="${esc(s.id)}" transform="translate(${item.dispX.toFixed(1)},${item.dispY.toFixed(1)}) scale(${sc})" style="cursor:pointer" filter="url(#trPinShadow)">
          ${isSel ? `<circle cx="0" cy="-19" r="19" fill="${st.color}" opacity="0.22"/>` : ''}
          <path d="M0,0 C-5.5,-8.5 -12.5,-14.5 -12.5,-21.5 A12.5,12.5 0 1,1 12.5,-21.5 C12.5,-14.5 5.5,-8.5 0,0 Z" fill="${st.color}" stroke="${isSel ? '#0f172a' : st.stroke}" stroke-width="${isSel ? 2.2 : 1.3}"/>
          <circle cx="-3.5" cy="-25.5" r="3" fill="#ffffff" opacity="0.22" pointer-events="none"/>
          <text x="0" y="-18" text-anchor="middle" font-size="10.5" font-weight="800" fill="${st.textColor}" pointer-events="none">${s.seq}</text>
        </g>`);
      }
      parts.push(`<g class="tr-pins">${pinEls.join('')}</g>`);
    }

    svg.innerHTML = parts.join('');

    // Wire Pin clicks & hover tooltips (Single Tour)
    svg.querySelectorAll('.tr-pin').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        if (trState.pickTargetKey) return;
        selectStop(el.dataset.stopId, false);
      });
      el.addEventListener('mouseenter', e => {
        const stop = trState.tour?.stops?.find(s => s.id === el.dataset.stopId);
        if (!stop) return;
        const vr = svg.getBoundingClientRect();
        showHoverTooltip(`<b>#${stop.seq} ${esc(stop.name)}</b><div>${esc(STOP_TYPES[stop.type]?.label || stop.type)} · ${esc(stop.timeLabel)}</div>${stop.orderAmount > 0 ? `<div style="color:#4ade80;font-weight:700;">Secondary Order: ₹${Math.round(stop.orderAmount).toLocaleString('en-IN')}</div>` : ''}<div style="color:#94a3b8;">Click pin for full GPS audit</div>`, e.clientX - vr.left, e.clientY - vr.top);
      });
      el.addEventListener('mouseleave', () => showHoverTooltip(''));
    });

    // Wire Live Team Beacon clicks & hover tooltips
    svg.querySelectorAll('.tr-team-beacon').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        selectTeamRep(el.dataset.repKey);
      });
      el.addEventListener('mouseenter', e => {
        const rep = trState.teamSnap?.reps?.find(r => r.key === el.dataset.repKey);
        if (!rep) return;
        const vr = svg.getBoundingClientRect();
        showHoverTooltip(`<b>${esc(rep.name)}</b> <span style="color:#94a3b8;">(${esc(rep.zone)} · ${esc(rep.desig || 'Rep')})</span><div>Calls: <b>${rep.calls}</b> · Productive: <b>${rep.productive}</b> · Physical: <b>${rep.physVisits}</b></div><div style="color:#4ade80;font-weight:700;">Secondary Sales: ₹${Math.round(rep.orderAmount).toLocaleString('en-IN')} (${rep.orderCount} orders)</div><div style="color:#94a3b8;">Click to inspect or open Street Route</div>`, e.clientX - vr.left, e.clientY - vr.top);
      });
      el.addEventListener('mouseleave', () => showHoverTooltip(''));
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

  function selectTeamRep(repKey) {
    trState.selectedTeamRepKey = repKey;
    const popup = $('trMapPopup');
    const rep = trState.teamSnap?.reps?.find(r => r.key === repKey);
    if (!rep) { if (popup) popup.classList.add('hidden'); drawMap(); return; }
    const m = latLonToMerc(rep.lat, rep.lon);
    animateViewTo(m.x, m.y, Math.max(trState.view.scale, 110000), 380);
    if (popup) {
      const zc = ZONE_COLORS[rep.zone] || { fill: '#3b82f6', stroke: '#1d4ed8' };
      popup.innerHTML = `
        <div class="tr-popup-head">
          <span class="tr-popup-seq" style="background:${zc.fill};color:#ffffff;border:1px solid ${zc.stroke}">${esc(rep.initials)}</span>
          <div class="tr-popup-titles">
            <strong>${esc(rep.name)}</strong>
            <span>${esc(rep.zone)} Zone · ${esc(rep.desig || 'Field Rep')} · ${esc(rep.city || rep.state || 'Field')}</span>
          </div>
          <button type="button" class="tr-popup-close" id="trPopupClose" aria-label="Close popup">×</button>
        </div>
        <div class="tr-popup-grid">
          <div><small>Secondary Order Value</small><b>₹${Math.round(rep.orderAmount).toLocaleString('en-IN')} (${rep.orderCount} ord)</b></div>
          <div><small>Total / Productive Calls</small><b>${rep.calls} calls · ${rep.productive} PC</b></div>
          <div><small>Physical Visits (≤100m)</small><b>${rep.physVisits} verified visits</b></div>
          <div><small>Active Days in Filter</small><b>${rep.days} day${rep.days === 1 ? '' : 's'} · Best: ${dateLabel(rep.bestDate)}</b></div>
        </div>
        <div class="tr-popup-foot" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span><code>${rep.lat.toFixed(4)}, ${rep.lon.toFixed(4)}</code></span>
          <button type="button" class="button button-primary" id="trInspectRepRouteBtn" style="padding:5px 10px;font-size:11px;">🛣 Inspect Street Route →</button>
        </div>`;
      popup.classList.remove('hidden');
      $('trPopupClose')?.addEventListener('click', () => { trState.selectedTeamRepKey = null; popup.classList.add('hidden'); drawMap(); });
      $('trInspectRepRouteBtn')?.addEventListener('click', () => {
        setMapMode('single');
        trState.selectedUserKey = rep.key;
        trState.selectedDate = rep.bestDate;
        populateSelectors(trState.filteredDailyCache);
        updateActiveTour(true);
      });
    }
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
      animateViewTo(m.x, m.y, Math.max(trState.view.scale, 220000), 360);
    } else {
      drawMap();
    }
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

  // ---------- Smooth 60fps Road-Following Tour Animation (Attendance -> Stops -> EOD) ----------
  function stopTourAnimation(keepCompleted = false) {
    trState.isPlaying = false;
    if (!keepCompleted) trState.tourCompleted = false;
    if (trState.animTimer) { clearInterval(trState.animTimer); trState.animTimer = null; }
    if (trState.animRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(trState.animRafId);
      trState.animRafId = null;
    }
    trState.animLastTs = null;
    if (!keepCompleted) updateTourHud(null, 0);
    const btn = $('trPlayBtn');
    if (btn) btn.textContent = keepCompleted ? '↺ Replay Tour' : '▶ Play Tour';
  }

  function toggleTourAnimation() {
    if (trState.isPlaying) { stopTourAnimation(false); drawMap(); return; }
    if (trState.mode === 'team') setMapMode('single');
    if (!trState.tour || trState.tour.stops.length < 2) {
      if (typeof showToast === 'function') showToast('At least 2 geo-located stops are needed to play the route tour.');
      return;
    }
    const firstStop = trState.tour.stops[0];
    const lastStop = trState.tour.stops[trState.tour.stops.length - 1];
    if (typeof showToast === 'function') {
      const eodNote = lastStop.type === 'eod' ? '' : ' (EOD GPS missing — ends at last recorded stop)';
      showToast(`▶ Starting tour at #1 ${firstStop.shortName} (${firstStop.timeLabel}) → Ending at #${lastStop.seq} ${lastStop.shortName}${eodNote}`);
    }

    trState.tourCompleted = false;
    trState.selectedStopId = firstStop.id;
    highlightItineraryRow();
    if (trState.followCamera) {
      const m0 = latLonToMerc(firstStop.lat, firstStop.lon);
      trState.view.cx = m0.x;
      trState.view.cy = m0.y;
      trState.view.scale = Math.max(trState.view.scale, 512 * Math.pow(2, 12.6));
      if (glAvailable() && trState.glMap) {
        trState.glMap.jumpTo({ center: [firstStop.lon, firstStop.lat], zoom: Math.max(trState.glMap.getZoom(), 12.6) });
      }
    } else {
      fitRoute(false);
    }

    trState.isPlaying = true;
    trState.animProgress = 0;
    trState.animLastTs = null;
    const btn = $('trPlayBtn');
    if (btn) btn.textContent = '⏸ Pause Tour';

    const stepFrame = ts => {
      if (!trState.isPlaying) return;
      const now = ts || Date.now();
      const dtSec = trState.animLastTs ? Math.min(0.1, (now - trState.animLastTs) / 1000) : 0.016;
      trState.animLastTs = now;
      const speedFactor = Number(trState.speed || 2);
      const baseDurSec = Math.max(7, Math.min(24, trState.tour.legs.length * 2.1));
      trState.animProgress += (dtSec * speedFactor) / baseDurSec;

      if (trState.animProgress >= 1) {
        trState.animProgress = 1;
        trState.tourCompleted = true;
        trState.selectedStopId = lastStop.id;
        highlightItineraryRow();
        stopTourAnimation(true);
        if (glAvailable() && trState.glMap && trState.glStyleLoaded) {
          syncGlLayers();
          updateGlTourVehicle(trState.tour, 1);
        } else {
          drawMap();
        }
        return;
      }

      const frame = getTourFrameState(trState.tour, trState.animProgress);
      if (frame && frame.activeStop && trState.selectedStopId !== frame.activeStop.id) {
        trState.selectedStopId = frame.activeStop.id;
        highlightItineraryRow();
      }

      if (trState.followCamera && frame && frame.geoPt) {
        const pt = frame.geoPt;
        const m = latLonToMerc(pt.lat, pt.lon);
        trState.view.cx += (m.x - trState.view.cx) * 0.16;
        trState.view.cy += (m.y - trState.view.cy) * 0.16;
        if (glAvailable() && trState.glMap) {
          trState.glMap.jumpTo({ center: [pt.lon, pt.lat] });
        }
      }

      if (glAvailable() && trState.glMap && trState.glStyleLoaded) {
        updateGlTourVehicle(trState.tour, trState.animProgress);
      } else {
        drawMap();
      }
      if (typeof requestAnimationFrame === 'function') trState.animRafId = requestAnimationFrame(stepFrame);
    };

    if (typeof requestAnimationFrame === 'function') {
      trState.animRafId = requestAnimationFrame(stepFrame);
    } else {
      trState.animTimer = setInterval(() => stepFrame(Date.now()), 32);
    }
  }

  function setMapMode(mode) {
    trState.mode = mode === 'team' ? 'team' : 'single';
    stopTourAnimation();
    $('trMapPopup')?.classList.add('hidden');
    showHoverTooltip('');
    document.querySelectorAll('#trModeToggle [data-tr-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.trMode === trState.mode);
    });
    if (trState.mode === 'team') {
      trState.teamSnap = buildTeamSnapshot(trState.filteredDailyCache);
      trState.teamPoints = trState.teamSnap.reps.map(r => ({ lat: r.lat, lon: r.lon }));
      fitRoute(true);
    } else {
      fitRoute(true);
    }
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
    $('trZoomFit')?.addEventListener('click', () => fitRoute(true));
    $('trZoomIndia')?.addEventListener('click', () => fitIndia(true));

    $('trScopeRoute')?.addEventListener('click', () => fitRoute(true));
    $('trScopeDistrict')?.addEventListener('click', () => fitRouteDistrict(true));
    $('trScopeState')?.addEventListener('click', () => fitRouteState(true));
    $('trScopeIndia')?.addEventListener('click', () => fitIndia(true));

    document.querySelectorAll('#trModeToggle [data-tr-mode]').forEach(btn => {
      btn.addEventListener('click', () => setMapMode(btn.dataset.trMode));
    });
    $('trBasemapSelect')?.addEventListener('change', e => {
      trState.basemap = e.target.value || 'liberty';
      trState.layers.streetTiles = trState.basemap !== 'offline';
      drawMap();
    });
    $('trPitchBtn')?.addEventListener('click', () => {
      trState.is3D = !trState.is3D;
      $('trPitchBtn')?.classList.toggle('active', trState.is3D);
      if (glAvailable() && trState.glMap) {
        trState.glMap.easeTo({ pitch: trState.is3D ? 52 : 0, bearing: trState.is3D ? -15 : 0, duration: 500 });
      }
    });
    $('trPlaceSearchInput')?.addEventListener('input', e => handlePlaceSearchInput(e.target.value || ''));
    $('trPlaceSearchInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = $('trPlaceResults')?._items?.[0];
        if (first) flyToSearchPlace(first);
      } else if (e.key === 'Escape') {
        $('trPlaceResults')?.classList.add('hidden');
      }
    });
    $('trPlaceClearBtn')?.addEventListener('click', () => {
      if ($('trPlaceSearchInput')) $('trPlaceSearchInput').value = '';
      $('trPlaceClearBtn')?.classList.add('hidden');
      $('trPlaceResults')?.classList.add('hidden');
      trState.searchPin = null;
      trState.glMarkerSig = '';
      drawMap();
    });
    document.addEventListener('click', e => {
      const box = $('trPlaceSearchBox');
      if (box && !box.contains(e.target)) $('trPlaceResults')?.classList.add('hidden');
    });
    $('trSpeedSelect')?.addEventListener('change', e => {
      trState.speed = Number(e.target.value || 2);
    });
    $('trFollowChk')?.addEventListener('change', e => {
      trState.followCamera = Boolean(e.target.checked);
    });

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
        if (glAvailable() && trState.glMap) trState.glMap.easeTo({ center: [ll.lon, ll.lat], duration: 350 });
        else drawMap();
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
    trState.filteredDailyCache = (daily && daily.length) ? daily : (model.daily || []);
    trState.teamSnap = buildTeamSnapshot(trState.filteredDailyCache);
    trState.teamPoints = trState.teamSnap.reps.map(r => ({ lat: r.lat, lon: r.lon }));
    wireTravelRouteEvents();
    ensureGeoIndex();
    populateSelectors(daily);
    updateActiveTour(true);
  };

  window.openEmployeeTravelRoute = function (d) {
    if (!d) return;
    trState.mode = 'single';
    trState.filteredDailyCache = model.daily || [];
    trState.selectedUserKey = `${key(d._user)}|||${d._name}`;
    trState.selectedDate = d._date;
    document.querySelectorAll('#trModeToggle [data-tr-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.trMode === 'single');
    });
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
    getTourFrameState,
    buildTeamSnapshot,
    searchLocalPlaces,
    glStyleForBasemap,
    tileUrlFor,
    fetchRoadSegment
  };
})();
