import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export interface CampusStop {
  id: string;
  name: string;
  timeEta: string;
  status: 'Passed' | 'Next Stop' | 'Scheduled';
}

interface StopTimelineListProps {
  stops: CampusStop[];
  routeName: string;
}

export const StopTimelineList: React.FC<StopTimelineListProps> = ({ stops, routeName }) => {
  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Route Sequence & Stops</Text>
        <Text style={styles.subTitle}>{routeName}</Text>
      </View>

      <View style={styles.stopsList}>
        {stops.map((stop, index) => {
          const isNext = stop.status === 'Next Stop';
          const isPassed = stop.status === 'Passed';
          return (
            <View key={stop.id} style={[styles.stopRow, isNext && styles.stopRowNext]}>
              {/* Timeline Indicator */}
              <View style={styles.timelineCol}>
                <View
                  style={[
                    styles.dot,
                    isNext && styles.dotNext,
                    isPassed && styles.dotPassed,
                  ]}
                />
                {index < stops.length - 1 && (
                  <View style={[styles.line, isPassed && styles.linePassed]} />
                )}
              </View>

              {/* Stop Info */}
              <View style={styles.infoCol}>
                <Text style={[styles.stopName, isNext && styles.stopNameNext]}>
                  {stop.name}
                </Text>
                <Text style={styles.stopStatus}>
                  {stop.status} • {stop.timeEta}
                </Text>
              </View>

              {/* Status Badge */}
              <View
                style={[
                  styles.badge,
                  isNext && styles.badgeNext,
                  isPassed && styles.badgePassed,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    isNext && styles.badgeTextNext,
                    isPassed && styles.badgeTextPassed,
                  ]}
                >
                  {stop.status}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '800',
  },
  subTitle: {
    color: '#2563EB',
    fontSize: 12,
    fontWeight: '700',
  },
  stopsList: {
    gap: 10,
  },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.02,
    shadowRadius: 6,
    elevation: 1,
  },
  stopRowNext: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  timelineCol: {
    alignItems: 'center',
    marginRight: 14,
    width: 16,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#94A3B8',
  },
  dotNext: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#2563EB',
  },
  dotPassed: {
    backgroundColor: '#CBD5E1',
  },
  line: {
    width: 2,
    height: 22,
    backgroundColor: '#E2E8F0',
    marginTop: 4,
  },
  linePassed: {
    backgroundColor: '#CBD5E1',
  },
  infoCol: {
    flex: 1,
  },
  stopName: {
    color: '#0F172A',
    fontSize: 14,
    fontWeight: '700',
  },
  stopNameNext: {
    color: '#1E40AF',
    fontWeight: '800',
  },
  stopStatus: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 2,
  },
  badge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  badgeNext: {
    backgroundColor: '#2563EB',
  },
  badgePassed: {
    backgroundColor: '#E2E8F0',
  },
  badgeText: {
    color: '#475569',
    fontSize: 11,
    fontWeight: '700',
  },
  badgeTextNext: {
    color: '#FFFFFF',
  },
  badgeTextPassed: {
    color: '#94A3B8',
  },
});
