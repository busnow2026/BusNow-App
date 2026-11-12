import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { CampusStop, StopTimelineList } from './StopTimelineList';
import { LiveShuttleLocation } from './CampusMapView';
import { isMeasuredSpeed, TransitMetrics } from './TransitMetrics';

interface TransitBottomSheetProps {
  routeName: string;
  busNumber: string;
  activeBuses?: LiveShuttleLocation[];
  selectedBusId?: string | null;
  onSelectBus?: (busId: string) => void;
  selectedStopId?: string | null;
  onSelectStop?: (stopId: string) => void;
  statusText: string;
  isLive: boolean;
  eta?: string | null;
  speedKmh?: number | null;
  stops: CampusStop[];
  stopsLoading?: boolean;
  bottomInset: number;
  onHeightChange?: (height: number) => void;
}

type Snap = 'peek' | 'half' | 'full';

export function TransitBottomSheet({
  routeName, busNumber, activeBuses = [], selectedBusId, onSelectBus,
  selectedStopId, onSelectStop, statusText, isLive, stops, stopsLoading = false,
  bottomInset, onHeightChange, eta, speedKmh,
}: TransitBottomSheetProps) {
  const { colors } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  const [currentSnap, setCurrentSnap] = useState<Snap>('peek');
  const hasBus = isLive || activeBuses.length > 0;
  const headerHeight = (hasBus ? 80 : 56) + Math.max(0, fontScale - 1) * 80;
  const snapPeek = headerHeight + Math.max(bottomInset, 16);
  const snapHalf = Math.max(snapPeek + 100, Math.round(height * 0.44));
  const snapFull = Math.max(snapHalf, Math.round(height * 0.84));
  const animatedHeight = useRef(new Animated.Value(snapPeek)).current;
  const currentHeight = useRef(snapPeek);
  const dragStart = useRef(snapPeek);
  const currentSnapRef = useRef<Snap>('peek');
  const nextStop = stops.find((stop) => stop.status === 'Next Stop') || stops[0];
  const heading = hasBus ? busNumber : 'No buses on route';
  const subtitle = hasBus ? nextStop ? `Next stop: ${nextStop.name}` : 'Next stop unavailable' : '';
  const metricDescription = isLive ? `${eta ? ` ETA: ${eta}.` : ''}${isMeasuredSpeed(speedKmh) ? ` Speed: ${Math.round(speedKmh)} kilometres per hour.` : ''}` : '';
  const toggleSheet = () => animateTo(currentSnapRef.current === 'peek' ? 'half' : currentSnapRef.current === 'half' ? 'full' : 'peek');

  useEffect(() => {
    const id = animatedHeight.addListener(({ value }) => { currentHeight.current = value; });
    return () => animatedHeight.removeListener(id);
  }, [animatedHeight]);

  const animateTo = useCallback((snap: Snap) => {
    const target = snap === 'peek' ? snapPeek : snap === 'half' ? snapHalf : snapFull;
    currentSnapRef.current = snap;
    setCurrentSnap(snap);
    onHeightChange?.(target);
    Animated.spring(animatedHeight, { toValue: target, tension: 65, friction: 14, useNativeDriver: false }).start();
  }, [animatedHeight, snapPeek, snapHalf, snapFull, onHeightChange]);

  useEffect(() => { animateTo(currentSnapRef.current); }, [animateTo]);

  const snapToNearest = useCallback(() => {
    const points: [Snap, number][] = [['peek', snapPeek], ['half', snapHalf], ['full', snapFull]];
    const closest = points.reduce((a, b) => Math.abs(a[1] - currentHeight.current) < Math.abs(b[1] - currentHeight.current) ? a : b);
    animateTo(closest[0]);
  }, [snapPeek, snapHalf, snapFull, animateTo]);

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 5 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderGrant: () => { animatedHeight.stopAnimation(); dragStart.current = currentHeight.current; },
    onPanResponderMove: (_, gesture) => { animatedHeight.setValue(Math.max(snapPeek, Math.min(snapFull, dragStart.current - gesture.dy))); },
    onPanResponderRelease: (_, gesture) => {
      if (gesture.vy < -0.5) animateTo(currentHeight.current < snapHalf ? 'half' : 'full');
      else if (gesture.vy > 0.5) animateTo(currentHeight.current > snapHalf ? 'half' : 'peek');
      else snapToNearest();
    },
    onPanResponderTerminate: snapToNearest,
  }), [animatedHeight, snapPeek, snapHalf, snapFull, animateTo, snapToNearest]);

  return (
    <Animated.View style={[styles.container, { height: animatedHeight, backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(bottomInset, 16) }]}>
      <View {...panResponder.panHandlers}>
        <Pressable
          style={[styles.header, { height: headerHeight }]}
          onPress={toggleSheet}
          accessibilityRole="button"
          accessibilityLabel={`${routeName}. ${heading}.${subtitle ? ` ${subtitle}.` : ''} ${statusText}.${metricDescription} ${currentSnap === 'full' ? 'Collapse stops' : 'Expand stops'}`}
          accessibilityState={{ expanded: currentSnap !== 'peek' }}
          aria-expanded={currentSnap !== 'peek'}
          accessibilityActions={[{ name: 'expand', label: 'Show stops' }, { name: 'collapse', label: 'Collapse stops' }]}
          onAccessibilityAction={(event) => animateTo(event.nativeEvent.actionName === 'expand' ? 'half' : 'peek')}
        >
          <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
          <View style={styles.summaryRow}>
            <View style={styles.summaryText}>
              <View style={styles.headingRow}>
                <View style={[styles.statusDot, { backgroundColor: isLive ? colors.success : colors.borderStrong }]} />
                <Text style={[styles.busTitle, { color: colors.text }]} numberOfLines={1}>{heading}</Text>
              </View>
              {!!subtitle && <Text style={[styles.subtitle, { color: colors.subtext }]} numberOfLines={1}>{subtitle}</Text>}
            </View>
            {isLive ? <TransitMetrics eta={eta} speedKmh={speedKmh} /> : <Ionicons name={currentSnap === 'full' ? 'chevron-down' : 'chevron-up'} size={18} color={colors.subtext} />}
          </View>
        </Pressable>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false} nestedScrollEnabled>
        {activeBuses.length > 1 && (
          <View style={[styles.fleet, { borderBottomColor: colors.divider }]}>
            <Text style={[styles.sectionLabel, { color: colors.subtext }]}>Buses on route</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.busOptions}>
              {activeBuses.map((bus) => {
                const selected = bus.id === selectedBusId;
                return (
                  <Pressable
                    key={bus.id || bus.busNumber}
                    onPress={() => onSelectBus?.(bus.id || bus.busNumber || '')}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[styles.busOption, { backgroundColor: selected ? colors.iconBgDefault : 'transparent', borderColor: selected ? colors.borderStrong : colors.border }]}
                  >
                    <Text style={[styles.busText, { color: colors.text }]}>{bus.busNumber || 'Bus'}</Text>
                    {selected && <Ionicons name="checkmark" size={16} color={colors.primary} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}
        <View style={styles.sectionHeader}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>Stops</Text>
          <Text style={[styles.sectionLabel, { color: colors.subtext }]}>{stopsLoading ? 'Updating…' : `${stops.length} stops`}</Text>
        </View>
        <StopTimelineList stops={stops} routeName={routeName} selectedStopId={selectedStopId} onSelectStop={(id) => { onSelectStop?.(id); animateTo('peek'); }} />
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth, shadowColor: '#101820', shadowOffset: { width: 0, height: -3 }, shadowOpacity: 0.07, shadowRadius: 12, elevation: 12, zIndex: 900, overflow: 'hidden' },
  header: { paddingHorizontal: 24, paddingBottom: 10 },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, marginTop: 8, marginBottom: 10 },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  summaryText: { flex: 1, minWidth: 0, gap: 6 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  busTitle: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.3 },
  subtitle: { fontSize: 13, lineHeight: 19 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  body: { flex: 1 },
  bodyContent: { paddingHorizontal: 20, paddingBottom: 24 },
  fleet: { paddingBottom: 20, marginBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionLabel: { fontSize: 13, lineHeight: 18 },
  busOptions: { gap: 8, paddingTop: 12 },
  busOption: { minHeight: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: 1 },
  busText: { fontSize: 14, fontWeight: '500' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingBottom: 12, gap: 12 },
  sectionTitle: { fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
});
