import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { useTheme } from '../context/ThemeContext';

type AuthMode = 'sign_in' | 'sign_up';
type UserRole = 'passenger' | 'driver';

export default function AuthScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const [mode, setMode] = useState<AuthMode>('sign_in');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [role, setRole] = useState<UserRole>('passenger');
  const [loading, setLoading] = useState<boolean>(false);
  const [checkingSession, setCheckingSession] = useState<boolean>(true);
  const [showPassword, setShowPassword] = useState<boolean>(false);

  useEffect(() => {
    checkExistingSession();
  }, []);

  const validateSessionInBackground = async (userId: string, currentRole: UserRole) => {
    try {
      // 3.5s timeout race so background validation never hangs indefinitely
      const validateTask = Promise.all([
        supabase.auth.getUser(),
        supabase.from('profiles').select('role').eq('id', userId).maybeSingle(),
      ]);

      const timeoutTask = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Validation timeout')), 3500)
      );

      const [userRes, profileRes] = await Promise.race([validateTask, timeoutTask]);

      if (userRes.error || !userRes.data?.user) {
        console.log('User was deleted or invalid on server, purging local session...');
        await AsyncStorage.removeItem('busnow_user_role');
        await supabase.auth.signOut();
        return;
      }

      const serverRole = profileRes.data?.role as UserRole | undefined;
      if (serverRole && (serverRole === 'driver' || serverRole === 'passenger')) {
        await AsyncStorage.setItem('busnow_user_role', serverRole);
        if (serverRole !== currentRole) {
          router.replace(serverRole === 'driver' ? '/driver' : '/passenger');
        }
      }
    } catch (e) {
      // Offline, network drop, or slow latency - harmless, preserve active local session
      console.log('Background session check completed or skipped:', e);
    }
  };

  const checkExistingSession = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session && session.user) {
        // Instant optimistic redirect: read cached role locally with 0ms network blocking
        const cachedRole = await AsyncStorage.getItem('busnow_user_role');
        let userRole: UserRole =
          (cachedRole as UserRole) ||
          (session.user.user_metadata?.role as UserRole) ||
          'passenger';

        // Navigate immediately - eliminates the 20s spinner delay
        if (userRole === 'driver') {
          router.replace('/driver');
        } else {
          router.replace('/passenger');
        }

        // Validate session and role asynchronously in background
        validateSessionInBackground(session.user.id, userRole);
        return;
      }
    } catch (e) {
      console.log('No saved session found.');
    } finally {
      setCheckingSession(false);
    }
  };

  const handleAuth = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    if (!cleanEmail || !cleanPassword) {
      Alert.alert('Missing Fields', 'Please fill in both email and password.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'sign_up') {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: cleanPassword,
          options: {
            data: {
              full_name: fullName.trim() || 'Bilkent Student',
              role: role,
            },
          },
        });

        if (error) throw error;

        if (data.user) {
          await supabase.from('profiles').upsert([
            {
              id: data.user.id,
              full_name: fullName.trim() || 'Bilkent User',
              role: role,
            },
          ]);
          await AsyncStorage.setItem('busnow_user_role', role);
        }

        if (role === 'driver') {
          router.replace('/driver');
        } else {
          router.replace('/passenger');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPassword,
        });

        if (error) throw error;

        let userRole: UserRole = 'passenger';
        if (data.user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', data.user.id)
            .maybeSingle();

          if (profile && profile.role) {
            userRole = profile.role as UserRole;
          } else if (data.user.user_metadata?.role) {
            userRole = data.user.user_metadata.role as UserRole;
          }
          await AsyncStorage.setItem('busnow_user_role', userRole);
        }

        if (userRole === 'driver') {
          router.replace('/driver');
        } else {
          router.replace('/passenger');
        }
      }
    } catch (err: any) {
      Alert.alert('Authentication Notice', err.message || 'Error authenticating session.');
    } finally {
      setLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.content}>
        {/* Header Branding */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>Bus<Text style={[styles.titleHighlight, { color: colors.primary }]}>Now</Text></Text>
          <Text style={[styles.subtitle, { color: colors.subtext }]}>Real-Time Campus Transit Platform</Text>
        </View>

        {/* Auth Mode Tabs (Sign In / Sign Up) */}
        <View style={[styles.tabContainer, { backgroundColor: isDark ? colors.border : '#F1F5F9' }]}>
          <TouchableOpacity
            style={[styles.tab, mode === 'sign_in' && [styles.activeTab, { backgroundColor: colors.card }]]}
            onPress={() => setMode('sign_in')}
          >
            <Text style={[
              styles.tabText,
              { color: colors.subtext },
              mode === 'sign_in' && [styles.activeTabText, { color: colors.text }]
            ]}>
              Sign In
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tab, mode === 'sign_up' && [styles.activeTab, { backgroundColor: colors.card }]]}
            onPress={() => setMode('sign_up')}
          >
            <Text style={[
              styles.tabText,
              { color: colors.subtext },
              mode === 'sign_up' && [styles.activeTabText, { color: colors.text }]
            ]}>
              Sign Up
            </Text>
          </TouchableOpacity>
        </View>

        {/* Form Container */}
        <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {mode === 'sign_up' && (
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.subtext }]}>Full Name</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.iconBgDefault, borderColor: colors.border, color: colors.text }]}
                value={fullName}
                onChangeText={setFullName}
                placeholder="e.g. Ahmet Yılmaz"
                placeholderTextColor={colors.subtext}
              />
            </View>
          )}

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.subtext }]}>Bilkent Email</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.iconBgDefault, borderColor: colors.border, color: colors.text }]}
              value={email}
              onChangeText={setEmail}
              placeholder="student@bilkent.edu.tr"
              placeholderTextColor={colors.subtext}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.subtext }]}>Password</Text>
            <View style={[styles.passwordContainer, { backgroundColor: colors.iconBgDefault, borderColor: colors.border }]}>
              <TextInput
                style={[styles.passwordInput, { color: colors.text }]}
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                placeholderTextColor={colors.subtext}
                secureTextEntry={!showPassword}
              />
              <TouchableOpacity
                style={styles.eyeBtn}
                onPress={() => setShowPassword(!showPassword)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color={colors.subtext}
                />
              </TouchableOpacity>
            </View>
          </View>

          {/* Role Selection for Initial Setup / Testing */}
          {mode === 'sign_up' && (
            <View style={styles.roleSection}>
              <Text style={[styles.label, { color: colors.subtext }]}>Account Role:</Text>
              <View style={styles.roleGrid}>
                <TouchableOpacity
                  style={[
                    styles.roleCard,
                    { backgroundColor: colors.iconBgDefault, borderColor: colors.border },
                    role === 'passenger' && [styles.roleCardActive, { backgroundColor: colors.primaryLight, borderColor: colors.primary }],
                  ]}
                  onPress={() => setRole('passenger')}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name="school-outline"
                    size={20}
                    color={role === 'passenger' ? colors.primary : colors.subtext}
                  />
                  <Text style={[
                    styles.roleText,
                    { color: colors.subtext },
                    role === 'passenger' && [styles.roleTextActive, { color: colors.primary }]
                  ]}>
                    Student
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.roleCard,
                    { backgroundColor: colors.iconBgDefault, borderColor: colors.border },
                    role === 'driver' && [styles.roleCardActive, { backgroundColor: colors.primaryLight, borderColor: colors.primary }],
                  ]}
                  onPress={() => setRole('driver')}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name="car-outline"
                    size={20}
                    color={role === 'driver' ? colors.primary : colors.subtext}
                  />
                  <Text style={[
                    styles.roleText,
                    { color: colors.subtext },
                    role === 'driver' && [styles.roleTextActive, { color: colors.primary }]
                  ]}>
                    Driver
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Submit Button */}
          <TouchableOpacity
            style={[styles.submitBtn, { backgroundColor: colors.primaryButton, shadowColor: colors.primaryButton }]}
            activeOpacity={0.88}
            onPress={handleAuth}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitBtnText}>
                {mode === 'sign_in' ? 'Sign In' : 'Create Account'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: '#FAFBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: '#FAFBFE',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 20,
  },
  header: {
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 36,
    fontWeight: '900',
    color: '#090D1A',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  titleHighlight: {
    color: '#2E62F6',
  },
  subtitle: {
    fontSize: 14,
    color: '#64748B',
    marginTop: 4,
    fontWeight: '500',
    textAlign: 'center',
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 10,
  },
  activeTab: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#090D1A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  tabText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '600',
  },
  activeTabText: {
    color: '#090D1A',
    fontWeight: '800',
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    gap: 16,
    shadowColor: '#090D1A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.04,
    shadowRadius: 20,
    elevation: 4,
  },
  inputGroup: {},
  label: {
    color: '#475569',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#090D1A',
    fontSize: 14,
  },
  roleSection: {
    marginTop: 4,
  },
  roleGrid: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 6,
  },
  roleCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingVertical: 14,
  },
  roleCardActive: {
    backgroundColor: '#EEF2FF',
    borderColor: '#2E62F6',
  },
  roleText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '700',
  },
  roleTextActive: {
    color: '#2E62F6',
  },
  submitBtn: {
    backgroundColor: '#2E62F6',
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 10,
    shadowColor: '#2E62F6',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 4,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#090D1A',
    fontSize: 14,
  },
  eyeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
});
