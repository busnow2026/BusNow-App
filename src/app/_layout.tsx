import { useEffect } from 'react';
import { LogBox } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { loadUserProfile } from '../lib/userCache';
import { getActiveTrackingContext, stopGPSBroadcast } from '../services/locationService';

LogBox.ignoreLogs([
  'Realtime send() is automatically falling back to REST API',
]);

function AppNavigator() {
  const { colors } = useTheme();
  return (
    <>
      <StatusBar style={colors.statusBar} />
      <Stack
        screenOptions={{
          headerShown: false,
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="passenger" />
        <Stack.Screen name="driver" />
        <Stack.Screen
          name="settings"
          options={{
            animation: 'slide_from_right',
            gestureEnabled: true,
            gestureDirection: 'horizontal',
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const router = useRouter();
  const [fontsLoaded] = useFonts(Ionicons.font);

  useEffect(() => {
    loadUserProfile();
    void getActiveTrackingContext();

    // Listen for auth state changes (SIGNED_OUT)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event) => {
      if (event === 'SIGNED_OUT') {
        try { await stopGPSBroadcast(); } catch (error) { console.warn('[LocationService] Sign-out cleanup failed:', error); }
        try {
          await AsyncStorage.removeItem('busnow_user_role');
        } catch (e) {
          // ignore
        }
        try {
          if (router.canDismiss()) {
            router.dismissAll();
          }
        } catch (e) {
          // ignore
        }
        router.replace('/');
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  return (
    <ThemeProvider>
      <AppNavigator />
    </ThemeProvider>
  );
}
