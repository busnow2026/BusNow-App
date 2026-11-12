import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

export interface CampusStop {
  id: string;
  name: string;
  timeEta: string;
  status: 'Passed' | 'Next Stop' | 'Scheduled';
  latitude?: number;
  longitude?: number;
}

interface StopTimelineListProps {
  stops: CampusStop[];
  routeName: string;
  selectedStopId?: string | null;
  onSelectStop?: (id: string) => void;
}

export function StopTimelineList({ stops, routeName, selectedStopId, onSelectStop }: StopTimelineListProps) {
  const { colors } = useTheme();

  if (!stops.length) {
    return (
      <View style={styles.empty}>
        <Ionicons name="location-outline" size={24} color={colors.subtext} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>Stops unavailable</Text>
        <Text style={[styles.emptyDescription, { color: colors.subtext }]}>Stops for {routeName} are currently unavailable.</Text>
      </View>
    );
  }

  return (
    <View>
      {stops.map((stop, index) => {
        const selected = stop.id === selectedStopId;
        return (
          <Pressable
            key={stop.id}
            disabled={!onSelectStop}
            accessibilityRole={onSelectStop ? 'button' : undefined}
            accessibilityState={{ selected }}
            accessibilityLabel={`${stop.name}${selected ? ', selected stop' : ''}`}
            onPress={() => onSelectStop?.(stop.id)}
            style={({ pressed }) => [styles.row, { backgroundColor: selected || pressed ? colors.iconBgDefault : 'transparent' }]}
          >
            <View style={styles.timeline}>
              {index > 0 && <View style={[styles.line, styles.lineTop, { backgroundColor: colors.borderStrong }]} />}
              <View style={[styles.dot, { backgroundColor: colors.card, borderColor: selected ? colors.primary : colors.borderStrong }, selected && styles.dotSelected]} />
              {index < stops.length - 1 && <View style={[styles.line, styles.lineBottom, { backgroundColor: colors.borderStrong }]} />}
            </View>
            <View style={styles.info}>
              <Text style={[styles.name, { color: colors.text, fontWeight: selected ? '600' : '400' }]}>{stop.name}</Text>
              {selected && <Text style={[styles.selectedLabel, { color: colors.subtext }]}>Selected stop</Text>}
            </View>
            {selected && <Ionicons name="checkmark" size={19} color={colors.primary} style={styles.check} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64, borderRadius: 10, paddingRight: 12 },
  timeline: { width: 44, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', width: 1.5, left: 21.25 },
  lineTop: { top: 0, bottom: '50%' },
  lineBottom: { top: '50%', bottom: 0 },
  dot: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, zIndex: 1 },
  dotSelected: { width: 13, height: 13, borderRadius: 7, borderWidth: 3 },
  info: { flex: 1, paddingVertical: 18, gap: 4 },
  name: { fontSize: 15, lineHeight: 21 },
  selectedLabel: { fontSize: 13, lineHeight: 18 },
  check: { marginLeft: 12 },
  empty: { paddingVertical: 32, alignItems: 'center', gap: 12 },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  emptyDescription: { fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
