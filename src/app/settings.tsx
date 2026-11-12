import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { ThemeOption, useTheme } from '../context/ThemeContext';
import { getCachedProfile, loadUserProfile, setCachedProfile, UserProfileCache } from '../lib/userCache';
import { getActiveTrackingContext, requestLocationPermissions, stopGPSBroadcast } from '../services/locationService';

type SettingsPage = 'menu' | 'location' | 'theme' | 'help';
type IconName = React.ComponentProps<typeof Ionicons>['name'];
const themeLabels: Record<ThemeOption, string> = { light: 'Light', dark: 'Dark', system: 'System' };

function SettingsRow({ icon, title, value, onPress, last = false }: { icon: IconName; title: string; value?: string; onPress: () => void; last?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}${value ? `, ${value}` : ''}`} style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.iconBgDefault : 'transparent' }]}>
      <Ionicons name={icon} size={21} color={colors.subtext} />
      <View style={[styles.rowContent, { borderBottomColor: colors.divider, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth }]}>
        <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
        {value && <Text style={[styles.rowValue, { color: colors.subtext }]}>{value}</Text>}
        <Ionicons name="chevron-forward" size={17} color={colors.subtext} />
      </View>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ role?: string }>();
  const isDriver = params.role === 'Driver';
  const { colors, themeOption, setThemeOption } = useTheme();
  const [profile, setProfile] = useState<UserProfileCache | null>(getCachedProfile);
  const [page, setPage] = useState<SettingsPage>('menu');
  const [foregroundStatus, setForegroundStatus] = useState('checking');
  const [backgroundStatus, setBackgroundStatus] = useState('checking');
  const [busy, setBusy] = useState(false);

  const checkPermissions = async () => {
    try {
      const [foreground, background] = await Promise.all([
        Location.getForegroundPermissionsAsync(),
        isDriver ? Location.getBackgroundPermissionsAsync() : Promise.resolve(null),
      ]);
      setForegroundStatus(foreground.status);
      setBackgroundStatus(background?.status || 'undetermined');
    } catch {
      setForegroundStatus('unavailable');
      setBackgroundStatus('unavailable');
    }
  };

  useEffect(() => {
    let mounted = true;
    loadUserProfile().then((value) => { if (mounted && value) setProfile(value); });
    checkPermissions();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') checkPermissions(); });
    return () => { mounted = false; subscription.remove(); };
  }, [isDriver]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 'menu') return false;
      setPage('menu');
      return true;
    });
    return () => subscription.remove();
  }, [page]);

  const back = () => page === 'menu' ? router.back() : setPage('menu');
  const permissionLabel = foregroundStatus === 'checking' ? 'Checking…'
    : foregroundStatus === 'unavailable' ? 'Unavailable'
      : foregroundStatus !== 'granted' ? 'Not allowed'
        : isDriver && backgroundStatus === 'granted' ? 'Always' : 'While using';

  const permissionAction = async () => {
    setBusy(true);
    try {
      const permission = await Location.getForegroundPermissionsAsync();
      if (permission.status === 'granted' || !permission.canAskAgain) {
        await Linking.openSettings();
      } else if (isDriver) {
        await requestLocationPermissions();
      } else {
        await Location.requestForegroundPermissionsAsync();
      }
      await checkPermissions();
    } catch {
      Alert.alert('Location access', 'Could not open location settings. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    try {
      const activeShift = await getActiveTrackingContext();
      if (activeShift && !activeShift.shiftId.startsWith('shift-')) {
        const { error } = await supabase.from('active_shifts').update({ is_active: false, ended_at: new Date().toISOString() }).eq('id', activeShift.shiftId);
        if (error) throw error;
      }
      await stopGPSBroadcast();
      await AsyncStorage.removeItem('busnow_user_role');
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setCachedProfile(null);
      if (router.canDismiss()) router.dismissAll();
      router.replace('/');
    } catch {
      Alert.alert('Could not sign out', 'Could not finish signing out. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirmSignOut = () => Alert.alert('Sign out?', isDriver ? 'Any active shift will end and location sharing will stop.' : 'You can sign in again at any time.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: signOut },
  ]);
  const title = page === 'location' ? 'Location access' : page === 'theme' ? 'Appearance' : page === 'help' ? 'Help' : 'Settings';
  const permissionText = (status: string) => status === 'checking' ? 'Checking…' : status === 'granted' ? 'Allowed' : status === 'unavailable' ? 'Unavailable' : 'Not allowed';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.navigation, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.navigationTitle, { color: colors.text }]}>{title}</Text>
        <View style={styles.back} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 24) }]} showsVerticalScrollIndicator={false}>
        {page === 'menu' && <>
          <View style={[styles.profile, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.avatar, { backgroundColor: colors.iconBgDefault }]}>
              <Text style={[styles.initials, { color: colors.text }]}>{profile?.initials || 'BN'}</Text>
            </View>
            <View style={styles.profileDetails}>
              <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>{profile?.name || 'Your account'}</Text>
              {!!profile?.email && <Text style={[styles.email, { color: colors.subtext }]} numberOfLines={2}>{profile.email}</Text>}
              <Text style={[styles.role, { color: colors.subtext }]}>{isDriver ? 'Driver' : 'Passenger'}</Text>
            </View>
          </View>
          <Text style={[styles.sectionLabel, { color: colors.subtext }]}>Preferences</Text>
          <View style={[styles.group, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SettingsRow icon="location-outline" title="Location access" value={permissionLabel} onPress={() => setPage('location')} />
            <SettingsRow icon="contrast-outline" title="Appearance" value={themeLabels[themeOption]} onPress={() => setPage('theme')} last />
          </View>
          <Text style={[styles.sectionLabel, { color: colors.subtext }]}>Support</Text>
          <View style={[styles.group, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SettingsRow icon="help-circle-outline" title="Help" onPress={() => setPage('help')} last />
          </View>
          <Pressable onPress={confirmSignOut} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }} style={[styles.signOut, { backgroundColor: colors.card, borderColor: colors.border, opacity: busy ? 0.5 : 1 }]}>
            {busy ? <ActivityIndicator color={colors.danger} /> : <Ionicons name="log-out-outline" size={21} color={colors.danger} />}
            <Text style={[styles.signOutText, { color: colors.danger }]}>{busy ? 'Signing out…' : 'Sign out'}</Text>
          </Pressable>
          <Text style={[styles.footer, { color: colors.subtext }]}>BusNow · {Constants.expoConfig?.version || '1.0.0'}</Text>
        </>}
        {page === 'location' && <>
          <Text style={[styles.pageTitle, { color: colors.text }]}>{isDriver ? 'Share your bus location' : 'Find yourself on the map'}</Text>
          <Text style={[styles.description, { color: colors.subtext }]}>{isDriver ? 'Location is shared during your shift, including when the app is in the background or your screen is locked.' : 'Allow location access to see your position on the campus map. You can view buses without sharing your location.'}</Text>
          <View style={[styles.group, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.permissionRow}>
              <Text style={[styles.permissionLabel, { color: colors.text }]}>While using the app</Text>
              <Text style={[styles.permissionValue, { color: colors.subtext }]}>{permissionText(foregroundStatus)}</Text>
            </View>
            {isDriver && <>
              <View style={[styles.divider, { backgroundColor: colors.divider }]} />
              <View style={styles.permissionRow}>
                <Text style={[styles.permissionLabel, { color: colors.text }]}>In the background</Text>
                <Text style={[styles.permissionValue, { color: colors.subtext }]}>{permissionText(backgroundStatus)}</Text>
              </View>
            </>}
          </View>
          {isDriver && <Text style={[styles.note, { color: colors.subtext }]}>Choose “Always” in device settings to keep your bus visible while the screen is locked.</Text>}
          <Pressable onPress={permissionAction} disabled={busy || foregroundStatus === 'checking'} accessibilityRole="button" accessibilityState={{ disabled: busy || foregroundStatus === 'checking' }} style={[styles.action, { backgroundColor: colors.primaryButton, opacity: busy || foregroundStatus === 'checking' ? 0.5 : 1 }]}>
            {busy && <ActivityIndicator color="#FFFFFF" />}
            <Text style={styles.actionText}>{foregroundStatus === 'granted' ? 'Open device settings' : 'Allow location access'}</Text>
          </Pressable>
        </>}
        {page === 'theme' && <>
          <Text style={[styles.description, { color: colors.subtext }]}>Choose how BusNow looks on your device.</Text>
          <View accessibilityRole="radiogroup" style={[styles.group, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {(['light', 'dark', 'system'] as ThemeOption[]).map((option, index) => (
              <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: themeOption === option }} onPress={() => setThemeOption(option).catch(() => Alert.alert('Appearance', 'Could not save your preference.'))} style={styles.themeRow}>
                <Ionicons name={option === 'light' ? 'sunny-outline' : option === 'dark' ? 'moon-outline' : 'phone-portrait-outline'} size={21} color={colors.subtext} />
                <View style={[styles.themeContent, { borderBottomColor: colors.divider, borderBottomWidth: index === 2 ? 0 : StyleSheet.hairlineWidth }]}>
                  <Text style={[styles.rowTitle, { color: colors.text }]}>{themeLabels[option]}</Text>
                  {themeOption === option && <Ionicons name="checkmark" size={21} color={colors.primary} />}
                </View>
              </Pressable>
            ))}
          </View>
          <Text style={[styles.note, { color: colors.subtext }]}>System follows your device’s light or dark appearance.</Text>
        </>}
        {page === 'help' && <>
          <Text style={[styles.helpTitle, { color: colors.text }]}>How do I follow a bus?</Text>
          <Text style={[styles.description, { color: colors.subtext }]}>Choose a route at the top of the map. Tap a bus to select it, or open the lower panel to choose your stop.</Text>
          <Text style={[styles.helpTitle, { color: colors.text }]}>Why is a bus missing?</Text>
          <Text style={[styles.description, { color: colors.subtext }]}>The driver may not have started a shift, or the bus may have lost its connection. Location updates resume when a signal is available.</Text>
          {isDriver && <>
            <Text style={[styles.helpTitle, { color: colors.text }]}>How do I stop sharing location?</Text>
            <Text style={[styles.description, { color: colors.subtext }]}>End your shift on the driver screen. Signing out also stops location sharing.</Text>
          </>}
        </>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  navigation: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  navigationTitle: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '600', letterSpacing: -0.4, textAlign: 'center' },
  content: { paddingHorizontal: 24, paddingTop: 16 },
  profile: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, padding: 20, flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 4 },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 18, fontWeight: '500' },
  profileDetails: { flex: 1, gap: 4 },
  name: { fontSize: 18, lineHeight: 24, fontWeight: '600', letterSpacing: -0.3 },
  email: { fontSize: 14, lineHeight: 20 },
  role: { fontSize: 13, lineHeight: 18, marginTop: 4 },
  sectionLabel: { fontSize: 13, lineHeight: 18, marginTop: 28, marginBottom: 10, paddingHorizontal: 4 },
  group: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { minHeight: 64, paddingLeft: 20, flexDirection: 'row', alignItems: 'center', gap: 16 },
  rowContent: { flex: 1, minHeight: 64, paddingVertical: 18, paddingRight: 20, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { flex: 1, fontSize: 16, lineHeight: 22 },
  rowValue: { flexShrink: 1, maxWidth: '45%', fontSize: 14, lineHeight: 20, textAlign: 'right' },
  signOut: { minHeight: 56, padding: 18, marginTop: 32, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 14 },
  signOutText: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  footer: { fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 24 },
  pageTitle: { fontSize: 24, lineHeight: 31, fontWeight: '600', letterSpacing: -0.5, marginBottom: 12 },
  description: { fontSize: 15, lineHeight: 23, marginBottom: 24 },
  permissionRow: { padding: 20, flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 64 },
  permissionLabel: { flex: 1, fontSize: 15, lineHeight: 22 },
  permissionValue: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 20 },
  note: { fontSize: 13, lineHeight: 20, paddingHorizontal: 4, marginTop: 16 },
  action: { minHeight: 54, borderRadius: 18, marginTop: 28, padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  actionText: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: '#FFFFFF', textAlign: 'center' },
  themeRow: { paddingLeft: 20, flexDirection: 'row', alignItems: 'center', gap: 16 },
  themeContent: { minHeight: 64, flex: 1, flexDirection: 'row', alignItems: 'center', paddingRight: 20, gap: 16, paddingVertical: 18 },
  helpTitle: { fontSize: 17, lineHeight: 24, fontWeight: '600', marginBottom: 8 },
});
