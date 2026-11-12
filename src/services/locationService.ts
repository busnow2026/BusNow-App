import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RealtimeChannel } from '@supabase/supabase-js';
import { getTransitChannel, sendTransitBroadcast, subscribeTransitEvents } from './transitRealtime';

export const BACKGROUND_LOCATION_TASK = 'busnow_background_location_broadcast';
const ACTIVE_TRACKING_STORAGE_KEY = '@busnow_active_tracking_context';

export interface TrackingContext {
  shiftId: string;
  routeId: string;
  busNumber: string;
  routeName?: string;
}

// In-memory active tracking context
let currentTrackingContext: TrackingContext | null = null;
let locationSubscription: Location.LocationSubscription | null = null;
let latestLocation: Location.LocationObject | null = null;
let unsubscribeTrackingEvents: (() => void) | null = null;
let isStopping = false;
let trackingVersion = 0;
let stopPromise: Promise<void> | null = null;
let restoringOptions: Promise<void> | null = null;

// Subscribers for in-app UI updates (e.g. Driver screen speedometer)
type LocationCallback = (location: Location.LocationObject) => void;
const uiLocationListeners = new Set<LocationCallback>();

export const addLocationListener = (cb: LocationCallback) => {
  uiLocationListeners.add(cb);
  return () => {
    uiLocationListeners.delete(cb);
  };
};

export const removeLocationListener = (cb: LocationCallback) => {
  uiLocationListeners.delete(cb);
};

// Shared with the passenger screen; neither role removes the other's subscription.
export const getBroadcastChannel = (): RealtimeChannel => getTransitChannel();

function listenForLocationRequests() {
  if (unsubscribeTrackingEvents) return;
  const publishLatest = () => {
    if (currentTrackingContext && latestLocation && !isStopping) sendLocationUpdate(currentTrackingContext, latestLocation);
  };
  unsubscribeTrackingEvents = subscribeTransitEvents((event) => {
    if (event.type === 'request-locations') publishLatest();
  }, (status) => { if (status === 'connected') publishLatest(); });
}

const backgroundOptions = (context: TrackingContext): Location.LocationTaskOptions => ({
  accuracy: Location.Accuracy.BestForNavigation,
  timeInterval: 1500, // Android only; iOS controls its own delivery cadence.
  distanceInterval: 0, // Keep fresh fixes at stops as well as while moving.
  deferredUpdatesInterval: 0,
  deferredUpdatesDistance: 0,
  showsBackgroundLocationIndicator: true,
  pausesUpdatesAutomatically: false,
  activityType: Location.ActivityType.AutomotiveNavigation,
  foregroundService: {
    notificationTitle: 'BusNow Driver Active',
    notificationBody: `Route: ${context.routeName || 'Active'} • Broadcasting GPS`,
    notificationColor: '#2856A5',
    killServiceOnDestroy: false,
  },
});

// Network dispatch also serves cached-position requests without reporting a new GPS fix to the driver.
function sendLocationUpdate(
  context: TrackingContext,
  location: Location.LocationObject
) {
  try {
    void sendTransitBroadcast('LOCATION_UPDATE', {
      shiftId: context.shiftId,
      routeId: context.routeId,
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      speed: location.coords.speed || 0,
      heading: location.coords.heading || 0,
      busNumber: context.busNumber,
      timestamp: location.timestamp || Date.now(),
    }).catch((error) => console.warn('[LocationService] Broadcast failed:', error));
  } catch (err) {
    console.log('[LocationService] Broadcast failed:', err);
  }

}

export const broadcastLocationUpdate = (context: TrackingContext, location: Location.LocationObject) => {
  latestLocation = location;
  sendLocationUpdate(context, location);
  // Notify any in-app listeners (UI speedometer, etc.)
  uiLocationListeners.forEach((listener) => {
    try {
      listener(location);
    } catch (e) {
      // Ignore listener error
    }
  });
};

