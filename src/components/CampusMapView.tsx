import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Easing, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

export interface MapStop {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
}

export interface LiveShuttleLocation {
  id?: string;
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  busNumber?: string;
  routeId?: string;
  lastUpdated?: number;
}

export interface CampusMapViewProps {
  stops?: MapStop[];
  routeCoordinates?: Array<{ latitude: number; longitude: number }>;
  routeColor?: string;
  liveShuttle?: LiveShuttleLocation | null;
  liveShuttles?: LiveShuttleLocation[];
  selectedBusId?: string | null;
  selectedStopId?: string | null;
  onSelectStop?: (stopId: string) => void;
  controlsVisible?: boolean;
  onSelectBus?: (busId: string) => void;
  selectedRouteName?: string;
  selectedRouteId?: string | null;
  fullScreen?: boolean;
  showsUserLocation?: boolean;
  controlsBottomOffset?: number;
}

let MapViewComponent: any = View;
let MarkerComponent: any = View;
let CalloutComponent: any = View;
let AnimatedMarkerComponent: any = View;
let AnimatedRegionComponent: any = null;
let PolylineComponent: any = View;

if (Platform.OS !== 'web') {
  try {
    const Maps = require('react-native-maps');
    MapViewComponent = Maps.default || Maps;
    MarkerComponent = Maps.Marker;
    CalloutComponent = Maps.Callout;
    AnimatedMarkerComponent = Maps.MarkerAnimated || Maps.Marker;
    AnimatedRegionComponent = Maps.AnimatedRegion;
    PolylineComponent = Maps.Polyline;
  } catch (e) {
    console.warn('react-native-maps fail load:', e);
  }
}

interface AnimatedBusMarkerProps {
  shuttle: LiveShuttleLocation;
  isSelected: boolean;
  selectedRouteName: string;
  onSelectBus?: (id: string) => void;
  busLabel: string;
}

const AnimatedBusMarker: React.FC<AnimatedBusMarkerProps> = ({
  shuttle,
  isSelected,
  selectedRouteName,
  onSelectBus,
  busLabel,
}) => {
  const markerRef = useRef<any>(null);
  const animatedRegion = useRef<any>(
    AnimatedRegionComponent
      ? new AnimatedRegionComponent({
          latitude: Number(shuttle.latitude) || 39.8683,
          longitude: Number(shuttle.longitude) || 32.7487,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        })
      : null
  ).current;

  const lastUpdatedRef = useRef<number>(Date.now());
  const smoothedLatRef = useRef<number | null>(null);
  const smoothedLonRef = useRef<number | null>(null);

  useEffect(() => {
    const now = Date.now();
    const timeDelta = now - lastUpdatedRef.current;
    lastUpdatedRef.current = now;

    const alpha = 0.6;
    let targetLat = Number(shuttle.latitude);
    let targetLon = Number(shuttle.longitude);

    if (smoothedLatRef.current !== null && smoothedLonRef.current !== null) {
      targetLat = alpha * targetLat + (1 - alpha) * smoothedLatRef.current;
      targetLon = alpha * targetLon + (1 - alpha) * smoothedLonRef.current;
    }

    smoothedLatRef.current = targetLat;
    smoothedLonRef.current = targetLon;

    const animationDuration = timeDelta > 500 && timeDelta < 4000 ? timeDelta + 200 : 1800;

    const nextLat = Number(targetLat);
    const nextLon = Number(targetLon);

    if (animatedRegion && typeof animatedRegion.timing === 'function') {
      animatedRegion.timing({
        latitude: nextLat,
        longitude: nextLon,
        duration: animationDuration,
        easing: Easing.linear,
        useNativeDriver: false,
      }).start();
    } else if (markerRef.current && typeof markerRef.current.animateMarkerToCoordinate === 'function') {
      markerRef.current.animateMarkerToCoordinate(
        { latitude: nextLat, longitude: nextLon },
        animationDuration
      );
    }
  }, [shuttle.latitude, shuttle.longitude]);

  return (
    <AnimatedMarkerComponent
      ref={markerRef}
      coordinate={animatedRegion || { latitude: Number(shuttle.latitude), longitude: Number(shuttle.longitude) }}
      title={busLabel}
      description={selectedRouteName}
      anchor={{ x: 0.5, y: 0.5 }}
      zIndex={isSelected ? 999 : 850}
      onPress={() => {
        if (shuttle.id && onSelectBus) {
          onSelectBus(shuttle.id);
        }
      }}
    >
      <View style={styles.shuttleHitArea}>
        <View
          style={[
            styles.shuttleMarkerBg,
            isSelected && styles.shuttleMarkerBgSelected,
          ]}
        >
          <Ionicons name="bus" size={isSelected ? 18 : 16} color="#FFFFFF" />
        </View>
      </View>

      <CalloutComponent>
        <View style={styles.calloutBox}>
          <Text style={styles.calloutTitle}>{busLabel}</Text>
          <Text style={styles.calloutSub}>
            {selectedRouteName}
          </Text>
        </View>
      </CalloutComponent>
    </AnimatedMarkerComponent>
  );
};

