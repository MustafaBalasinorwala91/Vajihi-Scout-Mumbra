import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { isAxiosError } from 'axios';
import { useTheme } from '../contexts/ThemeContext';
import api from '../services/api';
import { wp } from '../utils/responsive';
import { rf } from '../utils/fonts';

const passwordRule = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;
const passwordHint = 'Use 8+ characters, uppercase and lowercase letters, a number and one of @$!%*?&.';
function errorText(error: unknown, fallback: string) {
  if (isAxiosError(error)) {
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'Request timed out. Please try again.';
    if (!error.response) return 'Unable to connect. Check your connection.';
    if (error.response.status === 429) return 'Too many attempts. Please try again later.';
    const detail = error.response.data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (error.response.status >= 500) return 'Server temporarily unavailable. Please try again.';
  }
  return fallback;
}
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const busy = useRef(false);
  const [its, setIts] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [stage, setStage] = useState<'send' | 'verify' | 'reset' | 'done'>('send');
  const [lastSent, setLastSent] = useState(0);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    const updateCountdown = () => {
      setRemaining(
        Math.max(
          0,
          Math.ceil((lastSent + 60000 - Date.now()) / 1000)
        )
      );
    };

    updateCountdown();

    if (!lastSent) return;

    const timer = setInterval(updateCountdown, 1000);

    return () => clearInterval(timer);
  }, [lastSent]);
  async function submit() {
    if (busy.current || stage === 'done') return;
    setError(''); setSuccess('');
    if (!/^\d{8}$/.test(its.trim())) return setError('Enter an 8-digit ITS number.');
    if (stage !== 'send' && !/^\d{6}$/.test(otp)) return setError('Enter the 6-digit OTP.');
    if (stage === 'reset') {
      if (password !== confirm) return setError('Passwords do not match.');
      if (!passwordRule.test(password)) return setError(passwordHint);
    }
    if (stage === 'send' && Date.now() - lastSent < 60000) return setError('Please wait 60 seconds after your last OTP request.');
    busy.current = true; setLoading(true);
    try {
      const username = its.trim();
      if (stage === 'send') {
        await api.post('/auth/send-reset-otp', { username });

        setLastSent(Date.now());
        setOtp('');
        setStage('verify');

        setSuccess(
          'If your account has a registered email, an OTP will be sent. Please check your inbox and Spam folder.'
        );
      } else if (stage === 'verify') {
        await api.post('/auth/verify-reset-otp', { username, otp });
        setStage('reset'); setSuccess('OTP verified. Choose a new password.');
      } else {
        await api.post('/auth/reset-password-with-otp', { username, otp, new_password: password });
        setPassword(''); setConfirm(''); setOtp(''); setStage('done'); setSuccess('Password reset successfully. Please login.');
      }
    } catch (e) { setError(errorText(e, 'Unable to complete request. Please try again.')); }
    finally { busy.current = false; setLoading(false); }
  }
  function restart() {
    if (busy.current) return;
    setOtp(''); setPassword(''); setConfirm(''); setError(''); setSuccess(''); setStage('send');
  }
  return (<SafeAreaView style={styles.container}><StatusBar style="light" /><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled"><Image source={require('../assets/logo/vajihi-scout-logo.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="Vajihi Scout logo" /><Text style={styles.title}>Reset Password</Text><Text style={styles.subtitle}>Reset your password using OTP verification</Text><View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>{!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.message, { color: theme.danger, backgroundColor: theme.dangerBackground }]}>{error}</Text>}{!!success && <Text accessibilityLiveRegion="polite" style={[styles.message, { color: theme.success, backgroundColor: theme.successBackground }]}>{success}</Text>}{stage !== "done" && <><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
    <Ionicons name="person-outline" size={20} color={theme.subtitle} />
    <TextInput accessibilityLabel="ITS Number" placeholder="ITS Number" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={its} onChangeText={setIts} keyboardType="numeric" maxLength={8} editable={!loading && stage === "send"} />

  </View>{stage === "verify" && <View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
    <Ionicons name="mail-outline" size={20} color={theme.subtitle} />
    <TextInput accessibilityLabel="Enter OTP" placeholder="Enter OTP" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={otp} onChangeText={setOtp} keyboardType="numeric" maxLength={6} autoComplete="one-time-code" editable={!loading} />

  </View>}{stage === "reset" && <><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
    <Ionicons name="lock-closed-outline" size={20} color={theme.subtitle} />
    <TextInput accessibilityLabel="New Password" placeholder="New Password" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={password} onChangeText={setPassword} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} editable={!loading} />
    <TouchableOpacity style={styles.eye} accessibilityRole="button" accessibilityLabel={show ? "Hide password" : "Show password"} onPress={() => setShow(v => !v)}><Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={20} color={theme.subtitle} /></TouchableOpacity>
  </View><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
      <Ionicons name="lock-closed-outline" size={20} color={theme.subtitle} />
      <TextInput accessibilityLabel="Confirm Password" placeholder="Confirm Password" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={confirm} onChangeText={setConfirm} secureTextEntry={!showConfirm} autoCapitalize="none" autoCorrect={false} editable={!loading} />
      <TouchableOpacity style={styles.eye} accessibilityRole="button" accessibilityLabel={showConfirm ? "Hide password" : "Show password"} onPress={() => setShowConfirm(v => !v)}><Ionicons name={showConfirm ? "eye-off-outline" : "eye-outline"} size={20} color={theme.subtitle} /></TouchableOpacity>
    </View><Text style={[styles.hint, { color: theme.subtitle }]}>{passwordHint}</Text></>}<TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: loading, busy: loading }} disabled={
      loading || (stage === 'send' && remaining > 0)
    } onPress={submit} style={[styles.button, { backgroundColor: theme.primary, opacity: loading ? 0.7 : 1 }]}>{loading ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={[styles.buttonText, { color: theme.onPrimary }]}>{stage === "send"
      ? remaining > 0
        ? `Resend OTP in ${remaining}s`
        : "Send OTP"
      : stage === "verify"
        ? "Verify OTP"
        : "Reset Password"}</Text>}</TouchableOpacity>{stage !== "send" && <TouchableOpacity accessibilityRole="button" disabled={loading} style={styles.link} onPress={restart}><Text style={[styles.linkText, { color: theme.accent }]}>Request another OTP / Change ITS number</Text></TouchableOpacity>}</>}<TouchableOpacity accessibilityRole="button" disabled={loading} style={styles.link} onPress={() => router.replace('/login')}><Text style={[styles.linkText, { color: theme.accent }]}>Back to Login</Text></TouchableOpacity></View></ScrollView></KeyboardAvoidingView></SafeAreaView>);
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a2e' },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  logo: { width: wp(32), height: wp(32), maxWidth: 140, maxHeight: 140, marginBottom: 16 },
  title: { fontSize: rf(26), fontWeight: 'bold', color: '#F8D57E', textAlign: 'center', marginBottom: 8 },
  subtitle: { fontSize: rf(14), color: '#F8D57E', textAlign: 'center', marginBottom: 24 },
  card: { width: '100%', maxWidth: 450, borderWidth: 1, borderRadius: 16, padding: 20 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, marginBottom: 14, minHeight: 52 },
  input: { flex: 1, minWidth: 0, fontSize: rf(16), paddingVertical: 12, marginLeft: 8 },
  eye: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 48, borderRadius: 12, padding: 12, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  buttonText: { fontSize: rf(16), fontWeight: '600', textAlign: 'center' },
  link: { minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 8 },
  linkText: { fontSize: rf(14), fontWeight: '600', textAlign: 'center' },
  message: { padding: 12, borderRadius: 8, fontSize: rf(13), marginBottom: 12 },
  hint: { fontSize: rf(13), marginBottom: 12, lineHeight: rf(19) },
});
