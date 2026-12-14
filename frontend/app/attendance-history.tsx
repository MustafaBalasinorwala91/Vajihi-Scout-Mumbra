import React, { useCallback, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { View, Text, FlatList, StyleSheet, RefreshControl, TouchableOpacity, ActivityIndicator, Alert, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import api from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { rf } from '../utils/fonts';

type Session = { session_id: string; date: string; attendance_type: string; event_name?: string; present: number; absent: number };
export default function AttendanceHistoryScreen() {
    const [history, setHistory] = useState<Session[]>([]);
    const [refreshing, setRefreshing] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [exporting, setExporting] = useState(false);
    const exportLock = useRef(false);
    const request = useRef<AbortController | null>(null);
    const router = useRouter();
    const { user } = useAuth();
    const { theme, darkMode } = useTheme();
    const insets = useSafeAreaInsets();
    const isFocused = useIsFocused();
    const { type } = useLocalSearchParams<{ type: string }>();
    const valid = typeof type === 'string' && ['practice', 'khidmat', 'duties'].includes(type);
    const canManageAttendance = user?.role === 'admin' || !!user?.permissions?.attendance;
    const formatDate = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const loadHistory = useCallback(async (refresh = false) => {
        request.current?.abort();
        const controller = new AbortController(); request.current = controller;
        setError(''); setHistory([]); setLoading(!refresh); setRefreshing(refresh);
        try {
            if (!user?.user_id || !valid) throw new Error('Invalid attendance category');
            const { data } = await api.get(`/attendance/history/${type}`, { signal: controller.signal });
            if (!Array.isArray(data) || data.some(r => !r.session_id || r.attendance_type !== type || typeof r.date !== 'string' || !Number.isFinite(r.present) || !Number.isFinite(r.absent)) || new Set(data.map(r => r.session_id)).size !== data.length) throw new Error('Invalid history');
            if (!controller.signal.aborted) setHistory(data);
        } catch { if (!controller.signal.aborted) setError('Unable to load attendance history. Pull down to retry.'); }
        finally { if (!controller.signal.aborted) { setLoading(false); setRefreshing(false); } }
    }, [type, valid, user?.user_id]);
    useFocusEffect(useCallback(() => { void loadHistory(); return () => request.current?.abort(); }, [loadHistory]));
    const handleExport = async () => {
        if (!canManageAttendance || !valid || exportLock.current) return;
        exportLock.current = true; setExporting(true);
        try {
            const filename = `attendance_${type}.xlsx`;
            if (Platform.OS === 'web') {
                const { data } = await api.get('/attendance/export', { params: { attendance_type: type }, responseType: 'blob' });
                const url = URL.createObjectURL(data);
                const link = document.createElement('a'); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
            } else {
                const token = await AsyncStorage.getItem('session_token');
                if (!token || !FileSystem.cacheDirectory || !await Sharing.isAvailableAsync()) throw new Error('Export unavailable');
                const base = api.defaults.baseURL;
                if (!base) throw new Error('Missing API URL');
                const result = await FileSystem.downloadAsync(`${base.replace(/\/$/, '')}/attendance/export?attendance_type=${encodeURIComponent(type)}`, `${FileSystem.cacheDirectory}${Date.now()}_${filename}`, { headers: { Authorization: `Bearer ${token}` } });
                if (result.status !== 200) { await FileSystem.deleteAsync(result.uri, { idempotent: true }); throw new Error('Export failed'); }
                await Sharing.shareAsync(result.uri, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            }
        } catch { if (Platform.OS === 'web') globalThis.alert('Failed to export attendance'); else Alert.alert('Export failed', 'Unable to export attendance. Please try again.'); }
        finally { exportLock.current = false; setExporting(false); }
    };
    const onRefresh = () => void loadHistory(true);
    return (
        <View
            style={[
                styles.container,
                { backgroundColor: theme.background },
            ]}
        >

            {isFocused && <StatusBar style="light" />}

            <LinearGradient
                colors={['#2B145A', '#5B3DF5']}
                style={[styles.header, { paddingTop: insets.top + 16 }]}
            >

                <View style={styles.headerTop}>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={styles.backButton}
                        onPress={() => router.back()}
                    >
                        <Ionicons
                            name="arrow-back"
                            size={22}
                            color="#fff"
                        />
                    </TouchableOpacity>

                    <View style={styles.headerTextWrapper}>
                        <Text
                            style={styles.headerTitle}
                        >
                            Attendance History
                        </Text>

                        <Text
                            style={styles.headerSubtitle}
                        >
                            {canManageAttendance
                                ? 'View all saved attendance records'
                                : 'View saved attendance records'}
                        </Text>
                    </View>

                    {canManageAttendance && (
                        <TouchableOpacity
                            style={styles.exportButton}
                            onPress={handleExport}
                            disabled={exporting}
                        >
                            <Ionicons
                                name={exporting ? "time-outline" : "download-outline"}
                                size={22}
                                color="#fff"
                            />
                        </TouchableOpacity>
                    )}

                </View>
            </LinearGradient>

            <FlatList
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        colors={['#5B3DF5']}
                        tintColor="#5B3DF5"
                    />
                }
                data={history}
                ListEmptyComponent={loading ? <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} size="large" /> : error ? <TouchableOpacity onPress={() => void loadHistory()} style={styles.emptyContainer}><Text style={{ color: theme.danger, textAlign: "center", padding: 20 }}>{error}</Text></TouchableOpacity> :
                    <View style={styles.emptyContainer}>
                        <Ionicons
                            name="calendar-outline"
                            size={70}
                            color="#C7C7C7"
                        />

                        <Text
                            style={[
                                styles.emptyTitle,
                                { color: theme.title },
                            ]}
                        >
                            No Attendance History
                        </Text>

                        <Text
                            style={[
                                styles.emptySubtitle,
                                { color: theme.subtitle },
                            ]}
                        >
                            No attendance records found.
                        </Text>
                    </View>
                }

                keyExtractor={(item) =>
                    item.session_id
                }

                contentContainerStyle={{
                    flexGrow: 1,
                    paddingTop: 22,
                    paddingBottom: 40 + insets.bottom,
                    width: "100%", maxWidth: 760, alignSelf: "center",
                }}

                showsVerticalScrollIndicator={false}

                renderItem={({ item }) => (

                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                            styles.card,
                            {
                                backgroundColor: theme.card,
                                borderColor: theme.border, elevation: darkMode ? 0 : 4, shadowOpacity: darkMode ? 0 : 0.08,
                            },
                        ]}
                        onPress={() =>
                            router.push({
                                pathname: '/attendance-details',
                                params: {
                                    session_id: item.session_id,
                                    type: item.attendance_type,
                                    date: item.date,
                                    event_name: item.event_name || '',
                                },
                            })
                        }
                    >

                        <View style={styles.topRow}>

                            <View style={{ flex: 1, minWidth: 0 }}>
                                <Text
                                    style={[
                                        styles.date,
                                        { color: theme.title },
                                    ]}
                                >
                                    {formatDate(item.date)}
                                </Text>

                                {item.event_name ? (
                                    <Text
                                        style={{
                                            marginTop: 4,
                                            color: theme.subtitle,
                                            fontSize: 14,
                                        }}
                                    >
                                        {item.event_name}
                                    </Text>
                                ) : null}
                            </View>

                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <View style={[styles.typeBadge, { backgroundColor: theme.iconBackground }]}>
                                    <Text style={[styles.typeText, { color: theme.accent }]}>
                                        {item.attendance_type}
                                    </Text>
                                </View>

                                <Ionicons
                                    name="chevron-forward"
                                    size={22}
                                    color="#B0B0B0"
                                    style={{ marginLeft: 8 }}
                                />
                            </View>
                        </View>

                        <View style={styles.statsRow}>

                            <View style={styles.statBox}>

                                <View
                                    style={[
                                        styles.dot,
                                        {
                                            backgroundColor: '#37C978',
                                        },
                                    ]}
                                />

                                <Text style={[styles.present, { color: theme.success }]}>
                                    Present: {item.present}
                                </Text>

                            </View>

                            <View style={styles.statBox}>

                                <View
                                    style={[
                                        styles.dot,
                                        {
                                            backgroundColor: '#FF5B5B',
                                        },
                                    ]}
                                />

                                <Text style={[styles.absent, { color: theme.danger }]}>
                                    Absent: {item.absent}
                                </Text>

                            </View>

                        </View>

                    </TouchableOpacity>
                )
                }
            />

        </View>
    );
}

