import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';

interface QuickActionGridProps {
  onMapPress?: () => void;
  onSchedulePress?: () => void;
  onAlertsPress?: () => void;
}

export const QuickActionGrid: React.FC<QuickActionGridProps> = ({
  onMapPress,
  onSchedulePress,
  onAlertsPress,
}) => {
  return (
    <View style={styles.quickGrid}>
      <TouchableOpacity style={styles.quickCard} onPress={onMapPress}>
        <View style={[styles.quickIconBg, { backgroundColor: '#EFF6FF' }]}>
          <Text style={styles.quickIcon}>🗺️</Text>
        </View>
        <Text style={styles.quickLabel}>Live Map</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.quickCard} onPress={onSchedulePress}>
        <View style={[styles.quickIconBg, { backgroundColor: '#FEF3C7' }]}>
          <Text style={styles.quickIcon}>⏱️</Text>
        </View>
        <Text style={styles.quickLabel}>Schedule</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.quickCard} onPress={onAlertsPress}>
        <View style={[styles.quickIconBg, { backgroundColor: '#F3E8FF' }]}>
          <Text style={styles.quickIcon}>🔔</Text>
        </View>
        <Text style={styles.quickLabel}>Alerts</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  quickGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  quickCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  quickIconBg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  quickIcon: {
    fontSize: 20,
  },
  quickLabel: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
});
