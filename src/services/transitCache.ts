import { RouteItem } from '../components/RouteTabSelector';
import { CampusStop } from '../components/StopTimelineList';
import { supabase } from '../lib/supabase';

// In-memory static transit cache to completely eliminate redundant DB queries
let cachedRoutes: RouteItem[] | null = null;
const cachedStopsByRoute: Record<string, CampusStop[]> = {};

// Official fallback data if offline or network timeout occurs
export const REAL_BILKENT_ROUTES: RouteItem[] = [
  {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Main Campus Ring',
    code: 'MAIN_RING',
    color: '#1E40AF',
  },
  {
    id: '22222222-2222-2222-2222-222222222222',
    name: 'East Campus Ring',
    code: 'EAST_RING',
    color: '#15803D',
  },
  {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Tunus Express',
    code: 'TUNUS_EXPRESS',
    color: '#DC2626',
  },
];

export const REAL_BILKENT_FALLBACK_STOPS: Record<string, CampusStop[]> = {
  // Main Campus Ring Stops
  '11111111-1111-1111-1111-111111111111': [
    { id: 'mb-stop-1', name: 'Merkez Kampüs (Rektörlük)', timeEta: 'Next', status: 'Next Stop', latitude: 39.865234, longitude: 32.748407 },
    { id: 'mb-stop-2', name: 'Bilkent Kütüphane', timeEta: '3 min', status: 'Scheduled', latitude: 39.867910, longitude: 32.749820 },
    { id: 'mb-stop-3', name: 'Mühendislik Fakültesi (EE / EA)', timeEta: '6 min', status: 'Scheduled', latitude: 39.870240, longitude: 32.750510 },
    { id: 'mb-stop-4', name: 'Merkez Yurtlar (76-78)', timeEta: '9 min', status: 'Scheduled', latitude: 39.873210, longitude: 32.752150 },
    { id: 'mb-stop-5', name: 'Merkez Spor Salonu', timeEta: '12 min', status: 'Scheduled', latitude: 39.871520, longitude: 32.747040 },
    { id: 'mb-stop-6', name: 'İktisadi ve İdari Bilimler (FEASS)', timeEta: '15 min', status: 'Scheduled', latitude: 39.866530, longitude: 32.746210 },
    { id: 'mb-stop-7', name: 'Merkez Nizamiye', timeEta: '18 min', status: 'Scheduled', latitude: 39.864100, longitude: 32.749500 },
  ],
  // East Campus Ring Stops
  '22222222-2222-2222-2222-222222222222': [
    { id: 'eb-stop-1', name: 'Doğu Kampüs Giriş', timeEta: 'Next', status: 'Next Stop', latitude: 39.872170, longitude: 32.764528 },
    { id: 'eb-stop-2', name: 'Hazırlık Okulu (N Binası)', timeEta: '3 min', status: 'Scheduled', latitude: 39.873520, longitude: 32.766120 },
    { id: 'eb-stop-3', name: 'Doğu Yurtlar Bölgesi (90-93)', timeEta: '6 min', status: 'Scheduled', latitude: 39.871050, longitude: 32.767540 },
    { id: 'eb-stop-4', name: 'Doğu Spor Salonu', timeEta: '9 min', status: 'Scheduled', latitude: 39.869820, longitude: 32.765510 },
    { id: 'eb-stop-5', name: 'Doğu Kampüs Çıkış', timeEta: '12 min', status: 'Scheduled', latitude: 39.870792, longitude: 32.763601 },
  ],
  // Tunus Express (D-M-T Route) Stops
  '33333333-3333-3333-3333-333333333333': [
    { id: 'tb-stop-1', name: '1st Stop (Doğu Kampüs)', timeEta: 'Next', status: 'Next Stop', latitude: 39.872170, longitude: 32.764528 },
    { id: 'tb-stop-2', name: '2nd Stop (Doğu Çıkış)', timeEta: '3 min', status: 'Scheduled', latitude: 39.870792, longitude: 32.763601 },
    { id: 'tb-stop-3', name: '3rd Stop (Merkez Kampüs)', timeEta: '10 min', status: 'Scheduled', latitude: 39.865234, longitude: 32.748407 },
    { id: 'tb-stop-4', name: '4th Stop (ODTÜ / D200)', timeEta: '18 min', status: 'Scheduled', latitude: 39.908414, longitude: 32.782387 },
    { id: 'tb-stop-5', name: '5th Stop (Söğütözü / Armada)', timeEta: '24 min', status: 'Scheduled', latitude: 39.911591, longitude: 32.810110 },
    { id: 'tb-stop-6', name: '6th Stop (AŞTİ / Bahçelievler)', timeEta: '29 min', status: 'Scheduled', latitude: 39.916296, longitude: 32.815139 },
    { id: 'tb-stop-7', name: '7th Stop (Tunus Caddesi)', timeEta: '38 min', status: 'Scheduled', latitude: 39.909915, longitude: 32.857616 },
  ],
};

