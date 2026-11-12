import React, { createContext, useContext, useState, useEffect } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeOption = 'light' | 'dark' | 'system';

export interface ThemeColors {
  background: string;
  card: string;
  text: string;
  subtext: string;
  border: string;
  borderStrong: string;
  primary: string;
  primaryButton: string;
  primaryLight: string;
  success: string;
  successLight: string;
  danger: string;
  dangerLight: string;
  iconBgDefault: string;
  divider: string;
  statusBar: 'light' | 'dark';
}

interface ThemeContextType {
  themeOption: ThemeOption;
  isDark: boolean;
  colors: ThemeColors;
  setThemeOption: (option: ThemeOption) => Promise<void>;
}

const lightColors: ThemeColors = {
  background: '#F5F6F7',
  card: '#FFFFFF',
  text: '#20262D',
  subtext: '#68717D',
  border: '#E9ECEF',
  borderStrong: '#CDD3DA',
  primary: '#2856A5',
  primaryButton: '#2856A5',
  primaryLight: '#EDF2FA',
  success: '#28775B',
  successLight: '#DCFCE7',
  danger: '#BD3939',
  dangerLight: '#FEE2E2',
  iconBgDefault: '#F3F5F7',
  divider: '#E9ECEF',
  statusBar: 'dark',
};

const darkColors: ThemeColors = {
  background: '#121518',
  card: '#1D2227',
  text: '#F1F3F5',
  subtext: '#A1AAB5',
  border: '#2B323A',
  borderStrong: '#495461',
  primary: '#8EB3EE',
  primaryButton: '#365F9C',
  primaryLight: 'rgba(142, 179, 238, 0.12)',
  success: '#75BE9D',
  successLight: 'rgba(16, 185, 129, 0.15)',
  danger: '#F08C8C',
  dangerLight: 'rgba(239, 68, 68, 0.15)',
  iconBgDefault: '#2B323A',
  divider: '#2B323A',
  statusBar: 'light',
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [themeOption, setThemeOptionState] = useState<ThemeOption>('system');

  useEffect(() => {
    const loadTheme = async () => {
      try {
        const savedTheme = await AsyncStorage.getItem('user-theme-pref');
        if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
          setThemeOptionState(savedTheme);
        }
      } catch (e) {
        console.log('Failed to load theme preference:', e);
      }
    };
    loadTheme();
  }, []);

  const setThemeOption = async (option: ThemeOption) => {
    setThemeOptionState(option);
    try {
      await AsyncStorage.setItem('user-theme-pref', option);
    } catch (e) {
      console.log('Failed to save theme preference:', e);
    }
  };

  const isDark =
    themeOption === 'system' ? systemScheme === 'dark' : themeOption === 'dark';

  const colors = isDark ? darkColors : lightColors;

  return (
    <ThemeContext.Provider value={{ themeOption, isDark, colors, setThemeOption }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
