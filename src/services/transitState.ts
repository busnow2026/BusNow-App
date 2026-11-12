import type { LiveShuttleLocation } from '../components/CampusMapView';
import type { ShiftRow, TransitEvent } from './transitRealtime';

export const LOCATION_DELAY_MS = 30000;
export const LOCATION_EXPIRY_MS = 60000;
export interface ActiveShiftInfo { id: string; busNumber: string; routeId: string }
interface ShuttlePosition extends LiveShuttleLocation { observedAt: number }
export interface TransitState {
  shifts: Record<string, ActiveShiftInfo>;
  positions: Record<string, ShuttlePosition>;
  ended: Record<string, true>;
  revision: number;
  shiftRevisions: Record<string, number>;
}
export type TransitAction =
  | { type: 'event'; event: TransitEvent; receivedAt: number }
  | { type: 'snapshot'; rows: ShiftRow[]; requestedAtRevision: number };

export const createTransitState = (): TransitState => ({ shifts: {}, positions: {}, ended: {}, revision: 0, shiftRevisions: {} });
const stringValue = (value: unknown) => typeof value === 'string' ? value : '';
const validCoordinate = (value: unknown, bound: number): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= bound;

export function reduceTransitState(state: TransitState, action: TransitAction): TransitState {
  const next: TransitState = { shifts: { ...state.shifts }, positions: { ...state.positions }, ended: { ...state.ended }, revision: state.revision + 1, shiftRevisions: { ...state.shiftRevisions } };
  const end = (id: string) => { delete next.shifts[id]; delete next.positions[id]; next.ended[id] = true; next.shiftRevisions[id] = next.revision; };
  const start = (shift: ActiveShiftInfo) => {
    if (!shift.id || !shift.routeId || next.ended[shift.id]) return;
    if (next.positions[shift.id] && next.positions[shift.id].routeId !== shift.routeId) delete next.positions[shift.id];
    next.shifts[shift.id] = shift;
    next.shiftRevisions[shift.id] = next.revision;
  };

  if (action.type === 'snapshot') {
    const activeIds = new Set(action.rows.filter((row) => row.is_active !== false).map((row) => row.id));
    for (const id of Object.keys(next.shifts)) {
      if (!activeIds.has(id) && (state.shiftRevisions[id] || 0) <= action.requestedAtRevision) end(id);
    }
    for (const row of action.rows) {
      if ((state.shiftRevisions[row.id] || 0) > action.requestedAtRevision) continue;
      if (row.is_active === false) end(row.id);
      else start({ id: row.id, busNumber: row.bus_number, routeId: row.route_id });
    }
    return next;
  }

  const event = action.event;
  if (event.type === 'shift-change') {
    const row = event.row;
    if (!row.id) return state;
    if (event.eventType === 'DELETE' || row.is_active === false) end(row.id);
    else if (row.route_id && row.bus_number) start({ id: row.id, routeId: row.route_id, busNumber: row.bus_number });
  } else if (event.type === 'shift-started') {
    start({ id: stringValue(event.payload.shiftId), routeId: stringValue(event.payload.routeId), busNumber: stringValue(event.payload.busNumber) || 'Bus' });
  } else if (event.type === 'shift-ended') {
    const id = stringValue(event.payload.shiftId);
    if (id) end(id);
    else {
      const bus = stringValue(event.payload.busNumber);
      for (const shift of Object.values(next.shifts)) if (bus && shift.busNumber === bus) end(shift.id);
    }
  } else if (event.type === 'location') {
    const data = event.payload;
    if (!validCoordinate(data.latitude, 90) || !validCoordinate(data.longitude, 180)) return state;
    const id = stringValue(data.shiftId) || Object.values(next.shifts).find((shift) => shift.busNumber === data.busNumber && (!data.routeId || shift.routeId === data.routeId))?.id;
    if (!id || next.ended[id]) return state;
    const observedAt = typeof data.timestamp === 'number' && Number.isFinite(data.timestamp) && data.timestamp > 0 ? data.timestamp : action.receivedAt;
    if (next.positions[id] && observedAt < next.positions[id].observedAt) return state;
    if (!next.shifts[id]) start({ id, routeId: stringValue(data.routeId), busNumber: stringValue(data.busNumber) || 'Bus' });
    const shift = next.shifts[id];
    if (!shift || (data.routeId && data.routeId !== shift.routeId)) return state;
    next.positions[id] = {
      id, routeId: shift.routeId, busNumber: shift.busNumber,
      latitude: data.latitude, longitude: data.longitude,
      speed: typeof data.speed === 'number' && Number.isFinite(data.speed) && data.speed >= 0 ? data.speed : undefined,
      heading: typeof data.heading === 'number' && Number.isFinite(data.heading) ? data.heading : 0,
      observedAt, lastUpdated: Math.min(observedAt, action.receivedAt),
    };
  } else return state;
  return next;
}

export function selectRouteShuttles(state: TransitState, routeId: string | undefined, now: number): LiveShuttleLocation[] {
  if (!routeId) return [];
  return Object.values(state.positions).filter((position) => position.routeId === routeId && !!position.id && !!state.shifts[position.id] && now - (position.lastUpdated || 0) <= LOCATION_EXPIRY_MS);
}
