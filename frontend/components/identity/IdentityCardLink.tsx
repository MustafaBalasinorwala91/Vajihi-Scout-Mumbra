import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { rf } from '../../utils/fonts';

export default function IdentityCardLink({ onPress, own = true }: {
    onPress: () => void; own?: boolean;
}) {
    return (
        <TouchableOpacity onPress={onPress} accessibilityRole="button"
            accessibilityLabel={own ? 'Open my identity card' : 'View member identity card'}
            activeOpacity={0.86} style={styles.wrap}>
            <LinearGradient colors={['#2B145A', '#5030AC', '#351971']} style={styles.card}>
                <View style={styles.icon}><Ionicons name="card-outline" size={25} color="#F5D68B" /></View>
                <View style={{ flex: 1 }}>
                    <Text style={styles.title}>{own ? 'My Identity Card' : 'Member Identity Card'}</Text>
                    <Text style={styles.subtitle}>{own ? 'Digital membership & QR attendance' : 'View authorized identity details'}</Text>
                </View>
                <Ionicons name="chevron-forward" color="#F5D68B" size={22} />
            </LinearGradient>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    wrap: { marginBottom: 16, borderRadius: 20, overflow: 'hidden' },
    card: { padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#A58249', borderRadius: 20 },
    icon: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF18', borderRadius: 14 },
    title: { fontSize: rf(17), fontWeight: '800', color: '#FFF7E4' },
    subtitle: { fontSize: rf(12), color: '#E0D5F5', marginTop: 4 },
});
