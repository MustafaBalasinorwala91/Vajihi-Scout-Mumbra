import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { rf } from '../../utils/fonts';
interface Props { icon: React.ComponentProps<typeof Ionicons>['name']; value: string; label: string; color: string }
export default function AttendanceCard({ icon, value, label, color }: Props) {
    const { theme, darkMode } = useTheme(); const { width } = useWindowDimensions();
    return <View style={[styles.card, { width: Math.min(210, Math.max(120, width * .38)), backgroundColor: theme.card, borderColor: theme.border, elevation: darkMode ? 0 : 5, shadowOpacity: darkMode ? 0 : .08 }]}>
        <View style={[styles.icon, { backgroundColor: color }]}><Ionicons name={icon} size={rf(22)} color="#fff" /></View>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.value, { color: theme.title }]}>{value}</Text>
        <Text style={[styles.label, { color: theme.subtitle }]}>{label}</Text></View>;
}
const styles = StyleSheet.create({ card: { borderRadius: 24, borderWidth: 1, padding: 16, marginRight: 14, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowRadius: 10 }, icon: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }, value: { fontSize: rf(28), fontWeight: '800' }, label: { marginTop: 8, fontSize: rf(15), fontWeight: '500' } });
