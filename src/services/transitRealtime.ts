import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

export interface ShiftRow {
  id: string;
  bus_number: string;
  route_id: string;
  is_active?: boolean;
}

export type TransitEvent =
  | { type: 'shift-started'; payload: Record<string, unknown> }
  | { type: 'shift-ended'; payload: Record<string, unknown> }
  | { type: 'location'; payload: Record<string, unknown> }
  | { type: 'request-locations' }
  | { type: 'shift-change'; eventType: string; row: Partial<ShiftRow> };
export type TransitConnection = 'connecting' | 'connected' | 'error';

let channel: RealtimeChannel | null = null;
let connection: TransitConnection = 'connecting';
const listeners = new Set<(event: TransitEvent) => void>();
const statusListeners = new Set<(status: TransitConnection) => void>();
const objectPayload = (payload: unknown): Record<string, unknown> => payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
const emit = (event: TransitEvent) => listeners.forEach((listener) => listener(event));

// Supabase reuses channels by topic. This module owns the subscription for both
// roles; leaving a screen removes its listeners, never the driver's transport.
export function getTransitChannel(): RealtimeChannel {
  if (!channel) {
    channel = supabase.channel('global_bus_tracking', { config: { broadcast: { ack: false, self: true } } })
      .on('broadcast', { event: 'SHIFT_STARTED' }, ({ payload }) => emit({ type: 'shift-started', payload: objectPayload(payload) }))
      .on('broadcast', { event: 'SHIFT_ENDED' }, ({ payload }) => emit({ type: 'shift-ended', payload: objectPayload(payload) }))
      .on('broadcast', { event: 'LOCATION_UPDATE' }, ({ payload }) => emit({ type: 'location', payload: objectPayload(payload) }))
      .on('broadcast', { event: 'REQUEST_LOCATIONS' }, () => emit({ type: 'request-locations' }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'active_shifts' }, (change) => {
        emit({ type: 'shift-change', eventType: change.eventType, row: change.eventType === 'DELETE' ? change.old : change.new });
      });
    channel.subscribe((status) => {
      connection = status === 'SUBSCRIBED' ? 'connected' : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED' ? 'error' : 'connecting';
      statusListeners.forEach((listener) => listener(connection));
    });
  }
  return channel;
}

export function subscribeTransitEvents(onEvent: (event: TransitEvent) => void, onStatus?: (status: TransitConnection) => void) {
  listeners.add(onEvent);
  if (onStatus) statusListeners.add(onStatus);
  getTransitChannel();
  onStatus?.(connection);
  return () => { listeners.delete(onEvent); if (onStatus) statusListeners.delete(onStatus); };
}

export function resumeTransitConnection() {
  getTransitChannel();
  if (!supabase.realtime.isConnected()) supabase.realtime.connect();
}

// Choose the transport explicitly while joining or reconnecting; send() otherwise
// invokes Supabase's deprecated implicit HTTP fallback.
export async function sendTransitBroadcast(event: string, payload: Record<string, unknown>) {
  const channel = getTransitChannel();
  if (channel.state === 'joined' && supabase.realtime.isConnected()) {
    const result = await channel.send({ type: 'broadcast', event, payload });
    if (result !== 'ok') throw new Error(`Broadcast ${event} failed: ${result}`);
  } else {
    const result = await channel.httpSend(event, payload);
    if (!result.success) throw new Error(`Broadcast ${event} failed: ${result.error}`);
  }
}

export async function requestTransitLocations() {
  await sendTransitBroadcast('REQUEST_LOCATIONS', {});
}
