import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { wp, hp } from '../../utils/responsive';
import { rf } from '../../utils/fonts';
import { useTheme } from '../../contexts/ThemeContext';
import NotificationBell from '../common/NotificationBell';
export default function HeaderSection() {
    const { theme } = useTheme();
    return (<LinearGradient colors={['#2B145A', '#5B3DF5']} style={styles.header}>
        <Image source={require('../../assets/images/band-overlay.png')} style={styles.bandOverlay} resizeMode="cover" accessible={false} />
        <View style={styles.topBar}>
            <Text style={styles.homeTitle}>Home</Text>
            <NotificationBell />
        </View>
        <Image source={require('../../assets/logo/vajihi-scout-logo.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="Vajihi Scout logo" />
        <Text style={styles.title}>Vajihi Scout Mumbra</Text>
        <Text style={styles.subtitle}>BGMM - Long Live His Holiness</Text>
        <View pointerEvents="none" style={[styles.wave, { backgroundColor: theme.background }]} />
    </LinearGradient>);
}
const styles = StyleSheet.create({
    header: { paddingTop: 16, paddingBottom: hp('10%'), minHeight: hp('36%'), alignItems: 'center', position: 'relative', overflow: 'hidden' },
    topBar: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: wp('6%'), marginBottom: hp('3%'), zIndex: 5 },
    homeTitle: { color: '#fff', fontSize: rf(28), fontWeight: '800' },
    bandOverlay: { position: 'absolute', width: '120%', height: hp('32%'), bottom: 0, opacity: 0.55 },
    logo: { width: wp('25%'), height: wp('25%'), maxWidth: 120, maxHeight: 120, marginBottom: hp('3%'), zIndex: 5 },
    title: { color: '#FFD76A', fontSize: rf(30), fontWeight: '800', textAlign: 'center', marginTop: hp('2%'), width: '100%', paddingHorizontal: wp('3%'), zIndex: 5 },
    subtitle: { color: '#F5EFFF', fontSize: rf(16), textAlign: 'center', width: '100%', paddingHorizontal: wp('3%'), marginTop: hp('0.7%'), zIndex: 5 },
    wave: { position: 'absolute', bottom: -hp('4%'), width: '120%', height: hp('10%'), borderTopLeftRadius: wp('25%'), borderTopRightRadius: wp('25%') },
});