export const CampusMapView: React.FC<CampusMapViewProps> = ({
  stops = [],
  routeCoordinates,
  routeColor,
  liveShuttle,
  liveShuttles,
  selectedBusId,
  selectedStopId,
  onSelectStop,
  controlsVisible = true,
  onSelectBus,
  selectedRouteName = 'Main Campus Ring',
  selectedRouteId,
  fullScreen = false,
  showsUserLocation = true,
  controlsBottomOffset,
}) => {
  const mapRef = useRef<any>(null);
  const shuttleMarkerRef = useRef<any>(null);
  const { colors, isDark } = useTheme();

  const [isMapReady, setIsMapReady] = useState<boolean>(Platform.OS === 'web');
  const [isFollowing, setIsFollowing] = useState<boolean>(false);
  const isFollowingRef = useRef<boolean>(false);
  isFollowingRef.current = isFollowing;
  const lastTargetCoordsRef = useRef<{ lat: number; lon: number; id?: string } | null>(null);
  const [hasLocationPermission, setHasLocationPermission] = useState<boolean>(false);
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);

  // Normalize shuttles list: support both multi-bus liveShuttles and legacy liveShuttle
  const activeShuttlesList: LiveShuttleLocation[] = (liveShuttles && liveShuttles.length > 0)
    ? liveShuttles
    : (liveShuttle ? [liveShuttle] : []);

  const focusedShuttle = activeShuttlesList.find((s) => s.id === selectedBusId)
    || (selectedBusId ? activeShuttlesList.find((s) => s.busNumber === selectedBusId) : null)
    || activeShuttlesList[0]
    || null;

  useEffect(() => {
    const checkPermission = async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status === 'granted') {
          setHasLocationPermission(true);
        } else {
          const { status: askStatus } = await Location.requestForegroundPermissionsAsync();
          setHasLocationPermission(askStatus === 'granted');
        }
      } catch (e) {
        console.log('Error verifying location permissions in map:', e);
      }
    };
    if (Platform.OS !== 'web') {
      checkPermission();
    }
  }, []);

  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const routeCoordinatesRef = useRef(routeCoordinates);
  routeCoordinatesRef.current = routeCoordinates;

  // Robust function to fit map viewport around active stops or route trajectory
  const fitMapToRoute = useCallback((animated = true) => {
    if (!mapRef.current) return;

    let coordsToFit: { latitude: number; longitude: number }[] = [];

    const currentRouteCoords = routeCoordinatesRef.current;
    const currentStops = stopsRef.current;

    if (currentRouteCoords && currentRouteCoords.length > 1) {
      coordsToFit = currentRouteCoords;
    } else if (currentStops && currentStops.length > 0) {
      coordsToFit = currentStops
        .filter((s) => typeof s.latitude === 'number' && typeof s.longitude === 'number')
        .map((s) => ({ latitude: s.latitude, longitude: s.longitude }));
    }

    if (coordsToFit.length === 0) return;

    if (coordsToFit.length === 1) {
      mapRef.current.animateToRegion({
        latitude: coordsToFit[0].latitude,
        longitude: coordsToFit[0].longitude,
        latitudeDelta: 0.015,
        longitudeDelta: 0.015,
      }, animated ? 350 : 0);
    } else if (typeof mapRef.current.fitToCoordinates === 'function') {
      mapRef.current.fitToCoordinates(coordsToFit, {
        edgePadding: { top: 110, right: 50, bottom: 220, left: 50 },
        animated,
      });
    }
  }, []);

  // Track stops by their unique IDs and coordinates, so route switching from
  // one 7-stop route (e.g. Tunus) to another 7-stop route (Main) reliably triggers refit!
  const stopsCoordKey = (stops || [])
    .map((s) => `${s.id}:${s.latitude?.toFixed(4)},${s.longitude?.toFixed(4)}`)
    .join('|');
  const routeCoordsKey = (routeCoordinates || [])
    .map((c) => `${c.latitude?.toFixed(4)},${c.longitude?.toFixed(4)}`)
    .join('|');

  const currentRouteSignature = `${selectedRouteId || selectedRouteName || ''}:${stopsCoordKey}:${routeCoordsKey}`;
  const lastRouteSignatureRef = useRef<string>('');

  useEffect(() => {
    if (!mapRef.current || !isMapReady) return;

    // Only refit and reset follow state if the actual route or its stops changed!
    if (lastRouteSignatureRef.current === currentRouteSignature) {
      return;
    }
    lastRouteSignatureRef.current = currentRouteSignature;

    setIsFollowing(false);

    const timer = setTimeout(() => {
      fitMapToRoute(true);
    }, 60);

    return () => clearTimeout(timer);
  }, [currentRouteSignature, isMapReady, fitMapToRoute]);

  const currentRegionRef = useRef({
    latitude: focusedShuttle ? focusedShuttle.latitude : 39.8683,
    longitude: focusedShuttle ? focusedShuttle.longitude : 32.7487,
    latitudeDelta: 0.015,
    longitudeDelta: 0.015,
  });

  const lastUpdatedRef = useRef<number>(Date.now());
  const smoothedLatRef = useRef<number | null>(null);
  const smoothedLonRef = useRef<number | null>(null);

  // Smooth Camera Auto-Follow strictly for the focused shuttle (prevents jumping between multiple buses!)
  useEffect(() => {
    if (!focusedShuttle) {
      smoothedLatRef.current = null;
      smoothedLonRef.current = null;
      lastTargetCoordsRef.current = null;
      return;
    }

    const targetLat = focusedShuttle.latitude;
    const targetLon = focusedShuttle.longitude;
    const targetId = focusedShuttle.id;

    // Check if the shuttle has actually moved since last camera animation
    const coordsChanged =
      !lastTargetCoordsRef.current ||
      lastTargetCoordsRef.current.lat !== targetLat ||
      lastTargetCoordsRef.current.lon !== targetLon ||
      lastTargetCoordsRef.current.id !== targetId;

    lastTargetCoordsRef.current = { lat: targetLat, lon: targetLon, id: targetId };

    const now = Date.now();
    const timeDelta = now - lastUpdatedRef.current;
    lastUpdatedRef.current = now;

    const alpha = 0.6;
    let targetSmoothedLat = targetLat;
    let targetSmoothedLon = targetLon;

    if (smoothedLatRef.current !== null && smoothedLonRef.current !== null) {
      targetSmoothedLat = alpha * targetLat + (1 - alpha) * smoothedLatRef.current;
      targetSmoothedLon = alpha * targetLon + (1 - alpha) * smoothedLonRef.current;
    }

    smoothedLatRef.current = targetSmoothedLat;
    smoothedLonRef.current = targetSmoothedLon;

    const animationDuration = timeDelta > 500 && timeDelta < 4000 ? timeDelta + 200 : 1800;

    const nextLat = Number(targetSmoothedLat);
    const nextLon = Number(targetSmoothedLon);

    // Animate Camera only when following focused shuttle and coords changed
    if (isFollowing && coordsChanged && mapRef.current) {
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
  }, [focusedShuttle?.id, focusedShuttle?.latitude, focusedShuttle?.longitude, isFollowing]);

  useEffect(() => {
    if (!selectedStopId || !isMapReady || Platform.OS === 'web') return;
    const stop = stopsRef.current.find((item) => item.id === selectedStopId);
    if (!stop || !mapRef.current) return;
    setIsFollowing(false);
    mapRef.current.animateToRegion({
      latitude: stop.latitude,
      longitude: stop.longitude,
      latitudeDelta: 0.004,
      longitudeDelta: 0.004,
    }, 350);
  }, [selectedStopId, isMapReady]);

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
    if (activeShuttlesList.length > 0) {
      const nextFollow = !isFollowing;
      setIsFollowing(nextFollow);
      if (nextFollow) {
        const target = focusedShuttle || activeShuttlesList[0];
        lastTargetCoordsRef.current = {
          lat: target.latitude,
          lon: target.longitude,
          id: target.id,
        };
        const curDeltaLat = currentRegionRef.current.latitudeDelta || 0.005;
        const curDeltaLon = currentRegionRef.current.longitudeDelta || 0.005;
        const newRegion = {
          latitude: target.latitude,
          longitude: target.longitude,
          latitudeDelta: Math.min(curDeltaLat, 0.006),
          longitudeDelta: Math.min(curDeltaLon, 0.006),
        };
        currentRegionRef.current = newRegion;
        if (mapRef.current) {
          mapRef.current.animateToRegion(newRegion, 400);
        }
      }
    } else {
      setIsFollowing(false);
      fitMapToRoute(true);
    }
  };

  const handleCenterOnUser = async () => {
    if (hasLocationPermission) {
      if (userLocation) {
        const newRegion = {
          latitude: userLocation.latitude,
          longitude: userLocation.longitude,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        };
        currentRegionRef.current = newRegion;
        if (mapRef.current) {
          mapRef.current.animateToRegion(newRegion, 350);
        }
        if (isFollowing) {
          setIsFollowing(false);
        }
      } else {
        try {
          const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          const newRegion = {
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
            latitudeDelta: 0.005,
            longitudeDelta: 0.005,
          };
          currentRegionRef.current = newRegion;
          if (mapRef.current) {
            mapRef.current.animateToRegion(newRegion, 350);
          }
          if (isFollowing) {
            setIsFollowing(false);
          }
        } catch (e) {
          console.log('Error obtaining current location:', e);
        }
      }
    } else {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        setHasLocationPermission(status === 'granted');
      } catch (e) {
        console.log('Error requesting permissions on center click:', e);
      }
    }
  };

  if (Platform.OS === 'web') {
    const coordsJson = JSON.stringify(routeCoordinates || []);
    const stopsJson = JSON.stringify(stops || []);
    const shuttlesJson = JSON.stringify(activeShuttlesList || []);
    const activeRouteColor = routeColor || colors.primary || '#DC2626';

    const leafletHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <style>
          html, body, #map { width: 100%; height: 100%; margin: 0; padding: 0; background: ${isDark ? '#1C1C1E' : '#F8FAFC'}; }
          .leaflet-popup-content-wrapper {
            background: ${isDark ? '#27272A' : '#FFFFFF'};
            color: ${isDark ? '#F4F4F5' : '#090D1A'};
            border-radius: 12px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 13px;
            padding: 4px;
            box-shadow: 0 4px 16px rgba(0,0,0,0.18);
          }
          .leaflet-popup-tip {
            background: ${isDark ? '#27272A' : '#FFFFFF'};
          }
        </style>
      </head>
      <body>
        <div id="map"></div>
        <script>
          const map = L.map('map', { zoomControl: false }).setView([39.8718, 32.7646], 13);
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            maxZoom: 19
          }).addTo(map);

          const coords = ${coordsJson};
          const stops = ${stopsJson};
          const shuttles = ${shuttlesJson};

          if (coords && coords.length > 1) {
            const latlngs = coords.map(c => [c.latitude, c.longitude]);

            // Outer casing line
            L.polyline(latlngs, {
              color: '${activeRouteColor}',
              weight: 8,
              opacity: 0.25,
              lineCap: 'round',
              lineJoin: 'round'
            }).addTo(map);

            // Main trajectory line
            const poly = L.polyline(latlngs, {
              color: '${activeRouteColor}',
              weight: 4.5,
              opacity: 0.95,
              lineCap: 'round',
              lineJoin: 'round'
            }).addTo(map);

            map.fitBounds(poly.getBounds(), { padding: [60, 60] });
          } else if (stops && stops.length > 0) {
            const group = [];
            stops.forEach(s => {
              if (s.latitude && s.longitude) group.push([s.latitude, s.longitude]);
            });
            if (group.length > 0) {
              map.fitBounds(L.latLngBounds(group), { padding: [60, 60] });
            }
          }

          stops.forEach((stop, index) => {
            if (stop.latitude && stop.longitude) {
              const customIcon = L.divIcon({
                className: 'custom-stop-icon',
                html: '<div style="background: ${activeRouteColor}; border: 2.5px solid #FFFFFF; border-radius: 50%; box-sizing: border-box; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; box-shadow: 0 2px 6px rgba(0,0,0,0.22);"><span style="width: 6px; height: 6px; border-radius: 50%; background: #FFFFFF;"></span></div>',
                iconSize: [22, 22],
                iconAnchor: [11, 11]
              });
              L.marker([stop.latitude, stop.longitude], { icon: customIcon })
                .addTo(map)
                .bindPopup('<div style="font-weight: 700; font-size: 13px;">' + (index + 1) + '. ' + stop.name + '</div>');
            }
          });

          // Render Live Shuttles on Web Map
          shuttles.forEach((s) => {
            if (s.latitude && s.longitude) {
              const busIcon = L.divIcon({
                className: 'custom-bus-icon',
                html: '<div style="background: #15803D; color: white; padding: 5px 9px; border-radius: 999px; font-weight: 600; font-size: 11px; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,0.35); border: 2px solid #FFFFFF;">' + (s.busNumber || 'Bus') + '</div>',
                iconSize: [80, 26],
                iconAnchor: [40, 13]
              });
              L.marker([s.latitude, s.longitude], { icon: busIcon })
                .addTo(map)
                .bindPopup('<div style="font-weight: 700; font-size: 13px;">' + (s.busNumber || 'Shuttle') + '</div><div style="font-size: 11px; color: #64748B;">' + (s.speed ? Math.round(s.speed * 3.6) + ' km/h' : 'Active') + '</div>');
            }
          });
        </script>
      </body>
      </html>
    `;

    return (
      <View style={fullScreen ? styles.fullScreenContainer : [styles.container, { borderColor: colors.border, backgroundColor: colors.border }]}>
        <iframe
          srcDoc={leafletHtml}
          style={{
            width: '100%',
            height: '100%',
            border: 'none',
          }}
          title="Bilkent Transit Live Map"
        />

      </View>
    );
  }

  return (
    <View style={fullScreen ? styles.fullScreenContainer : [styles.container, { borderColor: colors.border, backgroundColor: colors.border }]}>
      <MapViewComponent
        ref={mapRef}
        style={styles.map}
        initialRegion={currentRegionRef.current}
        mapType="standard"
        userInterfaceStyle={isDark ? 'dark' : 'light'}
        onMapReady={() => {
          setIsMapReady(true);
        }}
        onPanDrag={() => {
          if (isFollowingRef.current) {
            setIsFollowing(false);
          }
        }}
        onRegionChangeComplete={(region: any) => {
          currentRegionRef.current = region;
        }}
        showsUserLocation={showsUserLocation && hasLocationPermission}
        showsMyLocationButton={false}
        onUserLocationChange={(event: any) => {
          const { coordinate } = event.nativeEvent;
          if (coordinate) {
            setUserLocation(coordinate);
          }
        }}
        showsCompass={false}
        showsBuildings={true}
        showsPointsOfInterests={true}
        showsScale={false}
      >
        {/* Route Trajectory Polyline */}
        {routeCoordinates && routeCoordinates.length > 1 && (
          <>
            {/* Outer subtle glow/casing */}
            <PolylineComponent
              coordinates={routeCoordinates}
              strokeColor={routeColor ? `${routeColor}33` : `${colors.primary}33`}
              strokeWidth={8}
              lineCap="round"
              lineJoin="round"
              zIndex={50}
            />
            {/* Main sharp route line */}
            <PolylineComponent
              coordinates={routeCoordinates}
              strokeColor={routeColor || colors.primary || '#2563EB'}
              strokeWidth={4.5}
              lineCap="round"
              lineJoin="round"
              zIndex={51}
            />
          </>
        )}

        {/* Campus Stops Station Markers */}
        {stops && stops.length > 0 && stops.map((stop) => (
          <MarkerComponent
            key={stop.id}
            coordinate={{ latitude: stop.latitude, longitude: stop.longitude }}
            title={stop.name}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={stop.id === selectedStopId ? 150 : 100}
            onPress={() => onSelectStop?.(stop.id)}
          >
            <View style={styles.stopHitArea}>
              <View style={[styles.stopMarkerBg, { backgroundColor: routeColor || colors.primary }, stop.id === selectedStopId && styles.stopMarkerSelected]}>
                <View style={styles.stopInnerDot} />
              </View>
            </View>
            <CalloutComponent>
              <View style={styles.calloutBox}>
                <Text style={styles.calloutTitle}>{stop.name}</Text>
              </View>
            </CalloutComponent>
          </MarkerComponent>
        ))}

        {/* Active Bus Shuttle Markers (Multi-Bus with smooth 60fps animation & crisp Retina icon) */}
        {activeShuttlesList.map((shuttle, idx) => {
          const isSelected = shuttle.id === focusedShuttle?.id;
          const busLabel = shuttle.busNumber || `Bus #${idx + 1}`;

          return (
            <AnimatedBusMarker
              key={shuttle.id || shuttle.busNumber || `bus-${idx}`}
              shuttle={shuttle}
              isSelected={isSelected}
              selectedRouteName={selectedRouteName}
              onSelectBus={onSelectBus}
              busLabel={busLabel}
            />
          );
        })}
      </MapViewComponent>

      {/* Floating Zoom & Recenter Controls */}
      {controlsVisible && <View style={[
        styles.controlsContainer,
        { backgroundColor: colors.card, borderColor: colors.border },
        controlsBottomOffset !== undefined
          ? { bottom: controlsBottomOffset }
          : (fullScreen && { bottom: 135 })
      ]}>
        <TouchableOpacity style={styles.controlBtn} accessibilityRole="button" accessibilityLabel="Zoom in" onPress={handleZoomIn} activeOpacity={0.8}>
          <Ionicons name="add" size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={[styles.divider, { backgroundColor: colors.divider }]} />

        <TouchableOpacity style={styles.controlBtn} accessibilityRole="button" accessibilityLabel="Zoom out" onPress={handleZoomOut} activeOpacity={0.8}>
          <Ionicons name="remove" size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={[styles.divider, { backgroundColor: colors.divider }]} />

        <TouchableOpacity
          style={[styles.controlBtn, isFollowing && [styles.controlBtnActive, { backgroundColor: colors.iconBgDefault }]]}
          accessibilityRole="button"
          accessibilityLabel={activeShuttlesList.length ? "Follow selected bus" : "Show route"}
          accessibilityState={{ selected: isFollowing }}
          onPress={handleRecenterToggle}
          activeOpacity={0.8}
        >
          <Ionicons name="locate" size={18} color={colors.text} />
        </TouchableOpacity>

        {showsUserLocation && hasLocationPermission && (
          <>
            <View style={[styles.divider, { backgroundColor: colors.divider }]} />

            <TouchableOpacity
              style={styles.controlBtn}
              accessibilityRole="button"
              accessibilityLabel="Show my location"
              onPress={handleCenterOnUser}
              activeOpacity={0.8}
            >
              <Ionicons name="navigate-outline" size={18} color={colors.text} />
            </TouchableOpacity>
          </>
        )}
      </View>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 360,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  fullScreenContainer: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  map: {
    width: '100%',
    height: '100%',
  },
  stopHitArea: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stopMarkerBg: {
    width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF', shadowColor: '#101820', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.22, shadowRadius: 4, elevation: 3,
  },
  stopMarkerSelected: { width: 28, height: 28, borderRadius: 14, borderWidth: 2.5 },
  stopInnerDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
  shuttleHitArea: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  shuttleMarkerBg: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF', shadowColor: '#15803D', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4, elevation: 5,
  },
  shuttleMarkerBgSelected: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#15803D', borderWidth: 2.5 },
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
    borderRadius: 20,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 6,
    borderWidth: 1,
  },
  controlBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
  },
  controlBtnActive: {},
  divider: {
    height: 1,
    marginHorizontal: 8,
  },
});
