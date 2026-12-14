import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Platform } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import api from '../services/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { rf } from '../utils/fonts';

type RecordRow = { attendance_id: string; session_id: string; attendance_type: string; date: string; event_name?: string; name: string; status: 'present' | 'absent' };
export default function AttendanceDetailsScreen() {
    const router = useRouter();
    const { user } = useAuth();
    const { theme, darkMode } = useTheme();
    const insets = useSafeAreaInsets();
    const isFocused = useIsFocused();
    const { session_id, type, date, event_name } = useLocalSearchParams<{ session_id: string; type: string; date: string; event_name: string }>();
    const valid = typeof session_id === 'string' && !!session_id && typeof type === 'string' && ['practice', 'khidmat', 'duties'].includes(type);
    const canManageAttendance = user?.role === 'admin' || !!user?.permissions?.attendance;
    const isAdmin = user?.role === 'admin';
    const [records, setRecords] = useState<RecordRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const lock = useRef(false);
    const actual = records[0];
    const formattedDate = new Date((actual?.date || date) + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    useFocusEffect(useCallback(() => {
        const controller = new AbortController(); setLoading(true); setError(''); setRecords([]);
        const load = async () => {
            try {
                if (!valid || !user?.user_id) throw new Error('Invalid session');
                const { data } = await api.get(`/attendance/history-details/${encodeURIComponent(session_id)}`, { signal: controller.signal });
                if (!Array.isArray(data) || !data.length || data.some(r => !r.attendance_id || r.session_id !== session_id || r.attendance_type !== type || r.date !== data[0].date || r.event_name !== data[0].event_name || !['present', 'absent'].includes(r.status) || typeof r.name !== 'string') || new Set(data.map(r => r.attendance_id)).size !== data.length) throw new Error('Invalid session records');
                if (!controller.signal.aborted) setRecords(data);
            } catch { if (!controller.signal.aborted) setError('Unable to load attendance session. Go back and reopen it.'); }
            finally { if (!controller.signal.aborted) setLoading(false); }
        }; void load(); return () => controller.abort();
    }, [session_id, type, valid, user?.user_id]));
    const presentMembers = records.filter(r => r.status === 'present');
    const absentMembers = records.filter(r => r.status === 'absent');
    const deleteSession = () => {
        if (!isAdmin || !actual || loading || error || uncertain || lock.current) return;
        const message = `Permanently delete ${actual.event_name || type} on ${actual.date} and all its attendance records? This cannot be undone.`;
        const submit = async () => {
            if (lock.current) return; lock.current = true; setDeleting(true);
            try {
                const { data } = await api.delete(`/attendance/session/${encodeURIComponent(session_id)}`);
                if (data?.message !== 'Attendance session deleted') throw new Error('Unconfirmed deletion');
                router.back();
            } catch { setUncertain(true); Alert.alert('Deletion not confirmed', 'Check attendance history before attempting another deletion.'); }
            finally { lock.current = false; setDeleting(false); }
        };
        if (Platform.OS === 'web') { if (globalThis.confirm(message)) void submit(); }
        else Alert.alert('Delete Attendance', message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void submit() }]);
    };
    return (

        <View style={[styles.container, { backgroundColor: theme.background }]}>
            {isFocused && <StatusBar style="light" />}

            <LinearGradient
                colors={['#2B145A', '#5B3DF5']}
                style={[styles.header, { paddingTop: insets.top + 16 }]}
            >

                <View style={styles.headerTop}>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        disabled={deleting}
                        style={styles.backButton}
                        onPress={() => router.back()}
                    >
                        <Ionicons
                            name="arrow-back"
                            size={22}
                            color="#fff"
                        />
                    </TouchableOpacity>

                    <View style={{ flex: 1, minWidth: 0 }}>

                        <Text
                            style={styles.headerTitle}
                        >
                            Attendance Details
                        </Text>

                        <Text
                            style={styles.headerSubtitle}

                        >
                            {type} • {formattedDate}
                            {(actual?.event_name || event_name) ? ` • ${actual?.event_name || event_name}` : ''}
                        </Text>
                    </View>

                </View>

            </LinearGradient>

            {loading ? (

                <View style={styles.loaderContainer}>
                    <ActivityIndicator
                        size="large"
                        color="#5B3DF5"
                    />
                </View>

            ) : error ? <View style={styles.loaderContainer}><Text style={{ color: theme.danger, padding: 20, textAlign: "center" }}>{error}</Text></View> : (

                <ScrollView
                    contentContainerStyle={{
                        padding: 20,
                        paddingBottom: 40 + insets.bottom,
                        width: "100%", maxWidth: 760, alignSelf: "center",
                    }}
                >

                    <View
                        style={[
                            styles.sectionCard,
                            {
                                backgroundColor: theme.card,
                                borderColor: theme.border, elevation: darkMode ? 0 : 4, shadowOpacity: darkMode ? 0 : 0.08,
                            },
                        ]}
                    >

                        <Text
                            style={[
                                styles.sectionTitle,
                                { color: theme.title },
                            ]}>
                            Present Members ({presentMembers.length})
                        </Text>

                        {presentMembers.length === 0 ? (

                            <Text
                                style={[styles.emptyText, { color: theme.subtitle }]}
                            >
                                No present members found
                            </Text>

                        ) : (

                            presentMembers.map((member) => (

                                <View
                                    key={member.attendance_id}
                                    style={styles.memberRow}
                                >

                                    <View style={styles.presentDot} />

                                    <Text
                                        style={[
                                            styles.memberName,
                                            { color: theme.title },
                                        ]}
                                    >
                                        {member.name}
                                    </Text>

                                </View>

                            ))

                        )}

                    </View>

                    <View
                        style={[
                            styles.sectionCard,
                            {
                                backgroundColor: theme.card,
                                borderColor: theme.border, elevation: darkMode ? 0 : 4, shadowOpacity: darkMode ? 0 : 0.08,
                            },
                        ]}
                    >

                        <Text
                            style={[
                                styles.sectionTitle,
                                { color: theme.title },
                            ]}
                        >
                            Absent Members ({absentMembers.length})
                        </Text>

                        {absentMembers.length === 0 ? (

                            <Text
                                style={[
                                    styles.emptyText,
                                    { color: theme.subtitle },
                                ]}
                            >
                                No absent members found
                            </Text>

                        ) : (

                            absentMembers.map((member) => (

                                <View
                                    key={member.attendance_id}
                                    style={styles.memberRow}
                                >

                                    <View style={styles.absentDot} />

                                    <Text
                                        style={[
                                            styles.memberName,
                                            { color: theme.title },
                                        ]}
                                    >
                                        {member.name}
                                    </Text>

                                </View>

                            ))

                        )}

                    </View>
                    {uncertain && <Text style={{ color: theme.danger }}>Deletion not confirmed. Check history before retrying.</Text>}
                    {records.length >= 1000 && <Text style={{ color: theme.warning }}>Session may be incomplete. Editing and deletion disabled.</Text>}
                    {canManageAttendance && actual && records.length < 1000 && !uncertain && (

                        <TouchableOpacity
                            style={styles.editButton}
                            disabled={deleting}
                            onPress={() =>
                                router.push({
                                    pathname: '/attendance-members',
                                    params: {
                                        attendanceType: actual.attendance_type,
                                        selectedDate: actual.date,
                                        eventName: actual.event_name || "",
                                        session_id: session_id,
                                        editMode: 'true',
                                    },
                                })
                            }
                        >

                            <Text style={styles.editButtonText}>
                                Edit Attendance
                            </Text>

                        </TouchableOpacity>

                    )}
                    {isAdmin && actual && records.length < 1000 && !uncertain && (

                        <TouchableOpacity
                            style={styles.deleteButton}
                            onPress={deleteSession}
                            disabled={deleting}
                        >

                            <Text style={styles.deleteButtonText}>
                                {deleting ? "Deleting..." : "Delete Session"}
                            </Text>

                        </TouchableOpacity>

                    )}
                </ScrollView>

            )}
        </View>

    );
}

