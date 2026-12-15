import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons, FontAwesome5 } from '@expo/vector-icons';
import { rf } from '../utils/fonts';
import { useTheme } from '../contexts/ThemeContext';
interface Props { title: string; icon: string; type: string; color: string; locked?: boolean }
export default function BadgeCard({ title, icon, type, color, locked = false }: Props) {
    const { theme, darkMode } = useTheme();
    const { width } = useWindowDimensions();
    const w = Math.max(86, Math.min(120, (width - 80) / 3));
    const iconColor = locked ? theme.disabled : '#fff';
    return <View accessibilityLabel={`${title}${locked ? ', locked' : ''}`} style={[styles.container, { width: w, backgroundColor: theme.card, marginRight: 4, elevation: 0, shadowOpacity: 0 }, locked && styles.lockedContainer]}>
        <LinearGradient colors={locked ? (darkMode ? ['#454550', '#30303E'] : ['#cfcfcf', '#b5b5b5']) : [color, '#7B61FF']} style={styles.iconWrapper}>
            {type === 'ionicons' ? <Ionicons name={icon as React.ComponentProps<typeof Ionicons>['name']} size={rf(24)} color={iconColor} /> : type === 'material' ? <MaterialCommunityIcons name={icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']} size={rf(26)} color={iconColor} /> : <FontAwesome5 name={icon} size={rf(20)} color={iconColor} />}
            {locked && <View style={[styles.lockOverlay, { borderColor: theme.card }]}><Ionicons name="lock-closed" size={rf(12)} color="#fff" /></View>}
        </LinearGradient>
        <Text style={[styles.title, { color: locked ? theme.disabled : theme.title }]} numberOfLines={2}>{title}</Text>
    </View>;
}
const styles = StyleSheet.create({
    container: { borderRadius: 22, paddingVertical: 12, paddingHorizontal: 3, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowRadius: 7 },
    lockedContainer: { opacity: .85 },
    iconWrapper: { width: 56, height: 64, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginBottom: 16, position: 'relative' },
    lockOverlay: { position: 'absolute', bottom: -2, right: -2, backgroundColor: '#666', width: 24, height: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 2 },
    title: { textAlign: 'center', fontSize: rf(11), fontWeight: '700', lineHeight: rf(16), minHeight: rf(32) },
});
