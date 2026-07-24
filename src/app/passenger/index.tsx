import React, { useEffect, useState, useRef } from 'react';
import { View, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { RouteHeroCard } from '../../components/RouteHeroCard';
import { RouteTabSelector, RouteItem } from '../../components/RouteTabSelector';
import { StopTimelineList, CampusStop } from '../../components/StopTimelineList';
import { CampusMapView, LiveShuttleLocation } from '../../components/CampusMapView';
import { SettingsModal } from '../../components/SettingsModal';

interface VehiclePosition {
  id: string;
  shift_id: string;
  speed: number;
  recorded_at: string;
  location?: any;
}

type TabType = 'map' | 'schedule' | 'alerts';

const STOPS_DATA: Record<string, CampusStop[]> = {
  '11111111-1111-1111-1111-111111111111': [
    { id: '1', name: 'Main Campus Dormitories (78. Yurt)', timeEta: '14:20', status: 'Passed' },
    { id: '2', name: 'Rektörlük & Main Library', timeEta: '3 min', status: 'Next Stop' },
    { id: '3', name: 'Engineering Faculty (EA/EE)', timeEta: '7 min', status: 'Scheduled' },
    { id: '4', name: 'FEASS (A Building)', timeEta: '11 min', status: 'Scheduled' },
    { id: '5', name: 'Bilkent Center & Ankuva', timeEta: '16 min', status: 'Scheduled' },
  ],
  '22222222-2222-2222-2222-222222222222': [
    { id: '6', name: 'East Campus Prep School (N Building)', timeEta: '14:22', status: 'Passed' },
    { id: '7', name: 'East Campus Dormitories (90s)', timeEta: '4 min', status: 'Next Stop' },
    { id: '8', name: 'East Campus Cafeteria', timeEta: '8 min', status: 'Scheduled' },
    { id: '9', name: 'Rektörlük & Main Library', timeEta: '14 min', status: 'Scheduled' },
  ],
  '33333333-3333-3333-3333-333333333333': [
    { id: '10', name: 'Tunus Caddesi Station (Kızılay)', timeEta: '14:15', status: 'Passed' },
    { id: '11', name: 'AŞTİ Bus Terminal Station', timeEta: '6 min', status: 'Next Stop' },
    { id: '12', name: 'Bahçelievler Station', timeEta: '12 min', status: 'Scheduled' },
    { id: '13', name: 'Rektörlük & Main Library', timeEta: '22 min', status: 'Scheduled' },
  ],
};

const parseLocationPoint = (loc: any): { latitude: number; longitude: number } | null => {
  if (!loc) return null;
  if (typeof loc === 'string') {
    const match = loc.match(/POINT\(([^ ]+) ([^ ]+)\)/i);
    if (match) {
      return {
        longitude: parseFloat(match[1]),
        latitude: parseFloat(match[2]),
      };
    }
  }
  if (typeof loc === 'object' && Array.isArray(loc.coordinates) && loc.coordinates.length >= 2) {
    return {
      longitude: parseFloat(loc.coordinates[0]),
      latitude: parseFloat(loc.coordinates[1]),
    };
  }
  if (typeof loc === 'object' && loc.latitude !== undefined && loc.longitude !== undefined) {
    return {
      latitude: parseFloat(loc.latitude),
      longitude: parseFloat(loc.longitude),
    };
  }
  return null;
};

// Client-side promise racing helper to abort long-hanging fetches (3s timeout limit)
const fetchWithTimeout = async (promise: Promise<any>, timeoutMs = 3000): Promise<any> => {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Request timed out')), timeoutMs)
    ),
  ]);
};

