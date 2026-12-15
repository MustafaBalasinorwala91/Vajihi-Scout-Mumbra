import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, Switch, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { updateUserPermissions } from '../services/adminService';
import { rf } from '../utils/fonts';
const items = [
    { key: 'attendance', label: 'Attendance Access', icon: 'calendar' },
    { key: 'inventory', label: 'Inventory Access', icon: 'cube' },
    { key: 'fees', label: 'Fees Access', icon: 'cash' },
    { key: 'uniforms', label: 'Uniforms Access', icon: 'shirt' },
    { key: 'members', label: 'Members Management', icon: 'people' },
] as const;
type Permissions = Record<typeof items[number]['key'], boolean>;
interface Props { visible: boolean; user: { user_id: string; name: string; role?: string; permissions?: Partial<Permissions> } | null; onClose: () => void; onSave?: () => void; }
export default function PermissionModal({ visible, user, onClose, onSave }: Props) {
    const { theme } = useTheme(); const { user: currentUser } = useAuth(); const insets = useSafeAreaInsets();
    const [loading, setLoading] = useState(false); const lock = useRef(false);
    const [permissions, setPermissions] = useState<Permissions>({ attendance: false, inventory: false, fees: false, uniforms: false, members: false });
    useEffect(() => { if (visible && user) setPermissions({ attendance: user.permissions?.attendance === true, inventory: user.permissions?.inventory === true, fees: user.permissions?.fees === true, uniforms: user.permissions?.uniforms === true, members: user.permissions?.members === true }); }, [visible, user]);
    const allowed = currentUser?.role === 'admin' && !!user?.user_id && user.role !== 'admin' && user.user_id !== currentUser.user_id;
    const close = () => { if (!lock.current) onClose(); };
    const save = async () => {
        if (!allowed || !user || lock.current) return;
        lock.current = true; setLoading(true);
        try { await updateUserPermissions(user.user_id, permissions); }
        catch { Alert.alert('Error', 'Permission update could not be confirmed. Close and refresh before retrying.'); lock.current = false; setLoading(false); return; }
        lock.current = false; setLoading(false); onClose(); onSave?.(); Alert.alert('Success', 'Permissions updated successfully');
    };
    return <Modal visible={visible && allowed} animationType="slide" transparent onRequestClose={close}>
        <View style={[styles.overlay, { backgroundColor: theme.overlay, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
            <View style={[styles.modal, { backgroundColor: theme.card }]}>
                <LinearGradient colors={['#7B2FF7', '#9D4EDD']} style={styles.header}><Text style={styles.title}>Manage Permissions</Text><Text style={styles.subtitle}>{user?.name}</Text></LinearGradient>
                <ScrollView showsVerticalScrollIndicator={false}>
                    {items.map(item => <View key={item.key} style={[styles.permissionCard, { borderBottomColor: theme.divider }]}>
                        <View style={styles.leftSection}><View style={[styles.iconContainer, { backgroundColor: theme.iconBackground }]}><Ionicons name={item.icon} size={rf(18)} color={theme.accent} /></View><Text style={[styles.permissionLabel, { color: theme.title }]}>{item.label}</Text></View>
                        <Switch accessibilityLabel={item.label} disabled={loading} value={permissions[item.key]} onValueChange={value => { if (!lock.current) setPermissions(prev => ({ ...prev, [item.key]: value })); }} />
                    </View>)}
                </ScrollView>
                <View style={styles.footer}><TouchableOpacity disabled={loading} onPress={close} style={[styles.cancelButton, { borderColor: theme.inputBorder }]}><Text style={{ color: theme.subtitle, fontWeight: '600', fontSize: rf(14) }}>Cancel</Text></TouchableOpacity><TouchableOpacity disabled={loading} onPress={save} style={{ flex: 1.4 }}><LinearGradient colors={['#7B2FF7', '#9D4EDD']} style={styles.saveButton}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save Permissions</Text>}</LinearGradient></TouchableOpacity></View>
            </View>
        </View>
    </Modal>;
}
const styles = StyleSheet.create({ overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 18 }, modal: { width: '100%', maxWidth: 560, maxHeight: '95%', borderRadius: 24, overflow: 'hidden' }, header: { padding: 24 }, title: { color: '#fff', fontSize: rf(22), fontWeight: '700' }, subtitle: { color: '#E9D5FF', marginTop: 4, fontSize: rf(14) }, permissionCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 18, borderBottomWidth: 1 }, leftSection: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 12 }, iconContainer: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 14 }, permissionLabel: { flex: 1, fontSize: rf(14), fontWeight: '600' }, footer: { flexDirection: 'row', padding: 18, gap: 10 }, cancelButton: { flex: 1, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', minHeight: 48 }, saveButton: { minHeight: 48, padding: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, saveText: { color: '#fff', fontSize: rf(14), fontWeight: '700', textAlign: 'center' } });
