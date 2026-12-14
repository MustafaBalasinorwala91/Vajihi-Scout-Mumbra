import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { rf } from '../../utils/fonts';
interface Props { day: number; size: number; selected?: boolean; presentCount?: number; absentCount?: number; onPress?: () => void }
export default function CalendarDay({ day, size, selected, presentCount = 0, absentCount = 0, onPress }: Props) {
    const { theme } = useTheme();
    const mixed = presentCount > 0 && absentCount > 0;
    const marked = presentCount > 0 || absentCount > 0;
    return <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: !!selected }} accessibilityLabel={`Day ${day}, present ${presentCount}, absent ${absentCount}`} disabled={!onPress} onPress={onPress} activeOpacity={0.7} style={[styles.day, { width: size, height: size, borderRadius: size / 2, backgroundColor: selected ? '#5B3DF5' : presentCount > 0 ? '#166534' : absentCount > 0 ? '#B91C1C' : theme.input }]}>
        {mixed && !selected && <View style={[StyleSheet.absoluteFillObject, { left: '50%', backgroundColor: '#B91C1C' }]} />}
        <Text adjustsFontSizeToFit numberOfLines={1} style={{ fontSize: rf(15), fontWeight: '700', color: selected || marked ? '#fff' : theme.title }}>{day}</Text>
    </TouchableOpacity>;
}
const styles = StyleSheet.create({ day: { justifyContent: 'center', alignItems: 'center', marginBottom: 12, overflow: 'hidden' } });
