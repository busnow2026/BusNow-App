export interface LatLng {
  latitude: number;
  longitude: number;
}

/**
 * Trajectory polylines registry.
 * Kept ready for future route trajectory features (e.g. from Supabase or GeoJSON).
 * Currently disabled to keep the map clean and focused on stops and live shuttles.
 */
export const ROUTE_TRAJECTORIES: Record<string, LatLng[]> = {};

export const parseGeoJSONLineString = (coords: [number, number][]): LatLng[] => {
  return coords.map(([lon, lat]) => ({
    latitude: lat,
    longitude: lon,
  }));
};
