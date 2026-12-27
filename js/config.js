/**
 * config.js
 * Map tile providers, route color palettes, transport mode metadata,
 * built-in offline city directory, and public sample demo datasets.
 */
(() => {
  'use strict';
  const TMS = (window.TMS = window.TMS || {});

  const CREATOR = {
    name: 'Om Pratap',
    // Replace with your exact LinkedIn profile URL if different:
    linkedinUrl: 'https://www.linkedin.com/in/om-pratap-s-70359134b/',
    githubUrl: 'https://github.com/ompratapsingh-collab/Travel-Map-Studio'
  };

  const REVEAL_START = 0.82;

  const PALETTES = {
    neon: ['#38bdf8', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#22d3ee', '#f97316'],
    sunset: ['#fb7185', '#fb923c', '#facc15', '#f472b6', '#c084fc', '#f59e0b', '#fb7185', '#fdba74'],
    aurora: ['#2dd4bf', '#38bdf8', '#818cf8', '#a3e635', '#34d399', '#60a5fa', '#c084fc', '#22d3ee'],
    minimal: ['#ffffff', '#e0f2fe', '#bae6fd', '#f1f5f9', '#7dd3fc', '#e2e8f0'],
    ember: ['#ef4444', '#f97316', '#facc15', '#fb7185', '#fb923c', '#fde047']
  };

  const MODE_COLORS = {
    FLYING: '#38bdf8',
    IN_TRAIN: '#fbbf24',
    IN_PASSENGER_VEHICLE: '#34d399',
    IN_FERRY: '#a78bfa',
    CYCLING: '#fb7185',
    WALKING: '#f472b6'
  };

  const MODE_META = {
    FLYING: { label: 'Flight', icon: '✈' },
    IN_TRAIN: { label: 'Train', icon: '🚆' },
    IN_PASSENGER_VEHICLE: { label: 'Drive', icon: '🚗' },
    IN_FERRY: { label: 'Ferry', icon: '⛴' },
    CYCLING: { label: 'Cycle', icon: '🚴' },
    WALKING: { label: 'Walk', icon: '🥾' }
  };

  const MAP_STYLES = {
    satHybrid: {
      name: 'Satellite Hybrid (HD)',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      overlayUrl: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      bg: '#070c14',
      isLight: false,
      isSatellite: true,
      exportSafe: true,
      cors: true,
      attribution: 'Esri · Maxar · Earthstar Geographics'
    },
    satClean: {
      name: 'Satellite Clean (HD)',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      bg: '#070c14',
      isLight: false,
      isSatellite: true,
      exportSafe: true,
      cors: true,
      attribution: 'Esri · Maxar · Earthstar Geographics'
    },
    dark: {
      name: 'Dark Neon',
      url: 'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      bg: '#090d14',
      isLight: false,
      isSatellite: false,
      exportSafe: true,
      cors: true,
      attribution: 'OpenStreetMap · CARTO'
    },
    darkMinimal: {
      name: 'Dark Minimal',
      url: 'https://a.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}@2x.png',
      bg: '#090d14',
      isLight: false,
      isSatellite: false,
      exportSafe: true,
      cors: true,
      attribution: 'OpenStreetMap · CARTO'
    },
    voyager: {
      name: 'Modern Voyager',
      url: 'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
      bg: '#e5ecf0',
      isLight: true,
      isSatellite: false,
      exportSafe: true,
      cors: true,
      attribution: 'OpenStreetMap · CARTO'
    },
    topo: {
      name: 'Terrain Relief',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Physical_Map/MapServer/tile/{z}/{y}/{x}',
      overlayUrl: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      bg: '#102030',
      isLight: false,
      isSatellite: true,
      exportSafe: true,
      cors: true,
      attribution: 'Esri · US National Park Service'
    },
    osm: {
      name: 'OpenStreetMap',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      bg: '#e5e7eb',
      isLight: true,
      isSatellite: false,
      exportSafe: true,
      cors: true,
      attribution: 'OpenStreetMap contributors'
    },
    googleSat: {
      name: 'Google Satellite (Preview)',
      url: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
      bg: '#070c14',
      isLight: false,
      isSatellite: true,
      exportSafe: false,
      cors: false,
      attribution: 'Imagery © Google (Preview)'
    },
    googleHybrid: {
      name: 'Google Hybrid (Preview)',
      url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
      bg: '#070c14',
      isLight: false,
      isSatellite: true,
      exportSafe: false,
      cors: false,
      attribution: 'Imagery © Google (Preview)'
    }
  };

  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  const KNOWN_CITIES = [
    // India
    { name: 'New Delhi', lat: 28.6139, lng: 77.2090 },
    { name: 'Mumbai', lat: 19.0760, lng: 72.8777 },
    { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
    { name: 'Chennai', lat: 13.0200, lng: 80.2200 },
    { name: 'Hyderabad', lat: 17.3850, lng: 78.4867 },
    { name: 'Kolkata', lat: 22.5726, lng: 88.3639 },
    { name: 'Pune', lat: 18.5204, lng: 73.8567 },
    { name: 'Jaipur', lat: 26.9124, lng: 75.7873 },
    { name: 'Ahmedabad', lat: 23.0225, lng: 72.5714 },
    { name: 'Goa', lat: 15.2993, lng: 74.1240 },
    { name: 'Kanpur', lat: 26.4499, lng: 80.3319 },
    { name: 'Lucknow', lat: 26.8467, lng: 80.9462 },
    { name: 'Agra', lat: 27.1767, lng: 78.0081 },
    { name: 'Varanasi', lat: 25.3176, lng: 82.9739 },
    { name: 'Prayagraj', lat: 25.4358, lng: 81.8463 },
    { name: 'Ayodhya', lat: 26.7922, lng: 82.1998 },
    { name: 'Jhansi', lat: 25.4484, lng: 78.5685 },
    { name: 'Orai', lat: 25.9871, lng: 79.4483 },
    { name: 'Nagpur', lat: 21.1458, lng: 79.0882 },
    { name: 'Bhopal', lat: 23.2599, lng: 77.4126 },
    { name: 'Indore', lat: 22.7196, lng: 75.8577 },
    { name: 'Vijayawada', lat: 16.5187, lng: 80.6200 },
    { name: 'Warangal', lat: 17.9730, lng: 79.6030 },
    { name: 'Balharshah', lat: 19.8499, lng: 79.3478 },
    { name: 'Yelagiri Hills', lat: 12.5850, lng: 78.6350 },
    { name: 'Itarsi', lat: 22.6079, lng: 77.7666 },
    { name: 'Bina', lat: 24.1718, lng: 78.1846 },
    { name: 'Gwalior', lat: 26.2183, lng: 78.1828 },
    { name: 'Etawah', lat: 26.7856, lng: 79.0215 },
    { name: 'Aligarh', lat: 27.8974, lng: 78.0880 },
    { name: 'Khammam', lat: 17.2486, lng: 80.1392 },
    { name: 'Ongole', lat: 15.5057, lng: 80.0499 },
    { name: 'Nellore', lat: 14.4426, lng: 79.9865 },
    { name: 'Ranchi', lat: 23.3441, lng: 85.3096 },
    { name: 'Patna', lat: 25.5941, lng: 85.1376 },
    { name: 'Udaipur', lat: 24.5854, lng: 73.7125 },
    { name: 'Kochi', lat: 9.9312, lng: 76.2673 },
    { name: 'Mysuru', lat: 12.2958, lng: 76.6394 },
    { name: 'Coimbatore', lat: 11.0168, lng: 76.9558 },
    { name: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
    { name: 'Amritsar', lat: 31.6340, lng: 74.8723 },
    { name: 'Shimla', lat: 31.1048, lng: 77.1734 },
    { name: 'Manali', lat: 32.2432, lng: 77.1892 },
    { name: 'Leh', lat: 34.1526, lng: 77.5771 },
    { name: 'Srinagar', lat: 34.0837, lng: 74.7973 },
    { name: 'Nainital', lat: 29.3919, lng: 79.4542 },
    { name: 'Rishikesh', lat: 30.0869, lng: 78.2676 },
    { name: 'Dehradun', lat: 30.3165, lng: 78.0322 },
    { name: 'Darjeeling', lat: 27.0410, lng: 88.2663 },
    { name: 'Guwahati', lat: 26.1445, lng: 91.7362 },
    { name: 'Bhubaneswar', lat: 20.2961, lng: 85.8245 },
    { name: 'Visakhapatnam', lat: 17.6868, lng: 83.2185 },
    { name: 'Surat', lat: 21.1702, lng: 72.8311 },
    { name: 'Vadodara', lat: 22.3072, lng: 73.1812 },
    // Global
    { name: 'Dubai', lat: 25.2048, lng: 55.2708 },
    { name: 'Abu Dhabi', lat: 24.4539, lng: 54.3773 },
    { name: 'Doha', lat: 25.2854, lng: 51.5310 },
    { name: 'Singapore', lat: 1.3521, lng: 103.8198 },
    { name: 'Bangkok', lat: 13.7563, lng: 100.5018 },
    { name: 'Kuala Lumpur', lat: 3.1390, lng: 101.6869 },
    { name: 'Bali', lat: -8.4095, lng: 115.1889 },
    { name: 'Tokyo', lat: 35.6762, lng: 139.6503 },
    { name: 'Kyoto', lat: 35.0116, lng: 135.7681 },
    { name: 'Seoul', lat: 37.5665, lng: 126.9780 },
    { name: 'Hong Kong', lat: 22.3193, lng: 114.1694 },
    { name: 'Sydney', lat: -33.8688, lng: 151.2093 },
    { name: 'Melbourne', lat: -37.8136, lng: 144.9631 },
    { name: 'London', lat: 51.5072, lng: -0.1276 },
    { name: 'Paris', lat: 48.8566, lng: 2.3522 },
    { name: 'Amsterdam', lat: 52.3676, lng: 4.9041 },
    { name: 'Rome', lat: 41.9028, lng: 12.4964 },
    { name: 'Zurich', lat: 47.3769, lng: 8.5417 },
    { name: 'Barcelona', lat: 41.3874, lng: 2.1686 },
    { name: 'Berlin', lat: 52.5200, lng: 13.4050 },
    { name: 'Istanbul', lat: 41.0082, lng: 28.9784 },
    { name: 'Cairo', lat: 30.0444, lng: 31.2357 },
    { name: 'Cape Town', lat: -33.9249, lng: 18.4241 },
    { name: 'New York', lat: 40.7128, lng: -74.0060 },
    { name: 'San Francisco', lat: 37.7749, lng: -122.4194 },
    { name: 'Los Angeles', lat: 34.0522, lng: -118.2437 },
    { name: 'Chicago', lat: 41.8781, lng: -87.6298 },
    { name: 'Toronto', lat: 43.6532, lng: -79.3832 },
    { name: 'Vancouver', lat: 49.2827, lng: -123.1207 },
    { name: 'Rio de Janeiro', lat: -22.9068, lng: -43.1729 },
    { name: 'Kathmandu', lat: 27.7172, lng: 85.3240 }
  ];

  function buildDemoSegments(tripDefs) {
    const segments = [];
    const fmt = (p) => `${p[0].toFixed(6)}°, ${p[1].toFixed(6)}°`;
    for (const def of tripDefs) {
      const t0 = new Date(def.start).getTime();
      const t1 = new Date(def.end).getTime();
      const pts = def.pts;
      segments.push({
        startTime: def.start,
        endTime: def.end,
        activity: {
          start: { latLng: fmt(pts[0]) },
          end: { latLng: fmt(pts[pts.length - 1]) },
          topCandidate: { type: def.type }
        }
      });
      segments.push({
        startTime: def.start,
        endTime: def.end,
        timelinePath: pts.map((p, i) => ({
          point: fmt(p),
          time: new Date(t0 + ((t1 - t0) * i) / Math.max(1, pts.length - 1)).toISOString()
        }))
      });
    }
    return { semanticSegments: segments };
  }

  function buildIndiaDemoTimeline() {
    return buildDemoSegments([
      {
        start: '2026-02-10T07:30:00+05:30', end: '2026-02-10T12:15:00+05:30',
        type: 'IN_PASSENGER_VEHICLE',
        pts: [[28.6139, 77.2090], [28.20, 76.82], [27.72, 76.22], [27.32, 75.95], [26.9124, 75.7873]]
      },
      {
        start: '2026-04-18T09:00:00+05:30', end: '2026-04-18T11:10:00+05:30',
        type: 'FLYING',
        pts: [[26.9124, 75.7873], [19.0760, 72.8777]]
      },
      {
        start: '2026-07-04T06:30:00+05:30', end: '2026-07-04T16:30:00+05:30',
        type: 'IN_TRAIN',
        pts: [[19.0760, 72.8777], [18.5204, 73.8567], [17.68, 74.00], [16.70, 74.24], [15.85, 74.18], [15.2993, 74.1240]]
      },
      {
        start: '2026-09-22T07:00:00+05:30', end: '2026-09-22T17:00:00+05:30',
        type: 'IN_PASSENGER_VEHICLE',
        pts: [[15.2993, 74.1240], [15.36, 75.12], [14.46, 75.92], [13.34, 77.10], [12.9716, 77.5946]]
      },
      {
        start: '2026-11-15T14:30:00+05:30', end: '2026-11-15T17:20:00+05:30',
        type: 'FLYING',
        pts: [[12.9716, 77.5946], [28.6139, 77.2090]]
      }
    ]);
  }

  function buildWorldDemoTimeline() {
    return buildDemoSegments([
      {
        start: '2026-01-22T09:00:00Z', end: '2026-01-22T12:30:00Z',
        type: 'FLYING',
        pts: [[28.6139, 77.2090], [25.2048, 55.2708]]
      },
      {
        start: '2026-03-14T10:00:00Z', end: '2026-03-14T17:15:00Z',
        type: 'FLYING',
        pts: [[25.2048, 55.2708], [51.5072, -0.1276]]
      },
      {
        start: '2026-05-09T08:30:00Z', end: '2026-05-09T11:00:00Z',
        type: 'IN_TRAIN',
        pts: [[51.5072, -0.1276], [51.12, 1.31], [50.1, 1.85], [48.8566, 2.3522]]
      },
      {
        start: '2026-07-18T11:00:00Z', end: '2026-07-18T19:00:00Z',
        type: 'FLYING',
        pts: [[48.8566, 2.3522], [40.7128, -74.0060]]
      },
      {
        start: '2026-09-25T13:00:00Z', end: '2026-09-26T03:00:00Z',
        type: 'FLYING',
        pts: [[40.7128, -74.0060], [35.6762, 139.6503]]
      },
      {
        start: '2026-11-11T09:00:00Z', end: '2026-11-11T16:00:00Z',
        type: 'FLYING',
        pts: [[35.6762, 139.6503], [1.3521, 103.8198]]
      },
      {
        start: '2026-12-20T08:00:00Z', end: '2026-12-20T12:45:00Z',
        type: 'FLYING',
        pts: [[1.3521, 103.8198], [12.9716, 77.5946]]
      }
    ]);
  }

  TMS.config = {
    CREATOR,
    REVEAL_START,
    PALETTES,
    MODE_COLORS,
    MODE_META,
    MAP_STYLES,
    MONTHS,
    KNOWN_CITIES,
    buildIndiaDemoTimeline,
    buildWorldDemoTimeline
  };
})();
