import React, { useRef, useState, useEffect } from 'react';
import { View, Text, StyleSheet, Platform, TouchableOpacity, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';

export interface MapStop {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
}

export interface LiveShuttleLocation {
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  busNumber?: string;
}

interface CampusMapViewProps {
  stops?: MapStop[];
  liveShuttle?: LiveShuttleLocation | null;
  selectedRouteName?: string;
}

let MapViewComponent: any = View;
let MarkerComponent: any = View;
let CalloutComponent: any = View;
let AnimatedMarkerComponent: any = View;
let AnimatedRegionComponent: any = null;

if (Platform.OS !== 'web') {
  try {
    const Maps = require('react-native-maps');
    MapViewComponent = Maps.default || Maps;
    MarkerComponent = Maps.Marker;
    CalloutComponent = Maps.Callout;
    AnimatedMarkerComponent = Maps.MarkerAnimated || Maps.Marker;
    AnimatedRegionComponent = Maps.AnimatedRegion;
  } catch (e) {
    console.warn('react-native-maps fail load:', e);
  }
}

export const CampusMapView: React.FC<CampusMapViewProps> = ({
  stops = [],
  liveShuttle,
  selectedRouteName = 'Main Campus Ring',
}) => {
  const mapRef = useRef<any>(null);
  const shuttleMarkerRef = useRef<any>(null);
  const [isFollowing, setIsFollowing] = useState<boolean>(false);
  const [initialCoords, setInitialCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const shuttleAnimatedRegion = useRef<any>(
    AnimatedRegionComponent
      ? new AnimatedRegionComponent({
          latitude: liveShuttle ? Number(liveShuttle.latitude) : 39.8683,
          longitude: liveShuttle ? Number(liveShuttle.longitude) : 32.7487,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        })
      : null
  ).current;

  useEffect(() => {
    if (!liveShuttle) {
      setInitialCoords(null);
    } else if (!initialCoords) {
      setInitialCoords({ latitude: liveShuttle.latitude, longitude: liveShuttle.longitude });
    }
  }, [liveShuttle]);

  const currentRegionRef = useRef({
    latitude: liveShuttle ? liveShuttle.latitude : 39.8683,
    longitude: liveShuttle ? liveShuttle.longitude : 32.7487,
    latitudeDelta: 0.015,
    longitudeDelta: 0.015,
  });

  const lastUpdatedRef = useRef<number>(Date.now());
  const smoothedLatRef = useRef<number | null>(null);
  const smoothedLonRef = useRef<number | null>(null);

  // 1. Smooth 60fps Marker Gliding & Camera Auto-Follow (EMA Filtering + Dynamic Latency-Match)
  useEffect(() => {
    if (!liveShuttle) {
      smoothedLatRef.current = null;
      smoothedLonRef.current = null;
      return;
    }

    const now = Date.now();
    const timeDelta = now - lastUpdatedRef.current;
    lastUpdatedRef.current = now;

    // Exponential Moving Average (EMA) factor: 0.6 (60% current point, 40% history) to filter GPS noise
    const alpha = 0.6;
    let targetLat = liveShuttle.latitude;
    let targetLon = liveShuttle.longitude;

    if (smoothedLatRef.current !== null && smoothedLonRef.current !== null) {
      targetLat = alpha * targetLat + (1 - alpha) * smoothedLatRef.current;
      targetLon = alpha * targetLon + (1 - alpha) * smoothedLonRef.current;
    }

    smoothedLatRef.current = targetLat;
    smoothedLonRef.current = targetLon;

    // Add a 200ms buffer to keep the marker in motion, preventing hard halts between package arrivals
    const animationDuration = timeDelta > 500 && timeDelta < 4000 ? timeDelta + 200 : 1800;

    const nextLat = Number(targetLat);
    const nextLon = Number(targetLon);

    // A. Animate Marker
    if (shuttleAnimatedRegion && typeof shuttleAnimatedRegion.timing === 'function') {
      shuttleAnimatedRegion.timing({
        latitude: nextLat,
        longitude: nextLon,
        duration: animationDuration,
        easing: Easing.linear,
        useNativeDriver: false,
      }).start();
    } else if (shuttleMarkerRef.current && typeof shuttleMarkerRef.current.animateMarkerToCoordinate === 'function') {
      shuttleMarkerRef.current.animateMarkerToCoordinate(
        { latitude: nextLat, longitude: nextLon },
        animationDuration
      );
    }

    // B. Animate Camera (Auto-Follow matches smoothed coords and animation duration exactly!)
    if (isFollowing && mapRef.current) {
      const curDeltaLat = currentRegionRef.current.latitudeDelta || 0.005;
      const curDeltaLon = currentRegionRef.current.longitudeDelta || 0.005;
      const autoFollowRegion = {
        latitude: nextLat,
        longitude: nextLon,
        latitudeDelta: curDeltaLat,
        longitudeDelta: curDeltaLon,
      };
      currentRegionRef.current = autoFollowRegion;
      mapRef.current.animateToRegion(autoFollowRegion, animationDuration);
    }
  }, [liveShuttle?.latitude, liveShuttle?.longitude, isFollowing]);

  const handleZoomIn = () => {
    const cur = currentRegionRef.current;
    const newDeltaLat = Math.max(0.0001, cur.latitudeDelta * 0.4);
    const newDeltaLon = Math.max(0.0001, cur.longitudeDelta * 0.4);
    const newRegion = {
      latitude: cur.latitude,
      longitude: cur.longitude,
      latitudeDelta: newDeltaLat,
      longitudeDelta: newDeltaLon,
    };
    currentRegionRef.current = newRegion;
    if (mapRef.current) {
      mapRef.current.animateToRegion(newRegion, 250);
    }
  };

  const handleZoomOut = () => {
    const cur = currentRegionRef.current;
    const newDeltaLat = Math.min(0.08, cur.latitudeDelta * 2.2);
    const newDeltaLon = Math.min(0.08, cur.longitudeDelta * 2.2);
    const newRegion = {
      latitude: cur.latitude,
      longitude: cur.longitude,
      latitudeDelta: newDeltaLat,
      longitudeDelta: newDeltaLon,
    };
    currentRegionRef.current = newRegion;
    if (mapRef.current) {
      mapRef.current.animateToRegion(newRegion, 250);
    }
  };

  const handleRecenterToggle = () => {
    const nextFollow = !isFollowing;
    setIsFollowing(nextFollow);

    if (nextFollow || liveShuttle) {
      const targetLat = liveShuttle ? liveShuttle.latitude : 39.8683;
      const targetLon = liveShuttle ? liveShuttle.longitude : 32.7487;
      const newRegion = {
        latitude: targetLat,
        longitude: targetLon,
        latitudeDelta: 0.005,
        longitudeDelta: 0.005,
      };
      currentRegionRef.current = newRegion;
      if (mapRef.current) {
        mapRef.current.animateToRegion(newRegion, 350);
      }
    }
  };

  if (Platform.OS === 'web') {
    const appConfig = require('../../app.json');
    const googleMapsApiKey = appConfig?.expo?.android?.config?.googleMaps?.apiKey;
    const mapUrl = `https://www.google.com/maps/embed/v1/view?key=${googleMapsApiKey}&center=39.8683,32.7487&zoom=15`;

    return (
      <View style={styles.container}>
        <iframe
          src={mapUrl}
          style={{ width: '100%', height: '100%', border: 'none' }}
          title="Bilkent Campus Live Map"
        />

        <View style={styles.webInfoBadge}>
          <Ionicons name="location" size={14} color="#38BDF8" style={{ marginRight: 4 }} />
          <Text style={styles.webInfoBadgeText}>
            Bilkent Campus Map
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <MapViewComponent
        ref={mapRef}
        style={styles.map}
        initialRegion={currentRegionRef.current}
        onPanDrag={() => {
          if (isFollowing) setIsFollowing(false);
        }}
        onRegionChangeComplete={(region: any, details: any) => {
          currentRegionRef.current = region;
          if (details && details.isGesture && isFollowing) {
            setIsFollowing(false);
          }
        }}
        showsUserLocation={false}
        showsCompass={false}
        showsBuildings={true}
        showsScale={false}
      >



        {/* Active Bus Shuttle Marker */}
        {liveShuttle && (
          <AnimatedMarkerComponent
            ref={shuttleMarkerRef}
            coordinate={shuttleAnimatedRegion || initialCoords || { latitude: liveShuttle.latitude, longitude: liveShuttle.longitude }}
            title={`Active Shuttle (${liveShuttle.busNumber || 'Bus #101'})`}
            description={selectedRouteName}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={999}
          >
            <View style={styles.shuttleMarkerBg}>
              <Ionicons name="bus" size={16} color="#FFFFFF" />
            </View>
            <CalloutComponent>
              <View style={styles.calloutBox}>
                <Text style={styles.calloutTitle}>{liveShuttle.busNumber || 'Shuttle Bus'}</Text>
                <Text style={styles.calloutSub}>
                  {selectedRouteName} • {liveShuttle.speed ? `${Math.round(liveShuttle.speed * 3.6)} km/h` : 'Moving'}
                </Text>
              </View>
            </CalloutComponent>
          </AnimatedMarkerComponent>
        )}
      </MapViewComponent>

      {/* Floating Zoom & Recenter Controls */}
      <View style={styles.controlsContainer}>
        <TouchableOpacity style={styles.controlBtn} onPress={handleZoomIn} activeOpacity={0.8}>
          <Ionicons name="add" size={20} color="#0F172A" />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.controlBtn} onPress={handleZoomOut} activeOpacity={0.8}>
          <Ionicons name="remove" size={20} color="#0F172A" />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity
          style={[styles.controlBtn, isFollowing && styles.controlBtnActive]}
          onPress={handleRecenterToggle}
          activeOpacity={0.8}
        >
          <Ionicons name="locate" size={18} color={isFollowing ? '#FFFFFF' : '#2563EB'} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 360,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#E2E8F0',
    position: 'relative',
  },
  map: {
    width: '100%',
    height: '100%',
  },
  stopMarkerBg: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  shuttleMarkerBg: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  calloutBox: {
    padding: 6,
    minWidth: 140,
  },
  calloutTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  calloutSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  controlsContainer: {
    position: 'absolute',
    bottom: 16,
    right: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  controlBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  controlBtnActive: {
    backgroundColor: '#2563EB',
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 8,
  },
  webInfoBadge: {
    position: 'absolute',
    top: 14,
    left: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  webInfoBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
