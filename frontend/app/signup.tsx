import React, { useRef, useState } from 'react';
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
export default function SignupScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const busy = useRef(false);
  const [form, setForm] = useState({ its_no: '', name: '', phone: '', email_id: '', password: '', confirmPassword: '' });
  const [show, setShow] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const change = (key: keyof typeof form) => (value: string) => setForm(old => ({ ...old, [key]: value }));
  async function submit() {
    if (busy.current || success) return;
    setError('');
    const { its_no, name, phone, email_id, password, confirmPassword } = form;
    if (!its_no.trim() || !name.trim() || !phone.trim() || !email_id.trim() || !password || !confirmPassword) return setError('Please fill in all required fields.');
    if (!/^\d{8}$/.test(its_no.trim())) return setError('Enter an 8-digit ITS number.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email_id.trim())) return setError('Enter a valid email address.');
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!passwordRule.test(password)) return setError(passwordHint);
    busy.current = true; setLoading(true);
    try {
      await api.post('/auth/signup', { its_no: its_no.trim(), name: name.trim(), phone: phone.trim(), email_id: email_id.trim(), password });
      setForm(old => ({ ...old, password: '', confirmPassword: '' }));
      setSuccess('Account created successfully! Please login.');
    } catch (e) { setError(errorText(e, 'Unable to create account.')); }
    finally { busy.current = false; setLoading(false); }
  }
  return (<SafeAreaView style={styles.container}><StatusBar style="light" /><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled"><Image source={require('../assets/logo/vajihi-scout-logo.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="Vajihi Scout logo" /><Text style={styles.title}>Join Vajihi Scout</Text><Text style={styles.subtitle}>Create your account</Text><View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>{!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.message, { color: theme.danger, backgroundColor: theme.dangerBackground }]}>{error}</Text>}{!!success && <Text accessibilityLiveRegion="polite" style={[styles.message, { color: theme.success, backgroundColor: theme.successBackground }]}>{success}</Text>}{!success && <><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
    <Ionicons name="card-outline" size={20} color={theme.subtitle} />
    <TextInput accessibilityLabel="ITS No. *" placeholder="ITS No. *" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={form.its_no} onChangeText={change("its_no")} keyboardType="numeric" maxLength={8} editable={!loading} />

  </View><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
      <Ionicons name="person-outline" size={20} color={theme.subtitle} />
      <TextInput accessibilityLabel="Full Name *" placeholder="Full Name *" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={form.name} onChangeText={change("name")} autoCapitalize="words" editable={!loading} />

    </View><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
      <Ionicons name="call-outline" size={20} color={theme.subtitle} />
      <TextInput accessibilityLabel="Phone Number *" placeholder="Phone Number *" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={form.phone} onChangeText={change("phone")} keyboardType="phone-pad" editable={!loading} />

    </View><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
      <Ionicons name="mail-outline" size={20} color={theme.subtitle} />
      <TextInput accessibilityLabel="Email ID *" placeholder="Email ID *" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={form.email_id} onChangeText={change("email_id")} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!loading} />

    </View><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
      <Ionicons name="lock-closed-outline" size={20} color={theme.subtitle} />
      <TextInput accessibilityLabel="Password *" placeholder="Password *" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={form.password} onChangeText={change("password")} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" editable={!loading} />
      <TouchableOpacity style={styles.eye} accessibilityRole="button" accessibilityLabel={show ? "Hide password" : "Show password"} onPress={() => setShow(v => !v)}><Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={20} color={theme.subtitle} /></TouchableOpacity>
    </View><View style={[styles.field, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
      <Ionicons name="lock-closed-outline" size={20} color={theme.subtitle} />
      <TextInput accessibilityLabel="Confirm Password *" placeholder="Confirm Password *" placeholderTextColor={theme.placeholder} style={[styles.input, { color: theme.title }]} value={form.confirmPassword} onChangeText={change("confirmPassword")} secureTextEntry={!showConfirm} autoCapitalize="none" autoCorrect={false} editable={!loading} />
      <TouchableOpacity style={styles.eye} accessibilityRole="button" accessibilityLabel={showConfirm ? "Hide password" : "Show password"} onPress={() => setShowConfirm(v => !v)}><Ionicons name={showConfirm ? "eye-off-outline" : "eye-outline"} size={20} color={theme.subtitle} /></TouchableOpacity>
    </View><Text style={[styles.hint, { color: theme.subtitle }]}>{passwordHint}</Text><TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: loading, busy: loading }} disabled={loading} onPress={submit} style={[styles.button, { backgroundColor: theme.primary, opacity: loading ? 0.7 : 1 }]}>{loading ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={[styles.buttonText, { color: theme.onPrimary }]}>Create Account</Text>}</TouchableOpacity></>}<TouchableOpacity accessibilityRole="button" disabled={loading} style={styles.link} onPress={() => router.replace('/login')}><Text style={[styles.linkText, { color: theme.accent }]}>Already have an account? Login</Text></TouchableOpacity></View></ScrollView></KeyboardAvoidingView></SafeAreaView>);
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
