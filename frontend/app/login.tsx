import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAxiosError } from 'axios';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { registerForPushNotifications } from '../services/notificationService';
import api from '../services/api';
import { wp } from '../utils/responsive';
import { rf } from '../utils/fonts';

export default function LoginScreen() {
  const router = useRouter();
  const { saveUser } = useAuth();
  const { theme, darkMode } = useTheme();
  const [its_no, setITS_no] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const submitting = useRef(false);
  const passwordInput = useRef<TextInput>(null);

  const handleLogin = async () => {
    if (submitting.current) return;
    const username = its_no.trim();
    if (!username || !password) {
      setErrorMessage('Please enter your ITS number or username and password.');
      return;
    }
    submitting.current = true;
    setLoading(true);
    setErrorMessage('');
    try {
      const { data } = await api.post('/auth/login', { username, password }, { withCredentials: true });
      if (!data?.user?.user_id || typeof data.session_token !== 'string' || !data.session_token.trim()) {
        setErrorMessage('The server returned an invalid session. Please try again.');
        return;
      }
      await saveUser(data.user, data.session_token);
      setPassword('');
      router.replace('/(tabs)/home');
      const sessionToken: string = data.session_token;
      void (async () => {
        try {
          const expoToken = await registerForPushNotifications();
          if (!expoToken || await AsyncStorage.getItem('session_token') !== sessionToken) return;
          await api.post('/notifications/register-token', { expo_push_token: expoToken }, { headers: { Authorization: `Bearer ${sessionToken}` } });
        } catch {
          // Push registration is optional and must not interrupt login.
        }
      })();
    } catch (error) {
      let message = 'Unable to sign in. Please try again.';
      if (isAxiosError(error)) {
        const status = error.response?.status;
        const detail = error.response?.data?.detail;
        if (status === 401 || status === 403) message = 'Invalid username or password, or access denied.';
        else if (status === 429) message = 'Too many attempts. Please try again later.';
        else if (status && status >= 500) message = 'The server is temporarily unavailable. Please try again later.';
        else if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') message = 'The request timed out. Please try again.';
        else if (!error.response) message = 'Unable to connect. Check your internet connection and try again.';
        else if (typeof detail === 'string' && detail.trim()) message = detail;
      }
      setErrorMessage(message);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  const inputColors = { backgroundColor: theme.input, borderColor: theme.inputBorder };
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <Image source={require('../assets/logo/vajihi-scout-logo.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="Vajihi Scout logo" />
          <Text style={styles.title}>Vajihi Scout Mumbra</Text>
          <Text style={styles.subtitle}>Scout &amp; Band - BGMM</Text>
          <Text style={styles.tagline}>Long Live His Holiness</Text>
          <View style={[styles.loginCard, { backgroundColor: theme.card, borderColor: theme.border, elevation: darkMode ? 0 : 8 }]}>
            <Text style={[styles.welcomeText, { color: theme.title }]}>Welcome!</Text>
            <Text style={[styles.instructionText, { color: theme.subtitle }]}>Sign in to your account</Text>
            <View style={[styles.inputContainer, inputColors]}>
              <Ionicons name="person-outline" size={20} color={theme.subtitle} style={styles.inputIcon} />
              <TextInput style={[styles.input, { color: theme.title }]} accessibilityLabel="ITS number or username" placeholder="ITS Number / Username" placeholderTextColor={theme.placeholder} value={its_no} onChangeText={setITS_no} autoCapitalize="none" autoCorrect={false} autoComplete="username" returnKeyType="next" onSubmitEditing={() => passwordInput.current?.focus()} editable={!loading} />
            </View>
            <View style={[styles.inputContainer, inputColors]}>
              <Ionicons name="lock-closed-outline" size={20} color={theme.subtitle} style={styles.inputIcon} />
              <TextInput ref={passwordInput} style={[styles.input, { color: theme.title }]} accessibilityLabel="Password" placeholder="Password" placeholderTextColor={theme.placeholder} value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} autoComplete="current-password" returnKeyType="go" onSubmitEditing={handleLogin} editable={!loading} />
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'} onPress={() => setShowPassword(v => !v)} style={styles.eyeIcon}>
                <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.subtitle} />
              </TouchableOpacity>
            </View>
            {!!errorMessage && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.error, { color: theme.danger, backgroundColor: theme.dangerBackground }]}>{errorMessage}</Text>}
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: loading, busy: loading }} style={[styles.loginButton, { backgroundColor: theme.primary, opacity: loading ? 0.7 : 1 }]} onPress={handleLogin} disabled={loading}>
              {loading ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={[styles.loginButtonText, { color: theme.onPrimary }]}>Login</Text>}
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="link" style={styles.forgotPassword} disabled={loading} onPress={() => router.push('/forgot-password')}>
              <Text style={[styles.forgotPasswordText, { color: theme.accent }]}>Forgot Password?</Text>
            </TouchableOpacity>
            <View style={styles.signupContainer}>
              <Text style={[styles.signupText, { color: theme.subtitle }]}>Don&apos;t have an account? </Text>
              <TouchableOpacity accessibilityRole="link" style={styles.signupTouch} disabled={loading} onPress={() => router.push('/signup')}>
                <Text style={[styles.signupLink, { color: theme.accent }]}>Sign Up</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a2e' },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  logo: { width: wp(38), height: wp(38), maxWidth: 180, maxHeight: 180, marginBottom: 16 },
  title: { fontSize: rf(28), fontWeight: 'bold', color: '#F8D57E', textAlign: 'center', marginBottom: 8 },
  subtitle: { fontSize: rf(18), color: '#F8D57E', textAlign: 'center', marginBottom: 4 },
  tagline: { fontSize: rf(14), color: '#F8D57E', textAlign: 'center', marginBottom: 28 },
  loginCard: { borderRadius: 16, borderWidth: 1, padding: 20, width: '100%', maxWidth: 400, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 },
  welcomeText: { fontSize: rf(24), fontWeight: 'bold', textAlign: 'center', marginBottom: 8 },
  instructionText: { fontSize: rf(14), textAlign: 'center', marginBottom: 24 },
  inputContainer: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, marginBottom: 16, paddingHorizontal: 12, minHeight: 52 },
  inputIcon: { marginRight: 8 },
  input: { flex: 1, minWidth: 0, paddingVertical: 14, fontSize: rf(16) },
  eyeIcon: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  error: { fontSize: rf(13), padding: 12, borderRadius: 8, marginBottom: 8 },
  loginButton: { minHeight: 48, paddingVertical: 14, paddingHorizontal: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  loginButtonText: { fontSize: rf(16), fontWeight: '600' },
  forgotPassword: { alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 8 },
  forgotPasswordText: { fontSize: rf(14), textDecorationLine: 'underline' },
  signupContainer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  signupText: { fontSize: rf(14) },
  signupTouch: { minHeight: 48, justifyContent: 'center' },
  signupLink: { fontSize: rf(14), fontWeight: '600' },
});
