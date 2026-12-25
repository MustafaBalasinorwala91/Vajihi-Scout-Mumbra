import React, { useMemo, useEffect } from 'react';
import {
  View,
  ActivityIndicator,
  Appearance,
  Platform,
} from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider } from '@react-navigation/native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from '@/contexts/ThemeContext';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';

import { useStartupSound } from '@/hooks/useStartupSound';

function RootNavigator() {
  useStartupSound();
  const { darkMode, theme, loadingTheme } = useTheme();
  useEffect(() => {
    if (loadingTheme || Platform.OS === 'web') return;

    Appearance.setColorScheme(
      darkMode ? 'dark' : 'light'
    );
  }, [darkMode, loadingTheme]);
  const { loading, isAuthenticated, user, hasPermission } = useAuth();
  const signedIn = !loading && isAuthenticated;
  const needsProfile = signedIn && user?.profile_complete !== true;
  const navigationTheme = useMemo(() => {
    const base = darkMode ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, primary: theme.accent, background: theme.background, card: theme.card, text: theme.title, border: theme.border, notification: theme.danger } };
  }, [darkMode, theme]);

  if (loadingTheme) {
    return <View style={{ flex: 1, backgroundColor: '#1a1a2e', alignItems: 'center', justifyContent: 'center' }}><StatusBar style="light" /><ActivityIndicator size="large" color="#B5A8FF" /></View>;
  }

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <StatusBar style={darkMode ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={!loading && !isAuthenticated}>
          <Stack.Screen name="login" />
          <Stack.Screen name="signup" />
          <Stack.Screen name="forgot-password" />
        </Stack.Protected>
        <Stack.Protected guard={needsProfile}>
          <Stack.Screen name="complete-profile" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !needsProfile}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="about-band" />
          <Stack.Screen name="abouts/history" />
          <Stack.Screen name="abouts/instruments" />
          <Stack.Screen name="abouts/penalties" />
          <Stack.Screen name="abouts/positions" />
          <Stack.Screen name="abouts/rules" />
          <Stack.Screen name="abouts/uniforms" />
          <Stack.Screen name="attendance-history" />
          <Stack.Screen name="attendance-details" />
          <Stack.Screen name="inventory/uniforms" />
          <Stack.Screen name="inventory/instruments" />
          <Stack.Screen name="inventory/others" />
          <Stack.Screen name="inventory/item-details/[item_id]" />
          <Stack.Screen name="uniform-details" />
          <Stack.Screen name="uniform-inventory" />
          <Stack.Screen name="uniform-assignments" />
          <Stack.Screen name="uniform-assignment-details" />
          <Stack.Protected guard={hasPermission('attendance')}>
            <Stack.Screen name="attendance-members" />
          </Stack.Protected>
          <Stack.Protected guard={hasPermission('members')}>
            <Stack.Screen name="manage-members" />
            <Stack.Screen name="member-profile" />
          </Stack.Protected>
          <Stack.Protected guard={hasPermission('inventory')}>
            <Stack.Screen name="inventory/add-item" />
            <Stack.Screen name="inventory/edit-item/[item_id]" />
            <Stack.Screen name="inventory/assign-item/[id]" />
            <Stack.Screen name="inventory/assignment-history/[item_id]" />
          </Stack.Protected>
          <Stack.Protected guard={hasPermission('uniforms')}>
            <Stack.Screen name="uniform-add" />
            <Stack.Screen name="uniform-edit" />
            <Stack.Screen name="uniform-assign" />
          </Stack.Protected>
          <Stack.Protected guard={user?.role === 'admin'}>
            <Stack.Screen name="assign-tags" />
          </Stack.Protected>
          <Stack.Protected guard={hasPermission('fees') || user?.role === 'admin'}>
            <Stack.Screen name="admin" />
          </Stack.Protected>
        </Stack.Protected>
      </Stack>
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><ThemeProvider><AuthProvider><RootNavigator /></AuthProvider></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>;
}