export default function PassengerScreen() {
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<RouteItem | null>(null);
  const selectedRouteRef = useRef<RouteItem | null>(null);
  const activeShiftIdRef = useRef<string | null>(null);
  const activeBusNameRef = useRef<string>('No Active Bus');

  const [loading, setLoading] = useState<boolean>(true);

  const [liveShuttleCoords, setLiveShuttleCoords] = useState<LiveShuttleLocation | null>(null);
  const [activeBusName, setActiveBusName] = useState<string>('No Active Bus');
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<TabType>('map');
  const [isOfflineMode, setIsOfflineMode] = useState<boolean>(false);

  useEffect(() => {
    selectedRouteRef.current = selectedRoute;
    if (selectedRoute) {
      fetchActivePositionForRoute(selectedRoute.id);
    }
  }, [selectedRoute]);

  useEffect(() => {
    fetchRoutes();
    const unsubscribe = subscribeToRealtimePositions();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const fetchRoutes = async (showLoadingIndicator = true) => {
    if (showLoadingIndicator) setLoading(true);
    try {
      const { data, error } = await fetchWithTimeout(
        supabase
          .from('routes')
          .select('id, name, code, color') as any,
        3000
      );

      if (error) throw error;

      if (data && data.length > 0) {
        setRoutes(data);
        if (!selectedRouteRef.current) {
          setSelectedRoute(data[0]);
        }
        setIsOfflineMode(false);
      } else {
        throw new Error('No routes');
      }
    } catch (e) {
      setIsOfflineMode(true);
      // Populate local offline fallback routes if not loaded
      if (routes.length === 0) {
        const fallbackRoutes: RouteItem[] = [
          { id: '11111111-1111-1111-1111-111111111111', name: 'Main Campus Ring', code: 'MAIN_RING', color: '#2563EB' },
          { id: '22222222-2222-2222-2222-222222222222', name: 'East Campus Ring', code: 'EAST_RING', color: '#16A34A' },
          { id: '33333333-3333-3333-3333-333333333333', name: 'Tunus Express', code: 'TUNUS_EXPRESS', color: '#DC2626' },
        ];
        setRoutes(fallbackRoutes);
        setSelectedRoute(fallbackRoutes[0]);
      }
    } finally {
      if (showLoadingIndicator) setLoading(false);
    }
  };

  const fetchActivePositionForRoute = async (routeId: string) => {
    try {
      const { data: activeShifts, error: shiftError } = await fetchWithTimeout(
        supabase
          .from('active_shifts')
          .select('id, bus_number, route_id')
          .eq('route_id', routeId)
          .eq('is_active', true)
          .order('started_at', { ascending: false })
          .limit(1) as any,
        3000
      );

      if (shiftError) throw shiftError;

      if (activeShifts && activeShifts.length > 0) {
        const activeShift = activeShifts[0];
        const busName = activeShift.bus_number || 'Bus #101';
        setActiveBusName(busName);
        activeBusNameRef.current = busName;
        activeShiftIdRef.current = activeShift.id;
        setIsOfflineMode(false);
        return;
      }

      setLiveShuttleCoords(null);
      setActiveBusName('No Active Bus');
      activeShiftIdRef.current = null;
      activeBusNameRef.current = 'No Active Bus';
      setIsOfflineMode(false);

      // Self-healing: if we were offline but this fetch succeeded, check and reload routes
      if (isOfflineMode) {
        fetchRoutes(false);
      }
    } catch (e) {
      setIsOfflineMode(true);
      setLiveShuttleCoords(null);
      setActiveBusName('No Active Bus');
      activeShiftIdRef.current = null;
      activeBusNameRef.current = 'No Active Bus';
    }
  };

  const subscribeToRealtimePositions = () => {
    const channel = supabase
      .channel('global_bus_tracking')
      .on(
        'broadcast',
        { event: 'SHIFT_STARTED' },
        (payload) => {
          const startedRouteId = payload.payload?.routeId;
          if (selectedRouteRef.current && startedRouteId === selectedRouteRef.current.id) {
            fetchActivePositionForRoute(startedRouteId);
          }
        }
      )
      .on(
        'broadcast',
        { event: 'SHIFT_ENDED' },
        (payload) => {
          const endedRouteId = payload.payload?.routeId;
          if (!endedRouteId || (selectedRouteRef.current && endedRouteId === selectedRouteRef.current.id)) {
            setLiveShuttleCoords(null);
            setActiveBusName('No Active Bus');
            activeShiftIdRef.current = null;
            activeBusNameRef.current = 'No Active Bus';
          }
        }
      )
      .on(
        'broadcast',
        { event: 'LOCATION_UPDATE' },
        (payload) => {
          const update = payload.payload;
          if (selectedRouteRef.current && update && update.routeId === selectedRouteRef.current.id) {
            setLiveShuttleCoords({
              latitude: update.latitude,
              longitude: update.longitude,
              speed: update.speed || 0,
              busNumber: update.busNumber || 'Bus #101',
            });
          }
        }
      )

      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'active_shifts' },
        (payload) => {
          const updatedShift = payload.new as { id: string; route_id: string; is_active: boolean };
          if (selectedRouteRef.current && updatedShift.route_id === selectedRouteRef.current.id) {
            if (!updatedShift.is_active) {
              setLiveShuttleCoords(null);
              setActiveBusName('No Active Bus');
              activeShiftIdRef.current = null;
              activeBusNameRef.current = 'No Active Bus';
            } else {
              fetchActivePositionForRoute(updatedShift.route_id);
            }
          }
        }
      );

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  };

  const currentStops = selectedRoute ? (STOPS_DATA[selectedRoute.id] || STOPS_DATA['11111111-1111-1111-1111-111111111111']) : [];
  const nextStopName = liveShuttleCoords
    ? (currentStops.find(s => s.status === 'Next Stop')?.name || 'Rektörlük & Main Library')
    : 'No active shuttle on route';

  return (
    <View style={styles.container}>
      {/* Top Header & Route Selection */}
      <View style={styles.topBar}>
        <View style={{ flex: 1 }}>
          <RouteTabSelector
            routes={routes}
            selectedRouteId={selectedRoute?.id || null}
            onSelectRoute={(route) => setSelectedRoute(route)}
          />
        </View>
        <TouchableOpacity
          style={styles.settingsBtn}
          onPress={() => setShowSettings(true)}
          activeOpacity={0.7}
        >
          <Ionicons name="settings-outline" size={20} color="#475569" />
        </TouchableOpacity>
      </View>

      {/* Main Content Area */}
      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 16, gap: 16 }}>
        {isOfflineMode && (
          <View style={styles.offlineBanner}>
            <Ionicons name="cloud-offline-outline" size={16} color="#B45309" style={{ marginRight: 8 }} />
            <Text style={styles.offlineBannerText}>
              Соединение нестабильно. Работает в автономном режиме.
            </Text>
          </View>
        )}

        {loading ? (
          <ActivityIndicator color="#2563EB" size="large" style={{ marginTop: 40 }} />
        ) : (
          <>
            {selectedRoute && (
              <RouteHeroCard
                routeName={selectedRoute.name}
                busNumber={liveShuttleCoords ? activeBusName : 'No Shuttle'}
                eta={liveShuttleCoords ? '~ 3 - 5 min' : 'Offline'}
                nextStop={nextStopName}
                liveSpeed={liveShuttleCoords && liveShuttleCoords.speed !== undefined ? Math.round(liveShuttleCoords.speed * 3.6) : undefined}
                isLive={!!liveShuttleCoords}
              />
            )}

            {/* TAB CONTENT: Map, Schedule, or Alerts */}
            {activeTab === 'map' && (
              <View style={styles.mapSection}>
                <Text style={styles.sectionTitle}>Live Campus Map</Text>
                <CampusMapView
                  liveShuttle={liveShuttleCoords}
                  selectedRouteName={selectedRoute?.name}
                />
              </View>
            )}

            {activeTab === 'schedule' && selectedRoute && (
              <StopTimelineList
                routeName={selectedRoute.name}
                stops={currentStops}
              />
            )}

            {activeTab === 'alerts' && (
              <View style={styles.alertsContainer}>
                <Text style={styles.sectionTitle}>Campus Announcements</Text>
                <View style={styles.alertCard}>
                  <View style={[styles.alertIconBadge, { backgroundColor: '#DCFCE7' }]}>
                    <Ionicons name="checkmark-circle-outline" size={22} color="#16A34A" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.alertTitle}>Normal Operations</Text>
                    <Text style={styles.alertDesc}>All campus ring shuttles are running according to standard schedule.</Text>
                  </View>
                </View>
                <View style={styles.alertCard}>
                  <View style={[styles.alertIconBadge, { backgroundColor: '#DBEAFE' }]}>
                    <Ionicons name="megaphone-outline" size={22} color="#2563EB" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.alertTitle}>Exam Week Extra Shuttles</Text>
                    <Text style={styles.alertDesc}>Night shuttles from Main Library will run until 02:00 AM.</Text>
                  </View>
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Bottom 2D Navigation Tab Bar */}
      <View style={styles.bottomTabBar}>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'map' && styles.tabItemActive]}
          onPress={() => setActiveTab('map')}
          activeOpacity={0.7}
        >
          <Ionicons
            name={activeTab === 'map' ? 'map' : 'map-outline'}
            size={22}
            color={activeTab === 'map' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.tabLabel, activeTab === 'map' && styles.tabLabelActive]}>Live Map</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'schedule' && styles.tabItemActive]}
          onPress={() => setActiveTab('schedule')}
          activeOpacity={0.7}
        >
          <Ionicons
            name={activeTab === 'schedule' ? 'time' : 'time-outline'}
            size={22}
            color={activeTab === 'schedule' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.tabLabel, activeTab === 'schedule' && styles.tabLabelActive]}>Schedule</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'alerts' && styles.tabItemActive]}
          onPress={() => setActiveTab('alerts')}
          activeOpacity={0.7}
        >
          <Ionicons
            name={activeTab === 'alerts' ? 'notifications' : 'notifications-outline'}
            size={22}
            color={activeTab === 'alerts' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.tabLabel, activeTab === 'alerts' && styles.tabLabelActive]}>Alerts</Text>
        </TouchableOpacity>
      </View>

      <SettingsModal
        visible={showSettings}
        onClose={() => setShowSettings(false)}
        currentRole="Passenger"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingRight: 12,
  },
  settingsBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
  },
  offlineBanner: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  offlineBannerText: {
    color: '#B45309',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  mapSection: {
    gap: 10,
  },
  sectionTitle: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 4,
  },
  alertsContainer: {
    gap: 12,
  },
  alertCard: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  alertIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  alertDesc: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 2,
    lineHeight: 18,
  },
  bottomTabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingVertical: 10,
    paddingHorizontal: 16,
    paddingBottom: 24,
    justifyContent: 'space-around',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 8,
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 18,
    borderRadius: 14,
    gap: 3,
  },
  tabItemActive: {
    backgroundColor: '#EFF6FF',
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  tabLabelActive: {
    color: '#2563EB',
    fontWeight: '800',
  },
});
