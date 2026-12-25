import { useEffect, useRef } from 'react';
import { Image, StyleSheet, ActivityIndicator, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { rf } from '../utils/fonts';

export default function SplashScreen() {
  const router = useRouter();
  const { user, loading, isAuthenticated } = useAuth();
  const redirected = useRef(false);
  const { width, height } = useWindowDimensions();
  const logoSize = Math.min(width * 0.45, height * 0.32, 240);

  useEffect(() => {
    if (loading || redirected.current) return;
    redirected.current = true;
    if (!isAuthenticated || !user) {
      router.replace('/login');
    } else {
      router.replace(user.profile_complete === true ? '/(tabs)/home' : '/complete-profile');
    }
  }, [loading, isAuthenticated, user, router]);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.content}>
        <Image
          source={require('../assets/logo/vajihi-scout-logo.png')}
          style={{ width: logoSize, height: logoSize }}
          resizeMode="contain"
          accessibilityLabel="Vajihi Scout Mumbra logo"
        />
        <ActivityIndicator size="large" color="#B5A8FF" style={styles.loader} accessibilityLabel="Loading application" />
      </View>
      <View style={styles.footer}>
        <Text style={styles.footerText}>Developed by</Text>
        <Text style={styles.footerName}>Mustafa Balasinorwala &amp; Mansoor Kholkawala</Text>
        <Text style={styles.footerCopyright}>© 2026 Vajihi Scout Mumbra</Text>
        <Text style={styles.footerCopyright}>All Rights Reserved</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a2e', paddingHorizontal: 20 },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loader: { marginTop: 16 },
  footer: { alignItems: 'center', paddingTop: 12, paddingBottom: 24 },
  footerText: { color: 'rgba(255,255,255,0.7)', fontSize: rf(11), textAlign: 'center' },
  footerName: { color: 'rgba(255,255,255,0.9)', fontSize: rf(12), fontWeight: '600', marginTop: 2, textAlign: 'center' },
  footerCopyright: { color: 'rgba(255,255,255,0.65)', fontSize: rf(10), marginTop: 2, textAlign: 'center' },
});
