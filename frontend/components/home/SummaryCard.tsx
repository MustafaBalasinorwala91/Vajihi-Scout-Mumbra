import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { wp, hp } from '../../utils/responsive';
import { rf } from '../../utils/fonts';
type Props = {
    wide?: boolean;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    value: string;
    title: string;
    subtitle: string;
    color: string;
};
export default function SummaryCard({ icon, value, title, subtitle, color, wide = false }: Props) {
    const { theme, darkMode } = useTheme();
    const { width, fontScale } = useWindowDimensions();
    const valueSize = rf(24);
    return (<View style={[styles.card, { width: wide ? Math.max(120, width - 48) : Math.max(140, Math.min(240, width * 0.38)), backgroundColor: theme.card, borderColor: theme.border, elevation: darkMode ? 0 : 3, shadowOpacity: darkMode ? 0 : 0.08 }]}>
        <View style={[styles.iconContainer, { backgroundColor: color }]}><Ionicons name={icon} size={rf(20)} color="#fff" /></View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[styles.value, { color: theme.title, fontSize: valueSize, height: Math.ceil(valueSize * fontScale * 1.5) }]}>{value}</Text>
        <Text style={[styles.title, { color: theme.title }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: theme.subtitle }]}>{subtitle}</Text>
    </View>);
}
const styles = StyleSheet.create({
    card: { borderRadius: wp('7%'), borderWidth: 1, padding: wp('4.5%'), marginRight: wp('4%'), shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowRadius: 6 },
    iconContainer: { width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: hp('2%') },
    value: { fontSize: rf(28), fontWeight: '800' },
    title: { fontSize: rf(14), fontWeight: '700', marginTop: hp('1%') },
    subtitle: { fontSize: rf(12), marginTop: hp('0.5%') },
});
