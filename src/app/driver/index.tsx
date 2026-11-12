import React, { useEffect, useState, useRef, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, TextInput, Linking, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import {
  startGPSBroadcast,
  stopGPSBroadcast,
  getActiveTrackingContext,
  addLocationListener,
  requestLocationPermissions
} from '../../services/locationService';
import { RouteItem } from '../../components/RouteTabSelector';
import { SelectionSheet } from '../../components/SelectionSheet';
import { TransitMetrics } from '../../components/TransitMetrics';
import { CampusMapView, MapStop, LiveShuttleLocation } from '../../components/CampusMapView';
import { CampusStop } from '../../components/StopTimelineList';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { getOrFetchRoutes, getOrFetchStopsForRoute, getCachedStopsForRouteSync } from '../../services/transitCache';

const DEFAULT_BUSES = ['Bus #101', 'Bus #102', 'Bus #103', 'Tunus Express #201'];
const MAX_VEHICLE_NAME_LENGTH = 24;

export default function DriverScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<RouteItem | null>(null);
  const [busNumber, setBusNumber] = useState<string>('Bus #101');
  const [isCustomBus, setIsCustomBus] = useState<boolean>(false);
  const [picker, setPicker] = useState<'route' | 'vehicle'>('route');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lastLocationAt, setLastLocationAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  const [isTracking, setIsTracking] = useState<boolean>(false);
  const [activeShiftId, setActiveShiftId] = useState<string | null>(null);
  const [currentSpeed, setCurrentSpeed] = useState<number | null>(null);
  const [currentCoords, setCurrentCoords] = useState<{ latitude: number; longitude: number; heading: number } | null>(null);
  const [stops, setStops] = useState<CampusStop[]>([]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const isProcessingRef = useRef<boolean>(false);
  const stopsRequestId = useRef(0);

  useEffect(() => {
    fetchRoutes();

    // Rehydrate active shift if driver reopened app
    const restoreActiveShift = async () => {
      const activeCtx = await getActiveTrackingContext();
      if (activeCtx) {
        setActiveShiftId(activeCtx.shiftId);
        setBusNumber(activeCtx.busNumber?.slice(0, MAX_VEHICLE_NAME_LENGTH) || 'Bus #101');
        setIsCustomBus(!DEFAULT_BUSES.includes(activeCtx.busNumber || 'Bus #101'));
        setIsTracking(true);
      }
    };
    restoreActiveShift();

    // Real-time location stream for speedometer and map tracking
    const unsub = addLocationListener((loc) => {
      setCurrentSpeed(loc.coords.speed != null && loc.coords.speed >= 0 ? Math.round(loc.coords.speed * 3.6) : null);
      setLastLocationAt(Date.now());
      setCurrentCoords({
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        heading: loc.coords.heading || 0,
      });
    });

    return () => {
      unsub();
    };
  }, []);

  // Fetch stops whenever selected route changes
  useEffect(() => {
    if (selectedRoute) {
      const syncStops = getCachedStopsForRouteSync(selectedRoute.id, selectedRoute.code);
      setStops(syncStops || []);
      loadStops(selectedRoute.id, selectedRoute.code);
    }
  }, [selectedRoute?.id]);

  const loadStops = async (routeId: string, routeCode?: string) => {
    const requestId = ++stopsRequestId.current;
    try {
      const data = await getOrFetchStopsForRoute(routeId, routeCode);
      if (requestId === stopsRequestId.current) setStops(data || []);
    } catch (e) {
      // ignore
    }
  };

  const fetchRoutes = async () => {
    try {
      const data = await getOrFetchRoutes();
      if (data && data.length > 0) {
        setRoutes(data);
        const activeCtx = await getActiveTrackingContext();
        if (activeCtx) {
          const match = data.find((r) => r.id === activeCtx.routeId);
          if (match) {
            setSelectedRoute(match);
            return;
          }
        }
        setSelectedRoute(data[0]);
      }
    } catch (e) {
      // handled by cache fallback
    }
  };

  const mapStops: MapStop[] = useMemo(() => {
    return (stops || [])
      .filter((s) => s.latitude !== undefined && s.longitude !== undefined)
      .map((s) => ({
        id: s.id,
        name: s.name,
        latitude: s.latitude!,
        longitude: s.longitude!,
      }));
  }, [stops]);

  const safeBusNumber = useMemo(() => {
    const trimmed = (busNumber || 'Bus #101').trim();
    return trimmed.length > MAX_VEHICLE_NAME_LENGTH
      ? trimmed.slice(0, MAX_VEHICLE_NAME_LENGTH)
      : trimmed;
  }, [busNumber]);

  const driverShuttle: LiveShuttleLocation | null = useMemo(() => {
    if (!currentCoords) return null;
    return {
      id: activeShiftId || 'driver-vehicle',
      busNumber: safeBusNumber,
      latitude: currentCoords.latitude,
      longitude: currentCoords.longitude,
      heading: currentCoords.heading,
      speed: currentSpeed == null ? undefined : currentSpeed / 3.6,
      routeId: selectedRoute?.id,
    };
  }, [currentCoords, activeShiftId, safeBusNumber, currentSpeed, selectedRoute?.id]);

  const executeStartShift = async (route: RouteItem, busNum: string) => {
    isProcessingRef.current = true;
    setIsProcessing(true);

    const validatedBusNum = busNum.trim().slice(0, MAX_VEHICLE_NAME_LENGTH) || 'Bus #101';

    try {
      try {
        await supabase
          .from('active_shifts')
          .update({ is_active: false, ended_at: new Date().toISOString() })
          .eq('bus_number', validatedBusNum)
          .eq('is_active', true);
      } catch (e) {
        // ignore
      }

      const { data, error } = await supabase
        .from('active_shifts')
        .insert([
          {
            route_id: route.id,
            bus_number: validatedBusNum,
            is_active: true,
            started_at: new Date().toISOString(),
          },
        ])
        .select();

      if (error) throw error;

      const shiftId = data && data[0] ? data[0].id : `shift-${Date.now()}`;
      setActiveShiftId(shiftId);

      const result = await startGPSBroadcast({
        shiftId,
        routeId: route.id,
        busNumber: validatedBusNum,
        routeName: route.name,
      });

      if (result.success) {
        setIsTracking(true);
        setPickerOpen(false);
      } else {
        if (shiftId && !shiftId.startsWith('shift-')) {
          await supabase.from('active_shifts').delete().eq('id', shiftId);
        }
        Alert.alert('Error', result.error || 'Failed to start GPS broadcast.');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not start shift.');
    } finally {
      isProcessingRef.current = false;
      setIsProcessing(false);
    }
  };

  const toggleShift = async () => {
    if (isProcessingRef.current) return;

    if (!selectedRoute) {
      Alert.alert('Select Route', 'Please select your assigned route before starting your shift.');
      return;
    }

    if (!isTracking) {
      const { foregroundGranted, backgroundGranted } = await requestLocationPermissions();
      if (!foregroundGranted) {
        Alert.alert(
          'Location Permission Required',
          'Please allow location access in settings to broadcast coordinates.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Settings', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }

      if (!backgroundGranted) {
        Alert.alert(
          'Background Location',
          'To broadcast coordinates while screen is locked, please set Location permission to "Always" in Settings.',
          [
            { text: 'Settings', onPress: () => Linking.openSettings() },
            { text: 'Continue', onPress: () => executeStartShift(selectedRoute, safeBusNumber) },
          ]
        );
        return;
      }

      await executeStartShift(selectedRoute, safeBusNumber);
    } else {
      isProcessingRef.current = true;
      setIsProcessing(true);
      try {
        await stopGPSBroadcast();

        if (activeShiftId && !activeShiftId.startsWith('shift-')) {
          const { error } = await supabase
            .from('active_shifts')
            .update({ is_active: false, ended_at: new Date().toISOString() })
            .eq('id', activeShiftId);
          if (error) throw error;
        }

        setIsTracking(false);
        setActiveShiftId(null);
        setCurrentSpeed(null);
        setLastLocationAt(null);
        setCurrentCoords(null);
      } catch (err: any) {
        Alert.alert('Error', err?.message || 'Failed to end shift.');
      } finally {
        isProcessingRef.current = false;
        setIsProcessing(false);
      }
    }
  };

  useEffect(() => {
    if (!isTracking) return;
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, [isTracking]);

  const hasRecentLocation = lastLocationAt !== null && now - lastLocationAt < 30000;
  const canStart = !!selectedRoute && (!isCustomBus || busNumber.trim().length > 0) && !isProcessing;

  const openSettings = () => router.push({ pathname: '/settings', params: { role: 'Driver' } });
  const confirmEndShift = () => Alert.alert(
    'End shift?',
    'Your bus will no longer appear on the passenger map.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End shift', style: 'destructive', onPress: toggleShift },
    ]
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isTracking ? (
        <View style={StyleSheet.absoluteFill}>
          <CampusMapView
            stops={mapStops}
            routeColor={selectedRoute?.color}
            liveShuttle={driverShuttle}
            liveShuttles={driverShuttle ? [driverShuttle] : []}
            selectedRouteName={selectedRoute?.name}
            selectedRouteId={selectedRoute?.id}
            fullScreen
            showsUserLocation={false}
            controlsBottomOffset={insets.bottom + 208}
          />
          <View style={[styles.floatingTopBar, { top: insets.top + 8, backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.dutyLabel}>
              <View style={[styles.statusDot, { backgroundColor: colors.success }]} />
              <Text style={[styles.headerTitle, { color: colors.text }]}>On duty</Text>
            </View>
            <TouchableOpacity style={styles.settingsBtn} onPress={openSettings} accessibilityRole="button" accessibilityLabel="Settings">
              <Ionicons name="settings-outline" size={21} color={colors.subtext} />
            </TouchableOpacity>
          </View>
          <View style={[styles.driverBottomSheet, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetInfoRow}>
              <View style={[styles.routeMark, { backgroundColor: selectedRoute?.color || colors.primary }]} />
              <View style={styles.routeInfo}>
                <Text style={[styles.activeRouteTitle, { color: colors.text }]} numberOfLines={2}>{selectedRoute?.name || 'Assigned route'}</Text>
                <Text style={[styles.activeBusSubtitle, { color: colors.subtext }]}>{safeBusNumber}</Text>
              </View>
              <TransitMetrics speedKmh={hasRecentLocation ? currentSpeed : undefined} />
            </View>
            <View style={styles.locationRow}>
              <Ionicons name="location-outline" size={16} color={colors.subtext} />
              <Text style={[styles.locationText, { color: colors.subtext }]}>{hasRecentLocation ? 'GPS location active' : 'Waiting for GPS signal'}</Text>
            </View>
            <TouchableOpacity
              style={[styles.stopBtn, { borderColor: colors.borderStrong }, isProcessing && styles.disabled]}
              onPress={confirmEndShift}
              disabled={isProcessing}
              accessibilityRole="button"
              accessibilityState={{ disabled: isProcessing }}
              activeOpacity={0.65}
            >
              {isProcessing && <ActivityIndicator size="small" color={colors.subtext} />}
              <Text style={[styles.buttonText, { color: colors.text }]}>{isProcessing ? 'Ending shift…' : 'End shift'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={[styles.setupHeader, { paddingTop: insets.top + 8 }]}>
            <Text style={[styles.roleLabel, { color: colors.subtext }]}>Driver</Text>
            <TouchableOpacity style={styles.settingsBtn} onPress={openSettings} accessibilityRole="button" accessibilityLabel="Settings">
              <Ionicons name="settings-outline" size={21} color={colors.subtext} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.setupContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text accessibilityRole="header" style={[styles.setupTitle, { color: colors.text }]}>Start shift</Text>
            <View style={[styles.setupFields, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <TouchableOpacity style={styles.fieldRow} onPress={() => { setPicker('route'); setPickerOpen(true); }} accessibilityRole="button" accessibilityLabel={`Route: ${selectedRoute?.name || 'Choose route'}`}>
                <View style={styles.fieldContent}>
                  <Text style={[styles.fieldLabel, { color: colors.subtext }]}>Route</Text>
                  <Text style={[styles.fieldValue, { color: colors.text }]}>{selectedRoute?.name || 'Choose route'}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.subtext} />
              </TouchableOpacity>
              <View style={[styles.fieldDivider, { backgroundColor: colors.divider }]} />
              <TouchableOpacity style={styles.fieldRow} onPress={() => { setPicker('vehicle'); setPickerOpen(true); }} accessibilityRole="button" accessibilityLabel={`Vehicle: ${isCustomBus ? 'Other vehicle' : safeBusNumber}`}>
                <View style={styles.fieldContent}>
                  <Text style={[styles.fieldLabel, { color: colors.subtext }]}>Vehicle</Text>
                  <Text style={[styles.fieldValue, { color: colors.text }]}>{isCustomBus ? 'Other vehicle' : safeBusNumber}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.subtext} />
              </TouchableOpacity>
              {isCustomBus && (
                <View style={styles.customField}>
                  <TextInput
                    style={[styles.customInput, { backgroundColor: colors.iconBgDefault, borderColor: colors.borderStrong, color: colors.text }]}
                    value={busNumber}
                    onChangeText={(value) => setBusNumber(value.slice(0, MAX_VEHICLE_NAME_LENGTH))}
                    maxLength={MAX_VEHICLE_NAME_LENGTH}
                    placeholder="Vehicle number or plate"
                    placeholderTextColor={colors.subtext}
                    accessibilityLabel="Vehicle number or plate"
                    autoCorrect={false}
                    returnKeyType="done"
                  />
                </View>
              )}
            </View>
          </ScrollView>
          <View style={[styles.bottomAction, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <TouchableOpacity
              style={[styles.startBtn, { backgroundColor: colors.primaryButton }, !canStart && styles.disabled]}
              onPress={toggleShift}
              disabled={!canStart}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canStart }}
              activeOpacity={0.8}
            >
              {isProcessing && <ActivityIndicator size="small" color="#FFFFFF" />}
              <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>{isProcessing ? 'Starting shift…' : 'Start shift'}</Text>
              {!isProcessing && <Ionicons name="arrow-forward" size={19} color="#FFFFFF" />}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      )}
      <SelectionSheet
        visible={pickerOpen}
        title={picker === 'route' ? 'Choose route' : 'Choose vehicle'}
        items={picker === 'route' ? routes.map((route) => ({ id: route.id, label: route.name, color: route.color })) : [...DEFAULT_BUSES.map((bus) => ({ id: bus, label: bus })), { id: 'custom', label: 'Other vehicle' }]}
        selectedId={picker === 'route' ? selectedRoute?.id : isCustomBus ? 'custom' : busNumber}
        onSelect={(id) => {
          if (picker === 'route') {
            const route = routes.find((item) => item.id === id);
            if (route) setSelectedRoute(route);
          } else if (id === 'custom') {
            setIsCustomBus(true);
            if (!isCustomBus) setBusNumber('');
          } else {
            setIsCustomBus(false);
            setBusNumber(id);
          }
        }}
        onClose={() => setPickerOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  floatingTopBar: { position: 'absolute', left: 16, right: 16, zIndex: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 26, paddingLeft: 20, paddingRight: 4, paddingVertical: 4, borderWidth: StyleSheet.hairlineWidth, shadowColor: '#101820', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.06, shadowRadius: 12, elevation: 3 },
  dutyLabel: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  headerTitle: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  settingsBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  setupHeader: { paddingHorizontal: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  roleLabel: { fontSize: 15, fontWeight: '500' },
  setupContent: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 32 },
  setupTitle: { fontSize: 30, lineHeight: 38, fontWeight: '600', letterSpacing: -0.8, marginBottom: 28 },
  setupFields: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 20, paddingHorizontal: 20, paddingVertical: 20, minHeight: 88 },
  fieldContent: { flex: 1, gap: 6 },
  fieldLabel: { fontSize: 13, lineHeight: 18 },
  fieldValue: { fontSize: 17, lineHeight: 24, fontWeight: '500', letterSpacing: -0.2 },
  fieldDivider: { height: StyleSheet.hairlineWidth, marginHorizontal: 20 },
  customField: { paddingHorizontal: 20, paddingBottom: 20 },
  customInput: { minHeight: 52, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontSize: 16 },
  bottomAction: { paddingHorizontal: 24, paddingTop: 12 },
  startBtn: { minHeight: 56, borderRadius: 18, paddingVertical: 16, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  buttonText: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  driverBottomSheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 24, paddingTop: 24, gap: 20, shadowColor: '#101820', shadowOffset: { width: 0, height: -3 }, shadowOpacity: 0.07, shadowRadius: 12, elevation: 12 },
  sheetInfoRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  routeMark: { width: 4, height: 38, borderRadius: 2 },
  routeInfo: { flex: 1, gap: 4 },
  activeRouteTitle: { fontSize: 20, lineHeight: 26, fontWeight: '600', letterSpacing: -0.5 },
  activeBusSubtitle: { fontSize: 14, lineHeight: 20 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  locationText: { fontSize: 14, lineHeight: 20, flex: 1 },
  stopBtn: { minHeight: 50, borderRadius: 16, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, gap: 10 },
});
