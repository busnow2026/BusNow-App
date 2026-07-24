import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

interface RouteHeroCardProps {
  routeName: string;
  busNumber: string;
  eta: string;
  nextStop: string;
  liveSpeed?: number;
  isLive: boolean;
}

export const RouteHeroCard: React.FC<RouteHeroCardProps> = ({
  routeName,
  busNumber,
  eta,
  nextStop,
  liveSpeed,
  isLive,
}) => {
  return (
    <View style={styles.heroCard}>
      <View style={styles.heroHeader}>
        <Text style={styles.routeNameText}>{routeName}</Text>
        <View style={styles.heroBadge}>
          <Text style={styles.heroBadgeText}>{busNumber}</Text>
        </View>
      </View>

      <View style={styles.etaContainer}>
        <Text style={styles.heroValue}>{eta}</Text>
        <Text style={styles.etaLabel}>ESTIMATED ARRIVAL</Text>
      </View>

      <Text style={styles.heroNextStop}>Next Stop: {nextStop}</Text>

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
    backgroundColor: '#2563EB',
    borderRadius: 24,
    padding: 22,
    shadowColor: '#2563EB',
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
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  heroNextStop: {
    color: '#DBEAFE',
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
    backgroundColor: '#4ADE80',
  },
  pulseStandby: {
    backgroundColor: '#FBBF24',
  },
  heroFooterText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