const parseLocation = (stop: any): { latitude: number; longitude: number } | null => {
  if (typeof stop.latitude === 'number' && typeof stop.longitude === 'number') {
    return { latitude: stop.latitude, longitude: stop.longitude };
  }
  const loc = stop.location;
  if (!loc) return null;
  if (typeof loc === 'string') {
    const match = loc.match(/POINT\(([^ ]+) ([^ ]+)\)/i);
    if (match) {
      return { longitude: parseFloat(match[1]), latitude: parseFloat(match[2]) };
    }
  }
  if (typeof loc === 'object' && Array.isArray(loc.coordinates) && loc.coordinates.length >= 2) {
    return { longitude: parseFloat(loc.coordinates[0]), latitude: parseFloat(loc.coordinates[1]) };
  }
  return null;
};

/**
 * Loads all routes once and caches them in memory.
 * Subsequent calls return the cached routes immediately with 0 DB requests.
 */
export const getOrFetchRoutes = async (forceRefresh = false): Promise<RouteItem[]> => {
  if (cachedRoutes && cachedRoutes.length > 0 && !forceRefresh) {
    return cachedRoutes;
  }

  try {
    const { data, error } = await supabase
      .from('routes')
      .select('id, name, code, color')
      .order('name');

    if (!error && data && data.length > 0) {
      cachedRoutes = data;
      return cachedRoutes;
    }
  } catch (e) {
    // offline or fetch failure
  }

  // Fallback to real Bilkent routes if database is empty or network fails
  if (!cachedRoutes || cachedRoutes.length === 0) {
    cachedRoutes = REAL_BILKENT_ROUTES;
  }
  return cachedRoutes;
};

/**
 * Loads stops for a specific route once and caches them in memory.
 * Switching routes repeatedly makes 0 DB requests once loaded.
 */
export const getOrFetchStopsForRoute = async (routeId: string, routeCode?: string, forceRefresh = false): Promise<CampusStop[]> => {
  if (cachedStopsByRoute[routeId] && !forceRefresh) {
    return cachedStopsByRoute[routeId];
  }

  try {
    const { data, error } = await supabase
      .from('route_stops')
      .select(`
        stop_sequence,
        stops (
          id,
          name,
          latitude,
          longitude,
          location
        )
      `)
      .eq('route_id', routeId)
      .order('stop_sequence', { ascending: true });

    if (!error && data && data.length > 0) {
      const parsed: CampusStop[] = data
        .filter((item: any) => item.stops)
        .map((item: any, idx: number) => {
          const s = item.stops;
          const coords = parseLocation(s);
          return {
            id: s.id || `stop-${idx}`,
            name: s.name || `Stop ${idx + 1}`,
            timeEta: idx === 0 ? 'Next' : `${(idx + 1) * 3} min`,
            status: idx === 0 ? 'Next Stop' : 'Scheduled',
            latitude: coords?.latitude,
            longitude: coords?.longitude,
          };
        });

      if (parsed.length > 0) {
        cachedStopsByRoute[routeId] = parsed;
        return parsed;
      }
    }
  } catch (e) {
    // fallback
  }

  // Check fallback stops by route ID or route Code
  if (REAL_BILKENT_FALLBACK_STOPS[routeId]) {
    cachedStopsByRoute[routeId] = REAL_BILKENT_FALLBACK_STOPS[routeId];
    return cachedStopsByRoute[routeId];
  }

  if (routeCode) {
    if (routeCode.includes('TUNUS')) {
      return REAL_BILKENT_FALLBACK_STOPS['33333333-3333-3333-3333-333333333333'];
    }
    if (routeCode.includes('EAST')) {
      return REAL_BILKENT_FALLBACK_STOPS['22222222-2222-2222-2222-222222222222'];
    }
    if (routeCode.includes('MAIN')) {
      return REAL_BILKENT_FALLBACK_STOPS['11111111-1111-1111-1111-111111111111'];
    }
  }

  return [];
};

export const clearTransitCache = () => {
  cachedRoutes = null;
  Object.keys(cachedStopsByRoute).forEach((k) => delete cachedStopsByRoute[k]);
};
export const getCachedStopsForRouteSync = (routeId: string, routeCode?: string): CampusStop[] | null => {
  if (cachedStopsByRoute[routeId]) {
    return cachedStopsByRoute[routeId];
  }
  if (REAL_BILKENT_FALLBACK_STOPS[routeId]) {
    return REAL_BILKENT_FALLBACK_STOPS[routeId];
  }
  if (routeCode) {
    if (routeCode.includes('TUNUS')) {
      return REAL_BILKENT_FALLBACK_STOPS['33333333-3333-3333-3333-333333333333'];
    }
    if (routeCode.includes('EAST')) {
      return REAL_BILKENT_FALLBACK_STOPS['22222222-2222-2222-2222-222222222222'];
    }
    if (routeCode.includes('MAIN')) {
      return REAL_BILKENT_FALLBACK_STOPS['11111111-1111-1111-1111-111111111111'];
    }
  }
  return null;
};
