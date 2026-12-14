import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { wp, hp } from '../../utils/responsive';
import { rf } from '../../utils/fonts';
import { useTheme } from '../../contexts/ThemeContext';
interface Props {
    title: string;
    description: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    colors: [
        string,
        string
    ];
    onPress?: () => void;
}
export default function QuickActionCard({ title, description, icon, colors, onPress }: Props) {
    const { width, fontScale } = useWindowDimensions();
    const { darkMode } = useTheme();
    return (<TouchableOpacity accessibilityRole="button" accessibilityLabel={title} accessibilityHint={description} disabled={!onPress} activeOpacity={0.9} onPress={onPress} style={[styles.card, { width: width < 340 || fontScale > 1.4 ? '100%' : '48%', elevation: darkMode ? 0 : 5, shadowOpacity: darkMode ? 0 : 0.18 }]}>
        <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.gradient}>
            <View style={styles.iconContainer}><Ionicons name={icon} size={rf(26)} color="#fff" /></View>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.description}>{description}</Text>
            <View style={styles.arrowButton}><Ionicons name="arrow-forward" size={rf(18)} color="#fff" /></View>
        </LinearGradient>
    </TouchableOpacity>);
}
const styles = StyleSheet.create({
    card: { minHeight: hp('26%'), borderRadius: wp('7%'), overflow: 'hidden', shadowColor: '#5B3DF5', shadowOffset: { width: 0, height: 5 }, shadowRadius: 8 },
    gradient: { flex: 1, padding: wp('4.5%'), borderRadius: wp('7%') },
    iconContainer: { width: 54, height: 54, borderRadius: 27, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center', alignItems: 'center' },
    title: { color: '#fff', fontSize: rf(15), fontWeight: '700', lineHeight: rf(22), marginTop: hp('1.5%') },
    description: { color: '#F5EFFF', fontSize: rf(12), lineHeight: rf(18), marginTop: hp('1%'), marginBottom: 12 },
    arrowButton: { marginTop: 'auto', alignSelf: 'flex-end', width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center', alignItems: 'center' },
});
