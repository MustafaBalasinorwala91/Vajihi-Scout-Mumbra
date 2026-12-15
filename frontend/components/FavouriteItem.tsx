import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons, FontAwesome5 } from '@expo/vector-icons';
import { rf } from '../utils/fonts';
import { useTheme } from '../contexts/ThemeContext';
interface Props { title: string; icon: string; type: string; color: string }
export default function FavouriteItem({ title, icon, type, color }: Props) {
    const { theme } = useTheme();
    const { width } = useWindowDimensions();
    const size = Math.max(48, Math.min(76, width * .16));
    return <View style={[styles.container, { width: Math.max(78, Math.min(110, (width - 80) / 3)), marginRight: 4 }]}>
        <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.iconBackground, elevation: 0, shadowOpacity: 0 }]}>
            {type === 'ionicons' ? <Ionicons name={icon as React.ComponentProps<typeof Ionicons>['name']} size={rf(22)} color={color} /> : type === 'material' ? <MaterialCommunityIcons name={icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']} size={rf(24)} color={color} /> : <FontAwesome5 name={icon} size={rf(18)} color={color} />}
        </View>
        <Text style={[styles.title, { color: theme.title }]} numberOfLines={2} ellipsizeMode="tail">{title}</Text>
    </View>;
}
const styles = StyleSheet.create({
    container: { alignItems: 'center' },
    circle: { justifyContent: 'center', alignItems: 'center', marginBottom: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowRadius: 6 },
    title: { fontSize: rf(11), fontWeight: '700', textAlign: 'center', width: '100%', lineHeight: rf(15), minHeight: rf(30) },
});
