import React, { useEffect, useState, useRef, useMemo } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, ActivityIndicator, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RouteTabSelector, RouteItem } from '../../components/RouteTabSelector';
import { CampusStop } from '../../components/StopTimelineList';
import { CampusMapView, MapStop } from '../../components/CampusMapView';
import { TransitBottomSheet } from '../../components/TransitBottomSheet';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { useLiveTransit } from '../../hooks/useLiveTransit';
import { LOCATION_DELAY_MS, selectRouteShuttles } from '../../services/transitState';
import { getOrFetchRoutes, getOrFetchStopsForRoute, getCachedStopsForRouteSync } from '../../services/transitCache';

export default function PassengerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<RouteItem | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [stops, setStops] = useState<CampusStop[]>([]);
  const [stopsLoading, setStopsLoading] = useState<boolean>(false);

  const { state: transit, now, connection: connectionState, loading: busesLoading, snapshotError: initializationError } = useLiveTransit();
  const [selectedBusId, setSelectedBusId] = useState<string | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [sheetHeight, setSheetHeight] = useState(56 + Math.max(insets.bottom, 16));
  const stopsRequestId = useRef(0);

  useEffect(() => {
    if (selectedRoute) {
      setSelectedBusId(null);
      setSelectedStopId(null);
      // Immediately populate synchronous cached/fallback stops to eliminate stale stops flicker
      const immediate = getCachedStopsForRouteSync(selectedRoute.id, selectedRoute.code);
      setStops(immediate || []);
      fetchStops(selectedRoute.id, selectedRoute.code);
    } else {
      setStops([]);
    }
  }, [selectedRoute?.id]);

  const fetchStops = async (routeId: string, routeCode?: string) => {
    const requestId = ++stopsRequestId.current;
    setStopsLoading(true);
    try {
      const data = await getOrFetchStopsForRoute(routeId, routeCode);
      if (requestId === stopsRequestId.current) setStops(data);
    } catch (e) {
      console.log('Error loading stops for route:', e);
      if (requestId === stopsRequestId.current) setStops([]);
    } finally {
      if (requestId === stopsRequestId.current) setStopsLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    getOrFetchRoutes().then((data) => {
      if (!mounted || !data.length) return;
      setRoutes(data);
      setSelectedRoute((current) => current || data[0]);
    }).catch((error) => console.warn('Could not load routes:', error)).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  const currentRouteBuses = selectRouteShuttles(transit, selectedRoute?.id, now);

  // Pick focused / active bus
  const activeBus = currentRouteBuses.find((b) => b.id === selectedBusId)
    || (selectedBusId ? currentRouteBuses.find((b) => b.busNumber === selectedBusId) : null)
    || currentRouteBuses[0]
    || null;

  useEffect(() => {
    if (selectedBusId && !currentRouteBuses.some((bus) => bus.id === selectedBusId || bus.busNumber === selectedBusId)) setSelectedBusId(null);
  }, [selectedBusId, currentRouteBuses.map((bus) => bus.id).join('|')]);

  const activeBusName = activeBus
    ? (activeBus.busNumber || 'Bus #101')
    : (currentRouteBuses.length > 0 ? (currentRouteBuses[0].busNumber || 'Bus #101') : 'No Active Bus');

  const currentStops = stops;
  const mapStops: MapStop[] = useMemo(() => {
    return (currentStops || [])
      .filter((s) => s.latitude !== undefined && s.longitude !== undefined)
      .map((s) => ({
        id: s.id,
        name: s.name,
        latitude: s.latitude!,
        longitude: s.longitude!,
      }));
  }, [currentStops]);

  const hasActiveShift = Object.values(transit.shifts).some((shift) => shift.routeId === selectedRoute?.id);
  const locationDelayed = !!activeBus?.lastUpdated && now - activeBus.lastUpdated > LOCATION_DELAY_MS;
  const statusText = connectionState === 'error'
    ? 'Unable to update location'
    : activeBus
      ? locationDelayed ? 'Location delayed' : 'Live location'
      : loading || busesLoading || connectionState === 'connecting'
        ? 'Connecting…'
        : initializationError ? 'Unable to load buses'
          : hasActiveShift ? 'Waiting for bus location' : 'No buses on route';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Route selection and settings */}
      <View style={[styles.floatingTopBar, { top: insets.top + 8, backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={{ flex: 1 }}>
          <RouteTabSelector
            routes={routes}
            selectedRouteId={selectedRoute?.id || null}
            onSelectRoute={(route) => setSelectedRoute(route)}
          />
        </View>
        <TouchableOpacity
          style={[styles.settingsBtn, { borderLeftColor: colors.divider }]}
          onPress={() => router.push({ pathname: '/settings', params: { role: 'Passenger' } })}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <Ionicons name="settings-outline" size={21} color={colors.subtext} />
        </TouchableOpacity>
      </View>

      {/* Full-Screen Campus Live Map (Persistent background layer) */}
      <View style={styles.mapContainer}>
        <CampusMapView
          stops={mapStops}
          routeColor={selectedRoute?.color}
          liveShuttle={activeBus}
          liveShuttles={currentRouteBuses}
          selectedBusId={activeBus?.id}
          onSelectBus={(busId) => setSelectedBusId(busId)}
          selectedStopId={selectedStopId}
          onSelectStop={setSelectedStopId}
          controlsBottomOffset={sheetHeight + 16}
          controlsVisible={sheetHeight < windowHeight * 0.6}
          selectedRouteName={selectedRoute?.name}
          selectedRouteId={selectedRoute?.id}
          fullScreen={true}
        />
      </View>

      {/* Stop selection and vehicle information */}
      {selectedRoute && (
        <TransitBottomSheet
          routeName={selectedRoute.name}
          busNumber={activeBus ? activeBusName : 'No Shuttle'}
          activeBuses={currentRouteBuses}
          selectedBusId={activeBus?.id}
          onSelectBus={(busId) => setSelectedBusId(busId)}
          selectedStopId={selectedStopId}
          onSelectStop={setSelectedStopId}
          statusText={statusText}
          isLive={!!activeBus && !locationDelayed && connectionState === 'connected'}
          eta={activeBus && !locationDelayed && connectionState === 'connected' ? '3–5 min' : undefined}
          speedKmh={activeBus && !locationDelayed && connectionState === 'connected' && activeBus.speed != null ? activeBus.speed * 3.6 : undefined}
          stopsLoading={stopsLoading}
          onHeightChange={setSheetHeight}
          stops={currentStops}
          bottomInset={insets.bottom}
        />
      )}
      {!selectedRoute && (
        <View style={[styles.loadingPanel, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.subtext }]}>Loading routes…</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  mapContainer: { flex: 1, position: 'relative' },
  floatingTopBar: { position: 'absolute', left: 16, right: 16, zIndex: 10, flexDirection: 'row', alignItems: 'center', borderRadius: 30, paddingRight: 4, borderWidth: StyleSheet.hairlineWidth, shadowColor: '#101820', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.06, shadowRadius: 12, elevation: 3 },
  settingsBtn: { width: 48, height: 44, alignItems: 'center', justifyContent: 'center', borderLeftWidth: StyleSheet.hairlineWidth },
  loadingPanel: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 24, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 15 },
});
