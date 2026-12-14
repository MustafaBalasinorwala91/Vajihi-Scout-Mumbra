import React from 'react';
import { TouchableOpacity, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { rf } from '../../utils/fonts';
interface Props { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; active: boolean; onPress: () => void }
export default function AttendanceTab({ label, icon, active, onPress }: Props) { return <TouchableOpacity accessibilityRole="tab" accessibilityState={{ selected: active }} activeOpacity={.8} onPress={onPress} style={styles.wrapper}><LinearGradient colors={active ? ['#7B4DFF', '#5B3DF5'] : ['transparent', 'transparent']} style={styles.container}><Ionicons name={icon} size={rf(18)} color="#fff" /><Text style={styles.label}>{label}</Text></LinearGradient></TouchableOpacity> }
const styles = StyleSheet.create({ wrapper: { marginRight: 12 }, container: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 10, minHeight: 48, borderRadius: 20 }, label: { color: '#fff', marginLeft: 8, fontWeight: '700', fontSize: rf(14) } });