function handleLocationError(error: string | { code?: unknown; message?: string }) {
  const message = typeof error === 'string' ? error : error.message || '';
  // Core Location's locationUnknown is temporary (including a simulator without
  // a selected location). Keep the existing stream alive for the first valid fix.
  if (Platform.OS === 'ios' && /Domain=kCLErrorDomain Code=0(?:\D|$)/.test(message)) return;
  console.warn('[LocationService] Location error:', error);
}

// Define the background TaskManager task at module root level
// This function executes even when the app is in background or screen is OFF
if (!TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    if (isStopping) return;
    const version = trackingVersion;
    if (error) {
      handleLocationError(error);
      return;
    }

    if (data) {
      const { locations } = data as { locations: Location.LocationObject[] };
      if (!locations || locations.length === 0) return;

      const latestLocation = locations[locations.length - 1];

      // Retrieve context from memory or hydrate from AsyncStorage
      let ctx = currentTrackingContext;
      if (!ctx) {
        try {
          const stored = await AsyncStorage.getItem(ACTIVE_TRACKING_STORAGE_KEY);
          if (stored) {
            ctx = JSON.parse(stored);
            if (version !== trackingVersion || isStopping) return;
            currentTrackingContext = ctx;
            listenForLocationRequests();
          }
        } catch (e) {
          console.warn('[LocationService] Could not restore tracking context:', e);
          return;
        }
      }

      if (version !== trackingVersion || isStopping) return;
      if (ctx) {
        broadcastLocationUpdate(ctx, latestLocation);
      } else {
        // Native registrations survive reloads. A task without a shift is orphaned.
        await stopGPSBroadcast();
      }
    }
  });
}

/**
 * Checks and requests both foreground and background location permissions.
 * Android strictly requires requesting Foreground permission FIRST before Background.
 */
export const requestLocationPermissions = async (): Promise<{
  foregroundGranted: boolean;
  backgroundGranted: boolean;
}> => {
  let foregroundGranted = false;
  try {
    // 1. Check and request Foreground permission
    let fgStatus = (await Location.getForegroundPermissionsAsync()).status;
    if (fgStatus !== 'granted') {
      const reqFg = await Location.requestForegroundPermissionsAsync();
      fgStatus = reqFg.status;
    }

    if (fgStatus !== 'granted') {
      return { foregroundGranted: false, backgroundGranted: false };
    }
    foregroundGranted = true;

    // 2. Check and request Background permission
    let bgStatus = (await Location.getBackgroundPermissionsAsync()).status;
    if (bgStatus !== 'granted') {
      const reqBg = await Location.requestBackgroundPermissionsAsync();
      bgStatus = reqBg.status;
    }

    return {
      foregroundGranted: true,
      backgroundGranted: bgStatus === 'granted',
    };
  } catch (e) {
    console.log('[LocationService] Permission check error:', e);
    return { foregroundGranted, backgroundGranted: false };
  }
};

/**
 * Starts continuous GPS broadcast that works in foreground, background,
 * and when the screen is turned off.
 */
