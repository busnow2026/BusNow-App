import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '../lib/supabase';
import { requestTransitLocations, resumeTransitConnection, ShiftRow, subscribeTransitEvents, TransitConnection } from '../services/transitRealtime';
import { createTransitState, LOCATION_DELAY_MS, reduceTransitState, TransitAction } from '../services/transitState';

export function useLiveTransit() {
  const [state, setState] = useState(createTransitState);
  const stateRef = useRef(state);
  const [now, setNow] = useState(Date.now());
  const [connection, setConnection] = useState<TransitConnection>('connecting');
  const [loading, setLoading] = useState(true);
  const [snapshotError, setSnapshotError] = useState(false);

  useEffect(() => {
    let mounted = true;
    let foreground = AppState.currentState !== 'background';
    let inFlight = false;
    let refreshAgain = false;
    let controller: AbortController | null = null;
    const apply = (action: TransitAction) => {
      if (!mounted) return;
      stateRef.current = reduceTransitState(stateRef.current, action);
      setState(stateRef.current);
      setNow(Date.now());
    };
    const requestPositions = () => { void requestTransitLocations().catch(() => {}); };
    const synchronize = async () => {
      if (!mounted || !foreground) return;
      if (inFlight) { refreshAgain = true; return; }
      inFlight = true;
      const requestedAtRevision = stateRef.current.revision;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 5000);
      try {
        const { data, error } = await supabase.from('active_shifts').select('id, bus_number, route_id, is_active').eq('is_active', true).abortSignal(controller.signal);
        if (!mounted) return;
        if (error) throw error;
        apply({ type: 'snapshot', rows: (data || []) as ShiftRow[], requestedAtRevision });
        setSnapshotError(false);
        const needsPosition = Object.values(stateRef.current.shifts).some((shift) => {
          const position = stateRef.current.positions[shift.id];
          return !position || Date.now() - (position.lastUpdated || 0) > LOCATION_DELAY_MS;
        });
        if (needsPosition) requestPositions();
      } catch {
        if (mounted) setSnapshotError(true);
      } finally {
        clearTimeout(timeout);
        inFlight = false;
        if (mounted) setLoading(false);
        if (mounted && refreshAgain) { refreshAgain = false; void synchronize(); }
      }
    };
    const unsubscribe = subscribeTransitEvents((event) => {
      apply({ type: 'event', event, receivedAt: Date.now() });
    }, (status) => {
      if (!mounted) return;
      setConnection(status);
      if (status === 'connected') { void synchronize(); requestPositions(); }
    });
    void synchronize();
    const clock = setInterval(() => { if (foreground) setNow(Date.now()); }, 5000);
    // A missed broadcast or DB event must not leave a completed shift on the map.
    const reconciliation = setInterval(() => { if (foreground) void synchronize(); }, 15000);
    const appState = AppState.addEventListener('change', (status) => {
      foreground = status === 'active';
      if (foreground) {
        setNow(Date.now());
        resumeTransitConnection();
        void synchronize();
        requestPositions();
      }
    });
    return () => {
      mounted = false;
      controller?.abort();
      clearInterval(clock);
      clearInterval(reconciliation);
      appState.remove();
      unsubscribe();
    };
  }, []);
  return { state, now, connection, loading, snapshotError };
}
