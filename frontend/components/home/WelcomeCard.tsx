import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { wp, hp } from '../../utils/responsive';
import { rf } from '../../utils/fonts';
import scoutMemories from './scoutMemories';

const SLIDE_INTERVAL_MS = 5000;
const FADE_MS = 500;
const FALLBACK_IMAGE = require('../../assets/images/welcome-image.png');

export default function WelcomeCard() {
    const { darkMode, theme } = useTheme();
    const { user } = useAuth();
    const { width, fontScale } = useWindowDimensions();
    const showImage = width >= 340 && fontScale <= 1.4;
    const focused = useIsFocused();
    const [appState, setAppState] = useState(AppState.currentState);
    const [photoIndex, setPhotoIndex] = useState(0);
    const [reduceMotion, setReduceMotion] = useState(false);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', setAppState);
        return () => subscription.remove();
    }, []);

    useEffect(() => {
        let mounted = true;
        void AccessibilityInfo.isReduceMotionEnabled()
            .then(value => { if (mounted) setReduceMotion(value); })
            .catch(() => { });
        const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => {
            mounted = false;
            subscription.remove();
        };
    }, []);

    useEffect(() => {
        if (!showImage || !focused || appState !== 'active' || reduceMotion || scoutMemories.length < 2) return;
        const timer = setInterval(() => {
            setPhotoIndex(previous => (previous + 1) % scoutMemories.length);
        }, SLIDE_INTERVAL_MS);
        return () => clearInterval(timer);
    }, [showImage, focused, appState, reduceMotion]);

    const photo = scoutMemories.length ? scoutMemories[photoIndex % scoutMemories.length] : FALLBACK_IMAGE;
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good Morning!' : hour < 17 ? 'Good Afternoon!' : 'Good Evening!';
    return (
        <LinearGradient
            colors={darkMode
                ? [theme.card, '#24203A']
                : ['#FFFFFF', '#F5EDFF']}
            style={[
                styles.card,
                {
                    borderColor: theme.border,
                    elevation: darkMode ? 0 : 4,
                    shadowOpacity: darkMode ? 0 : 0.1,
                },
            ]}
        >
            {showImage && (
                <Image
                    source={photo}
                    style={[
                        styles.photo,
                        { opacity: 1 },
                    ]}
                    contentFit="cover"
                    transition={reduceMotion ? 0 : FADE_MS}
                    accessible={false}
                />
            )}

            {showImage && (
                <LinearGradient
                    pointerEvents="none"
                    colors={[
                        'rgba(0,0,0,0.48)',
                        'rgba(0,0,0,0.15)',
                        'rgba(0,0,0,0.05)',
                    ]}
                    locations={[0, 0.55, 1]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                />
            )}

            <View
                style={[
                    styles.left,
                    { paddingRight: showImage ? '38%' : 0 },
                ]}
            >
                <Text
                    style={[
                        styles.greeting,
                        { color: showImage ? '#E0D5FF' : theme.accent },
                        showImage && styles.photoText,
                    ]}
                >
                    {greeting}
                </Text>

                <Text
                    style={[
                        styles.name,
                        { color: showImage ? '#FFFFFF' : theme.title },
                        showImage && styles.photoText,
                    ]}
                >
                    {user?.name?.trim().split(/\s+/)[0] || 'Member'}
                </Text>

                <Text
                    style={[
                        styles.description,
                        { color: showImage ? '#FFFFFF' : theme.subtitle },
                        showImage && styles.photoText,
                    ]}
                >
                    Welcome back! Have a productive day ahead.
                </Text>

                <View style={styles.badge}>
                    <Text style={styles.badgeText}>BY VAJIHI</Text>
                </View>
            </View>
        </LinearGradient>
    );
}
const styles = StyleSheet.create({
    card: { marginHorizontal: wp('3%'), marginTop: -hp('2%'), borderRadius: wp('7%'), padding: wp('3%'), minHeight: hp('22%'), flexDirection: 'row', alignItems: 'center', position: 'relative', overflow: 'hidden', borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.1, shadowRadius: 8 },
    photo: { ...StyleSheet.absoluteFillObject },
    photoText: {
        textShadowColor: 'rgba(0,0,0,0.95)',
        textShadowOffset: {
            width: 0,
            height: 2,
        },
        textShadowRadius: 5,
    },
    left: { flex: 1, zIndex: 2 },
    greeting: { fontSize: rf(20), fontWeight: '700' },
    name: { fontSize: rf(25), fontWeight: '800', marginVertical: hp('0.5%') },
    description: { fontSize: rf(13), lineHeight: rf(20) },
    badge: { backgroundColor: '#C43D64', alignSelf: 'flex-start', paddingHorizontal: wp('4.5%'), paddingVertical: hp('0.8%'), borderRadius: wp('5%'), marginTop: hp('2%') },
    badgeText: { color: '#fff', fontWeight: '700', fontSize: rf(13) },
});
