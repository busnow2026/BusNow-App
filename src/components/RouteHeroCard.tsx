import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

interface RouteHeroCardProps {
  routeName: string;
  busNumber: string;
  eta: string;
  nextStop: string;
  liveSpeed?: number;
  isLive: boolean;
  compact?: boolean;
}

export const RouteHeroCard: React.FC<RouteHeroCardProps> = ({
  routeName,
  busNumber,
  eta,
  nextStop,
  liveSpeed,
  isLive,
  compact = false,
}) => {
  const { colors, isDark } = useTheme();

  if (compact) {
    return (
      <View style={[styles.compactCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.compactLeft}>
          <View style={[styles.pulseDot, !isLive && styles.pulseStandby]} />
          <Text style={[styles.compactBusText, { color: colors.text }]}>{busNumber}</Text>
          {isLive && liveSpeed !== undefined && (
            <Text style={[styles.compactSpeedText, { color: colors.subtext }]}>• {liveSpeed} km/h</Text>
          )}
        </View>
        <View style={styles.compactRight}>
          <Text style={[styles.compactEtaText, { color: colors.primary }]}>{eta}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.heroCard, { backgroundColor: colors.primaryButton, shadowColor: colors.primaryButton }]}>
      <View style={styles.heroHeader}>
        <Text style={styles.routeNameText}>{routeName}</Text>
        <View style={styles.heroBadge}>
          <Text style={styles.heroBadgeText}>{busNumber}</Text>
        </View>
      </View>

      <View style={styles.etaContainer}>
        <Text style={styles.heroValue}>{eta}</Text>
        <Text style={[styles.etaLabel, { color: isDark ? 'rgba(255, 255, 255, 0.7)' : '#93C5FD' }]}>ESTIMATED ARRIVAL</Text>
      </View>

      <Text style={[styles.heroNextStop, { color: isDark ? 'rgba(255, 255, 255, 0.85)' : '#DBEAFE' }]}>Next Stop: {nextStop}</Text>

      <View style={styles.heroFooter}>
        <View style={[styles.pulseDot, !isLive && styles.pulseStandby]} />
        <Text style={styles.heroFooterText}>
          {isLive && liveSpeed !== undefined
            ? `Live Broadcast (${liveSpeed} km/h)`
            : 'Waiting for Shuttle GPS Signal'}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: 24,
    padding: 22,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 6,
  },
  heroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  routeNameText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
  },
  heroBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  heroBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  etaContainer: {
    marginVertical: 4,
  },
  heroValue: {
    color: '#FFFFFF',
    fontSize: 38,
    fontWeight: '900',
  },
  etaLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  heroNextStop: {
    fontSize: 14,
    lineHeight: 18,
    marginTop: 6,
    marginBottom: 16,
    fontWeight: '500',
  },
  heroFooter: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.15)',
    paddingTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  pulseStandby: {
    backgroundColor: '#F59E0B',
  },
  heroFooterText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  // Compact Floating Card Styles
  compactCard: {
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    shadowColor: '#090D1A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 4,
  },
  compactLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  compactBusText: {
    fontSize: 14,
    fontWeight: '800',
  },
  compactSpeedText: {
    fontSize: 12,
    fontWeight: '600',
  },
  compactRight: {
    alignItems: 'flex-end',
  },
  compactEtaText: {
    fontSize: 18,
    fontWeight: '900',
  },
});