const styles = StyleSheet.create({

    container: {
        flex: 1,
        backgroundColor: '#F5F5F5',
    },
    content: {
        flex: 1,
        backgroundColor: '#F5F5F5',

        marginTop: -20,

        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
    },

    header: {
        paddingTop: 16,
        paddingBottom: 40,
        paddingHorizontal: 24,

        borderBottomLeftRadius: 34,
        borderBottomRightRadius: 34,
    },
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
    },

    headerTextWrapper: {
        flex: 1,
        marginLeft: 16,
    },
    headerTitle: {
        fontSize: rf(24),
        fontWeight: '800',
        color: '#fff',
    },

    headerSubtitle: {
        marginTop: 9,
        fontSize: 15,
        color: 'rgba(255,255,255,0.8)',
    },

    backButton: {
        width: 48,
        height: 48,

        borderRadius: 16,

        backgroundColor: 'rgba(255,255,255,0.18)',

        justifyContent: 'center',
        alignItems: 'center',

        marginTop: 2,
    },

    card: {
        backgroundColor: '#fff',

        marginHorizontal: 20,
        marginBottom: 18,

        borderRadius: 28,
        borderWidth: 1,
        borderColor: '#F3F0FF',

        padding: 22,

        shadowColor: '#000',
        shadowOpacity: 0.08,
        shadowRadius: 10,

        elevation: 4,
    },

    topRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },

    date: {
        fontSize: rf(20),
        fontWeight: '800',
        color: '#16162E',
    },

    typeBadge: {
        backgroundColor: '#EEE9FF',

        paddingHorizontal: 14,
        paddingVertical: 8,

        borderRadius: 16,
    },

    typeText: {
        color: '#5B3DF5',
        fontWeight: '700',
        textTransform: 'capitalize',
    },

    statsRow: {
        marginTop: 26,
        gap: 14,
    },

    statBox: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    emptyContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
    },

    emptyTitle: {
        fontSize: 20,
        fontWeight: '700',
        color: '#16162E',
        marginTop: 12,
    },

    emptySubtitle: {
        color: '#777',
        marginTop: 6,
    },

    dot: {
        width: 12,
        height: 12,
        borderRadius: 20,
        marginRight: 10,
    },

    present: {
        color: '#37C978',
        fontSize: 17,
        fontWeight: '700',
    },

    absent: {
        color: '#FF5B5B',
        fontSize: 17,
        fontWeight: '700',
    },
    exportButton: {
        width: 48,
        height: 48,

        borderRadius: 20,

        backgroundColor: 'rgba(255,255,255,0.18)',

        justifyContent: 'center',
        alignItems: 'center',

        marginLeft: 12,
    },
});