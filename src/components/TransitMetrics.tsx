import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

export const isMeasuredSpeed = (speed: number | null | undefined): speed is number =>
  typeof speed === 'number' && Number.isFinite(speed) && speed >= 0;

interface TransitMetricsProps {
  eta?: string | null;
  speedKmh?: number | null;
}

export function TransitMetrics({ eta, speedKmh }: TransitMetricsProps) {
  const { colors } = useTheme();
  const hasSpeed = isMeasuredSpeed(speedKmh);
  if (!eta && !hasSpeed) return null;

  return (
    <View style={styles.column}>
      {!!eta && <Text style={[styles.eta, { color: colors.primary }]}>{eta}</Text>}
      {hasSpeed && <Text style={[styles.speed, { color: colors.subtext }]}>{Math.round(speedKmh)} km/h</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { flexShrink: 0, alignItems: 'flex-end', gap: 6 },
  eta: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  speed: { fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'] },
});
