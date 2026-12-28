import React from 'react';
import {
    View,
    Text,
    StyleSheet,
    Image,
    useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { rf } from '../../utils/fonts';
import { useTheme } from '../../contexts/ThemeContext';
import NotificationBell from '../common/NotificationBell';

const PURPLE_TOP = '#2B145A';
const PURPLE_BOTTOM = '#2B145A';

export default function HeaderSection() {
    const { theme } = useTheme();
    const { width } = useWindowDimensions();

    const logoSize = Math.min(
        112,
        Math.max(86, Math.round(width * 0.25))
    );

    const logoOverlap = Math.round(logoSize * 0.55);

    return (
        <View style={{ backgroundColor: theme.background }}>
            <View style={styles.header}>

                {/* Home title and notification bell */}
                <View style={styles.topArea}>
                    <View style={styles.topBar}>
                        <Text style={styles.homeTitle}>Home</Text>
                        <NotificationBell />
                    </View>

                    {/* Original organisation logo */}
                    <View
                        style={[
                            styles.logoSlot,
                            {
                                height: logoSize - logoOverlap + 4,
                            },
                        ]}
                    >
                        <Image
                            source={require('../../assets/logo/vajihi-scout-logo.png')}
                            style={[
                                styles.logo,
                                {
                                    width: logoSize,
                                    height: logoSize,
                                    marginLeft: -logoSize / 2,
                                },
                            ]}
                            resizeMode="contain"
                            accessibilityLabel="Vajihi Scout logo"
                        />
                    </View>
                </View>

                {/* Real Scout procession photograph */}
                <LinearGradient
                    colors={[PURPLE_TOP, PURPLE_BOTTOM]}
                    style={styles.photoSection}
                    pointerEvents="none"
                >
                    <View
                        style={[
                            styles.photoFrame,
                            width > 700 && styles.widePhoto,
                        ]}
                    >
                        <Image
                            source={require('../../assets/images/scout-procession.jpg')}
                            style={styles.processionImage}
                            resizeMode="cover"
                            accessible={false}
                        />

                        {/* Smooth upper purple fade */}
                        <LinearGradient
                            colors={[
                                PURPLE_TOP,
                                'rgba(43,20,90,0.45)',
                                'rgba(43,20,90,0)',
                            ]}
                            locations={[0, 0.45, 1]}
                            style={styles.topFade}
                        />

                        {/* Smooth lower purple fade */}
                        <LinearGradient
                            colors={[
                                'rgba(43,20,90,0)',
                                'rgba(43,20,90,0.36)',
                                PURPLE_BOTTOM,
                            ]}
                            locations={[0, 0.5, 1]}
                            style={styles.bottomFade}
                        />
                    </View>
                </LinearGradient>

                {/* Organisation name and tagline */}
                <View style={styles.titleBlock}>
                    <Text style={styles.title}>
                        Vajihi Scout Mumbra
                    </Text>

                    <Text style={styles.subtitle}>
                        BGMM - Long Live His Holiness
                    </Text>
                </View>

            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    header: {
        backgroundColor: PURPLE_BOTTOM,
        borderBottomLeftRadius: 26,
        borderBottomRightRadius: 26,
        position: 'relative',
        overflow: 'hidden',
    },

    topArea: {
        backgroundColor: PURPLE_TOP,
        zIndex: 5,
    },

    topBar: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: 16,
        paddingHorizontal: 22,
        paddingBottom: 10,
        minHeight: 60,
    },

    homeTitle: {
        color: '#FFFFFF',
        fontSize: rf(28),
        fontWeight: '700',
    },

    logoSlot: {
        position: 'relative',
        alignItems: 'center',
        overflow: 'visible',
        zIndex: 5,
    },

    logo: {
        position: 'absolute',
        top: 4,
        left: '50%',
        zIndex: 5,
    },

    photoSection: {
        alignItems: 'center',
        width: '100%',
    },

    photoFrame: {
        width: '100%',
        maxWidth: 700,
        aspectRatio: 1.6,
        position: 'relative',
        overflow: 'hidden',
    },

    widePhoto: {
        borderRadius: 20,
    },

    processionImage: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
    },

    topFade: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: '38%',
    },

    bottomFade: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: '30%',
    },

    titleBlock: {
        backgroundColor: PURPLE_BOTTOM,
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingTop: 2,
        paddingBottom: 24,
    },

    title: {
        color: '#FFD76A',
        fontSize: rf(27),
        fontWeight: '600',
        textAlign: 'center',
    },

    subtitle: {
        color: '#F5EFFF',
        fontSize: rf(16),
        textAlign: 'center',
        marginTop: 5,
    },
});