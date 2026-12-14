import React from 'react';
import { View, Text, StyleSheet, Image, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { wp, hp } from '../../utils/responsive';
import { rf } from '../../utils/fonts';
export default function WelcomeCard() {
    const { darkMode, theme } = useTheme();
    const { user } = useAuth();
    const { width, fontScale } = useWindowDimensions();
    const showImage = width >= 340 && fontScale <= 1.4;
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good Morning!' : hour < 17 ? 'Good Afternoon!' : 'Good Evening!';
    return (<LinearGradient colors={darkMode ? [theme.card, '#24203A'] : ['#FFFFFF', '#F5EDFF']} style={[styles.card, { borderColor: theme.border, elevation: darkMode ? 0 : 4, shadowOpacity: darkMode ? 0 : 0.1 }]}>
        {showImage && <Image source={require('../../assets/images/welcome-image.png')} style={[styles.image, { opacity: darkMode ? 0.38 : 1 }]} resizeMode="cover" accessible={false} />}
        {showImage && <LinearGradient pointerEvents="none" colors={darkMode ? [theme.card, 'transparent'] : ['#FFFFFF', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />}
        <View style={[styles.left, { paddingRight: showImage ? '38%' : 0 }]}>
            <Text style={[styles.greeting, { color: theme.accent }]}>{greeting}</Text>
            <Text style={[styles.name, { color: theme.title }]}>{user?.name?.trim().split(/\s+/)[0] || 'Member'}</Text>
            <Text style={[styles.description, { color: theme.subtitle }]}>Welcome back! Have a productive day ahead.</Text>
            <View style={styles.badge}><Text style={styles.badgeText}>BY VAJIHI</Text></View>
        </View>
    </LinearGradient>);
}
const styles = StyleSheet.create({
    card: { marginHorizontal: wp('4%'), marginTop: -hp('3%'), borderRadius: wp('8%'), padding: wp('4%'), minHeight: hp('22%'), flexDirection: 'row', alignItems: 'center', position: 'relative', overflow: 'hidden', borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.1, shadowRadius: 8 },
    image: { position: 'absolute', right: 0, top: 0, width: wp('100%'), height: '120%' },
    left: { flex: 1, zIndex: 2 },
    greeting: { fontSize: rf(20), fontWeight: '700' },
    name: { fontSize: rf(25), fontWeight: '800', marginVertical: hp('0.5%') },
    description: { fontSize: rf(13), lineHeight: rf(20) },
    badge: { backgroundColor: '#C43D64', alignSelf: 'flex-start', paddingHorizontal: wp('4.5%'), paddingVertical: hp('0.8%'), borderRadius: wp('5%'), marginTop: hp('2%') },
    badgeText: { color: '#fff', fontWeight: '700', fontSize: rf(13) },
});