const styles = StyleSheet.create({

    container: {
        flex: 1,
        backgroundColor: '#F5F5F5',
    },

    header: {
        paddingTop: 16,
        paddingBottom: 40,
        width: "100%", maxWidth: 760, alignSelf: "center",
        paddingHorizontal: 24,

        borderBottomLeftRadius: 34,
        borderBottomRightRadius: 34,
    },

    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
    },

    backButton: {
        width: 44,
        height: 44,

        borderRadius: 14,

        backgroundColor:
            'rgba(255,255,255,0.18)',

        justifyContent: 'center',
        alignItems: 'center',
    },

    headerTitle: {
        fontSize: rf(26),
        fontWeight: '800',
        color: '#fff',
    },

    headerSubtitle: {
        marginTop: 9,
        fontSize: 15,
        color: 'rgba(255,255,255,0.8)',
    },

    loaderContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },

    sectionCard: {
        backgroundColor: '#fff',

        borderRadius: 24,

        borderWidth: 1,

        padding: 20,

        marginBottom: 18,

        elevation: 4,

        shadowColor: '#000',
        shadowOpacity: 0.08,
        shadowRadius: 10,
    },

    sectionTitle: {
        fontSize: 18,
        fontWeight: '800',
        color: '#16162E',

        marginBottom: 16,
    },

    memberRow: {
        flexDirection: 'row',
        alignItems: 'center',

        paddingVertical: 12,
    },

    memberName: {
        flex: 1,
        fontSize: 16,
        color: '#16162E',
        marginLeft: 12,
    },
    emptyText: {
        textAlign: 'center',
        color: '#999',
        paddingVertical: 20,
    },

    presentDot: {
        width: 12,
        height: 12,

        borderRadius: 6,

        backgroundColor: '#37C978',
    },

    absentDot: {
        width: 12,
        height: 12,

        borderRadius: 6,

        backgroundColor: '#FF5B5B',
    },

    editButton: {
        backgroundColor: '#5B3DF5',
        minHeight: 56,
        borderRadius: 18,

        justifyContent: 'center',
        alignItems: 'center',

        marginTop: 20,
    },

    editButtonText: {
        color: '#fff',
        fontSize: 18,
        fontWeight: '800',
    },

    deleteButton: {
        backgroundColor: '#B91C1C',

        minHeight: 56,

        borderRadius: 18,

        justifyContent: 'center',
        alignItems: 'center',

        marginTop: 14,
    },

    deleteButtonText: {
        color: '#fff',
        fontSize: 18,
        fontWeight: '800',
    },

});