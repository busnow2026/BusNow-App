import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { startGPSBroadcast, stopGPSBroadcast } from '../../services/locationService';
import { RouteItem } from '../../components/RouteTabSelector';
import { SettingsModal } from '../../components/SettingsModal';

const DEFAULT_BUSES = ['Bus #101', 'Bus #102', 'Bus #103', 'Tunus Express #201'];

export default function DriverScreen() {
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<RouteItem | null>(null);
  const [busNumber, setBusNumber] = useState<string>('Bus #101');
  const [isTracking, setIsTracking] = useState<boolean>(false);
  const [activeShiftId, setActiveShiftId] = useState<string | null>(null);
  const [currentSpeed, setCurrentSpeed] = useState<number>(0);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const realtimeChannelRef = useRef<any>(null);

  useEffect(() => {
    fetchRoutes();

    // Create a persistent channel for the lifetime of DriverScreen
    const channel = supabase.channel('global_bus_tracking');
    channel.subscribe();
    realtimeChannelRef.current = channel;

    return () => {
      if (realtimeChannelRef.current) {
        supabase.removeChannel(realtimeChannelRef.current);
      }
      stopGPSBroadcast(); // Prevent background GPS leaks if driver leaves screen
    };
  }, []);

  const fetchRoutes = async () => {
    try {
      const { data } = await supabase
        .from('routes')
        .select('id, name, code, color');

      if (data && data.length > 0) {
        setRoutes(data);
        setSelectedRoute(data[0]);
      } else {
        throw new Error('No routes');
      }
    } catch (e) {
      const fallbackRoutes: RouteItem[] = [
        { id: '11111111-1111-1111-1111-111111111111', name: 'Main Campus Ring', code: 'MAIN_RING', color: '#2563EB' },
        { id: '22222222-2222-2222-2222-222222222222', name: 'East Campus Ring', code: 'EAST_RING', color: '#16A34A' },
        { id: '33333333-3333-3333-3333-333333333333', name: 'Tunus Express', code: 'TUNUS_EXPRESS', color: '#DC2626' },
      ];
      setRoutes(fallbackRoutes);
      setSelectedRoute(fallbackRoutes[0]);
    }
  };

  const toggleShift = async () => {
    if (!selectedRoute) {
      Alert.alert('Select Route', 'Please select your assigned route before starting your shift.');
      return;
    }

    if (!isTracking) {
      try {
        const { data } = await supabase
          .from('active_shifts')
          .insert([
            {
              route_id: selectedRoute.id,
              bus_number: busNumber,
              is_active: true,
              started_at: new Date().toISOString(),
            },
          ])
          .select();

        const shiftId = data && data[0] ? data[0].id : `shift-${Date.now()}`;
        setActiveShiftId(shiftId);

        const started = await startGPSBroadcast(shiftId, (loc) => {
          if (loc.coords.speed !== null) {
            const speedKmh = Math.max(0, Math.round(loc.coords.speed * 3.6));
            setCurrentSpeed(speedKmh);
          }
          if (realtimeChannelRef.current && selectedRoute) {
            realtimeChannelRef.current.send({
              type: 'broadcast',
              event: 'LOCATION_UPDATE',
              payload: {
                routeId: selectedRoute.id,
                latitude: loc.coords.latitude,
                longitude: loc.coords.longitude,
                speed: loc.coords.speed || 0,
                heading: loc.coords.heading || 0,
                busNumber: busNumber,
              },
            });
          }
        });

        if (started) {
          setIsTracking(true);

          // Send SHIFT_STARTED event on persistent channel
          if (realtimeChannelRef.current) {
            realtimeChannelRef.current.send({
              type: 'broadcast',
              event: 'SHIFT_STARTED',
              payload: { routeId: selectedRoute.id, busNumber },
            });
          }

          Alert.alert('Shift Started 🚀', `Assigned Route: ${selectedRoute.name}\nVehicle ID: ${busNumber}`);
        } else {
          Alert.alert('Permission Error', 'Location permissions are required to broadcast GPS.');
        }
      } catch (e: any) {
        setIsTracking(true);
        Alert.alert('Shift Started', `Assigned Route: ${selectedRoute.name} (${busNumber})`);
      }
    } else {
      await stopGPSBroadcast();

      if (activeShiftId && !activeShiftId.startsWith('shift-')) {
        await supabase
          .from('active_shifts')
          .update({ is_active: false, ended_at: new Date().toISOString() })
          .eq('id', activeShiftId);
      }

      // Send SHIFT_ENDED event on persistent channel
      if (realtimeChannelRef.current) {
        realtimeChannelRef.current.send({
          type: 'broadcast',
          event: 'SHIFT_ENDED',
          payload: { routeId: selectedRoute.id, shiftId: activeShiftId },
        });
      }

      setIsTracking(false);
      setActiveShiftId(null);
      setCurrentSpeed(0);
      Alert.alert('Shift Completed', 'GPS Broadcasting stopped.');
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.topHeader}>
        <View style={styles.titleRow}>
          <Ionicons name="car-sport-outline" size={22} color="#2563EB" />
          <Text style={styles.headerTitle}>Driver Deck</Text>
        </View>
        <TouchableOpacity
          style={styles.settingsBtn}
          onPress={() => setShowSettings(true)}
          activeOpacity={0.7}
        >
          <Ionicons name="settings-outline" size={20} color="#475569" />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 32, gap: 18 }}>
        {isTracking ? (
          <View style={styles.activeCard}>
            <View style={styles.activeHeader}>
              <View style={styles.liveBadge}>
                <View style={styles.pulseDot} />
                <Text style={styles.liveBadgeText}>LIVE GPS BROADCASTING</Text>
              </View>
              <View style={styles.speedBadge}>
                <Ionicons name="speedometer-outline" size={16} color="#FFFFFF" />
                <Text style={styles.speedText}>{currentSpeed} km/h</Text>
              </View>
            </View>

            <Text style={styles.activeTitle}>Active Shift in Progress</Text>
            
            {selectedRoute && (
              <View style={styles.activeRouteBox}>
                <Text style={styles.activeRouteName}>{selectedRoute.name}</Text>
                <Text style={styles.activeBusText}>Vehicle: {busNumber}</Text>
              </View>
            )}

            <TouchableOpacity
              style={styles.stopBtn}
              activeOpacity={0.88}
              onPress={toggleShift}
            >
              <Ionicons name="square" size={16} color="#FFFFFF" style={{ marginRight: 8 }} />
              <Text style={styles.actionBtnText}>End Shift & Stop GPS</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.setupContainer}>
            <View style={styles.stepBlock}>
              <Text style={styles.stepTitle}>1. Select Assigned Route</Text>
              <Text style={styles.stepSubtitle}>Choose the route you are operating today</Text>

              <View style={styles.routesGrid}>
                {routes.map((route) => {
                  const isSelected = selectedRoute?.id === route.id;
                  return (
                    <TouchableOpacity
                      key={route.id}
                      style={[
                        styles.routeCard,
                        isSelected && styles.routeCardSelected,
                      ]}
                      activeOpacity={0.85}
                      onPress={() => setSelectedRoute(route)}
                    >
                      <View style={styles.routeHeader}>
                        <View style={[styles.circleIconBg, isSelected && styles.circleIconBgSelected]}>
                          <Ionicons name="bus-outline" size={20} color={isSelected ? '#2563EB' : '#64748B'} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.routeName}>{route.name}</Text>
                          <Text style={styles.routeCode}>{route.code}</Text>
                        </View>
                        {isSelected && <Ionicons name="checkmark-circle" size={22} color="#2563EB" />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.stepBlock}>
              <Text style={styles.stepTitle}>2. Select Shuttle Vehicle ID</Text>
              <Text style={styles.stepSubtitle}>Choose your bus number or enter license plate</Text>

              <View style={styles.busesContainer}>
                {DEFAULT_BUSES.map((b) => (
                  <TouchableOpacity
                    key={b}
                    style={[styles.busChip, busNumber === b && styles.busChipActive]}
                    onPress={() => setBusNumber(b)}
                  >
                    <Text style={[styles.busChipText, busNumber === b && styles.busChipTextActive]}>{b}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.manualInputContainer}>
                <Text style={styles.inputLabel}>Custom Bus ID / Plate Number:</Text>
                <TextInput
                  style={styles.textInput}
                  value={busNumber}
                  onChangeText={setBusNumber}
                  placeholder="e.g. 06 BLK 104"
                  placeholderTextColor="#94A3B8"
                />
              </View>
            </View>

            <View style={styles.bottomActionContainer}>
              <TouchableOpacity
                style={styles.startBtn}
                activeOpacity={0.88}
                onPress={toggleShift}
              >
                <Ionicons name="play" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                <Text style={styles.actionBtnText}>Start Shift & Broadcast GPS</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      <SettingsModal
        visible={showSettings}
        onClose={() => setShowSettings(false)}
        currentRole="Driver"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    color: '#0F172A',
    fontSize: 18,
    fontWeight: '800',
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
  setupContainer: {
    gap: 20,
  },
  stepBlock: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  stepTitle: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '800',
  },
  stepSubtitle: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 2,
    marginBottom: 14,
  },
  routesGrid: {
    gap: 10,
  },
  routeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  routeCardSelected: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  routeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  circleIconBg: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleIconBgSelected: {
    backgroundColor: '#DBEAFE',
  },
  routeName: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '700',
  },
  routeCode: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
  },
  busesContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  busChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  busChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  busChipText: {
    color: '#475569',
    fontSize: 13,
    fontWeight: '600',
  },
  busChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  manualInputContainer: {
    marginTop: 4,
  },
  inputLabel: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#0F172A',
    fontSize: 14,
    fontWeight: '600',
  },
  bottomActionContainer: {
    marginTop: 4,
  },
  startBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 18,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 4,
  },
  stopBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 16,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  activeCard: {
    backgroundColor: '#15803D',
    borderRadius: 24,
    padding: 22,
    shadowColor: '#15803D',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 6,
  },
  activeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#4ADE80',
  },
  liveBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  speedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  speedText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  activeTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    marginBottom: 12,
  },
  activeRouteBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    padding: 14,
    borderRadius: 16,
    marginBottom: 8,
  },
  activeRouteName: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  activeBusText: {
    color: '#DCFCE7',
    fontSize: 13,
    marginTop: 2,
    fontWeight: '600',
  },
});