export const startGPSBroadcast = async (
  context: TrackingContext
): Promise<{ success: boolean; backgroundEnabled: boolean; error?: string }> => {
  try {
    await stopGPSBroadcast();
    const { foregroundGranted, backgroundGranted } = await requestLocationPermissions();
    if (!foregroundGranted) {
      return { success: false, backgroundEnabled: false, error: 'Foreground location permission is required.' };
    }

    // Persistence is required to resume a background task after the JS runtime restarts.
    await AsyncStorage.setItem(ACTIVE_TRACKING_STORAGE_KEY, JSON.stringify(context));
    currentTrackingContext = context;
    listenForLocationRequests();
    let backgroundEnabled = false;
    if (backgroundGranted && Platform.OS !== 'web') {
      try {
        await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, backgroundOptions(context));
        backgroundEnabled = true;
      } catch (error) {
        console.warn('[LocationService] Background location unavailable:', error);
      }
    }

    // The background service also delivers foreground updates. Use a watcher only
    // when background tracking is unavailable, avoiding two simultaneous GPS streams.
    if (!backgroundEnabled) {
      locationSubscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1500, distanceInterval: 0 },
        (location) => {
          if (currentTrackingContext && !isStopping) broadcastLocationUpdate(currentTrackingContext, location);
        },
        handleLocationError
      );
    }

    void sendTransitBroadcast('SHIFT_STARTED', { shiftId: context.shiftId, routeId: context.routeId, busNumber: context.busNumber }).catch((error) => console.warn('[LocationService] Shift announcement failed:', error));

    try {
      let initialLocation = await Location.getLastKnownPositionAsync({ maxAge: 15000, requiredAccuracy: 100 });
      if (!initialLocation) {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          initialLocation = await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
            new Promise<null>((resolve) => { timeout = setTimeout(() => resolve(null), 2500); }),
          ]);
        } finally {
          if (timeout) clearTimeout(timeout);
        }
      }
      if (initialLocation && currentTrackingContext === context && !isStopping) broadcastLocationUpdate(context, initialLocation);
    } catch {
      // The continuous service will deliver the first fix when GPS is available.
    }
    return { success: true, backgroundEnabled };
  } catch (error: any) {
    try { await stopGPSBroadcast(); } catch (cleanupError) { console.warn('[LocationService] Tracking cleanup failed:', cleanupError); }
    return { success: false, backgroundEnabled: false, error: error?.message || 'Failed to initialize GPS broadcast.' };
  }
};

/** Stop native updates before clearing the shift; surface failures so the driver can retry. */
export const stopGPSBroadcast = (): Promise<void> => {
  if (stopPromise) return stopPromise;
  isStopping = true;
  trackingVersion += 1;
  stopPromise = (async () => {
    if (restoringOptions) await restoringOptions.catch(() => {});
    if (locationSubscription) {
      locationSubscription.remove();
      locationSubscription = null;
    }
    if (Platform.OS !== 'web' && await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
    const endedContext = currentTrackingContext;
    await AsyncStorage.removeItem(ACTIVE_TRACKING_STORAGE_KEY);
    currentTrackingContext = null;
    latestLocation = null;
    unsubscribeTrackingEvents?.();
    unsubscribeTrackingEvents = null;
    if (endedContext) {
      void sendTransitBroadcast('SHIFT_ENDED', { shiftId: endedContext.shiftId, routeId: endedContext.routeId, busNumber: endedContext.busNumber }).catch((error) => console.warn('[LocationService] Shift announcement failed:', error));
    }
  })().finally(() => {
    isStopping = false;
    stopPromise = null;
  });
  return stopPromise;
};

/**
 * Returns the currently active tracking context (hydrating from AsyncStorage if needed).
 */
export const getActiveTrackingContext = async (): Promise<TrackingContext | null> => {
  if (isStopping) return null;
  if (currentTrackingContext) return currentTrackingContext;
  const version = trackingVersion;
  try {
    const stored = await AsyncStorage.getItem(ACTIVE_TRACKING_STORAGE_KEY);
    const isRunning = Platform.OS !== 'web' && await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (version !== trackingVersion || isStopping) return null;
    if (!stored && isRunning) {
      await stopGPSBroadcast();
      return null;
    }
    if (stored) {
      const parsed: TrackingContext = JSON.parse(stored);
      if (isRunning || locationSubscription !== null) {
        currentTrackingContext = parsed;
        listenForLocationRequests();
        if (isRunning) {
          restoringOptions = Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, backgroundOptions(parsed));
          try { await restoringOptions; }
          catch (error) { console.warn('[LocationService] Could not refresh tracking options:', error); }
          finally { restoringOptions = null; }
          if (version !== trackingVersion || isStopping) return null;
        }
        return parsed;
      }
    }
  } catch (e) {
    // ignore
  }
  return null;
};

/**
 * Returns whether GPS broadcasting is currently active.
 */
export const isGPSBroadcastActive = async (): Promise<boolean> => {
  if (locationSubscription !== null) return true;
  if (Platform.OS === 'web') return false;
  try {
    return await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  } catch (e) {
    return currentTrackingContext !== null;
  }
};
