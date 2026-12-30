import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, StyleSheet, StatusBar, RefreshControl, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { wp, hp } from '../utils/responsive';
import { rf } from '../utils/fonts';
import api from '../services/api';
import { isAnnouncementId } from '../services/announcements';
import { localNotificationHref } from '../services/notificationRouting';

type Notification = { notification_id: string; title: string; message: string; created_at: string; announcement_id?: string | null; notification_kind?: string | null };
function isNotification(value: unknown): value is Notification {
    if (!value || typeof value !== 'object') return false;
    const n = value as Partial<Notification>;
    return typeof n.notification_id === 'string' && !!n.notification_id && typeof n.title === 'string' && typeof n.message === 'string' && typeof n.created_at === 'string';
}
function dateLabel(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
}
export default function NotificationsScreen() {
    const router = useRouter();
    const { user } = useAuth();
    const { theme, darkMode } = useTheme();
    const insets = useSafeAreaInsets();
    const focused = useIsFocused();
    const styles = useMemo(() => createStyles(theme, darkMode), [theme, darkMode]);
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState('');
    const [readError, setReadError] = useState(false);
    const request = useRef<AbortController | null>(null);
    const load = useCallback(async (refresh = false) => {
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        const { signal } = controller;
        setError(''); setReadError(false); setRefreshing(refresh); setLoading(!refresh);
        try {
            if (!user?.user_id) throw new Error('Authentication required');
            const { data } = await api.get('/notifications/my', { signal });
            if (signal.aborted) return;
            if (!Array.isArray(data) || !data.every(isNotification) || new Set(data.map(n => n.notification_id)).size !== data.length) throw new Error('Invalid notification response');
            const sorted = [...data].sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
            setNotifications(sorted);
            if (sorted.length) {
                try { await api.put('/notifications/read-all', {}, { signal }); }
                catch { if (!signal.aborted) setReadError(true); }
            }
        } catch { if (!signal.aborted) setError('Unable to load notifications. Please try again.'); }
        finally { if (!signal.aborted) { setLoading(false); setRefreshing(false); } }
    }, [user?.user_id]);
    useFocusEffect(useCallback(() => {
        setNotifications([]);
        void load();
        return () => request.current?.abort();
    }, [load]));
    return (
        <View style={styles.container}>
            {focused && <StatusBar barStyle="light-content" />}
            <LinearGradient colors={['#2B145A', '#5B3DF5']} style={[styles.header, { paddingTop: insets.top + 12 }]}>
                <View style={styles.headerTop}>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" activeOpacity={0.8} style={styles.backButton} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}>
                        <Ionicons name="arrow-back" size={22} color="#fff" />
                    </TouchableOpacity>
                    <View style={styles.headerTextWrapper}>
                        <Text style={styles.headerTitle}>Notifications</Text>
                        <Text style={styles.headerSubtitle}>Latest updates and notifications</Text>
                    </View>
                </View>
            </LinearGradient>
            {loading ? <View style={styles.loadingContainer}><ActivityIndicator size="large" color={theme.accent} /></View> : (
                <FlatList data={notifications} keyExtractor={item => item.notification_id} showsVerticalScrollIndicator={false}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} colors={[theme.accent]} tintColor={theme.accent} />}
                    contentContainerStyle={{ paddingTop: 20, paddingBottom: 40 + insets.bottom }}
                    ListHeaderComponent={error || readError ? <TouchableOpacity accessibilityRole="button" onPress={() => void load(true)} style={[styles.card, { backgroundColor: theme.warningBackground }]}><Text style={{ color: theme.warning, flex: 1 }}>{error || 'Notifications loaded, but read status could not be confirmed.'} Tap to retry.</Text></TouchableOpacity> : null}
                    ListEmptyComponent={!error ? <View style={styles.emptyWrapper}><Ionicons name="notifications-off-outline" size={70} color={theme.subtitle} /><Text style={styles.emptyTitle}>No Notifications Yet</Text><Text style={styles.emptySubtext}>Organization updates will appear here</Text></View> : null}
                    renderItem={({ item }) => <TouchableOpacity style={styles.card}
                        activeOpacity={0.8}
                        disabled={!localNotificationHref(item.notification_id, item.announcement_id)}
                        accessibilityRole={localNotificationHref(item.notification_id, item.announcement_id) ? 'button' : undefined}
                        onPress={() => {
                            const destination = localNotificationHref(item.notification_id, item.announcement_id);
                            if (destination) router.push(destination);
                        }}>
                        <View style={styles.iconContainer}><Text style={styles.icon}>{item.notification_kind === 'app_release' ? '⬇️' : isAnnouncementId(item.announcement_id) ? '📢' : item.title.includes('Attendance') ? '📅' : item.title.includes('Fee') ? '💰' : item.title.includes('Permission') ? '🛡' : item.title.includes('Profile') ? '👤' : '🔔'}</Text></View>
                        <View style={styles.content}><Text style={styles.cardTitle}>{item.title}</Text><Text style={styles.message}>{item.message}</Text><Text style={styles.timeText}>{dateLabel(item.created_at)}</Text>
                            {localNotificationHref(item.notification_id, item.announcement_id) && <Text style={{ color: theme.accent, fontWeight: '700', marginTop: 8 }}>{item.notification_kind === 'app_release' ? 'Check for Updates ›' : isAnnouncementId(item.announcement_id) ? 'Open announcement ›' : 'View details ›'}</Text>}
                        </View>
                    </TouchableOpacity>}
                />
            )}
        </View>
    );
}

const createStyles = (theme: ReturnType<typeof useTheme>['theme'], darkMode: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: theme.background,
    },

    header: {
        paddingTop: 12,
        paddingBottom: hp(3.5),
        paddingHorizontal: wp(6),

        borderBottomLeftRadius: wp(8),
        borderBottomRightRadius: wp(8),
    },

    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
    },

    headerTextWrapper: {
        flex: 1,
        marginLeft: wp(4),
    },

    headerTitle: {
        fontSize: rf(26),
        fontWeight: '800',
        color: '#fff',
    },

    headerSubtitle: {
        marginTop: hp(0.5),
        fontSize: rf(14),
        color: 'rgba(255,255,255,0.8)',
    },

    backButton: {
        width: Math.max(44, wp(11)),
        height: Math.max(44, wp(11)),

        borderRadius: wp(3.5),

        backgroundColor: 'rgba(255,255,255,0.18)',

        justifyContent: 'center',
        alignItems: 'center',
    },

    card: {
        backgroundColor: theme.card,

        overflow: 'hidden',

        marginHorizontal: wp(5),
        marginBottom: hp(2),

        borderWidth: 1,
        borderColor: theme.border,

        borderRadius: wp(7),

        padding: wp(5),

        flexDirection: 'row',
        alignItems: 'flex-start',

        shadowColor: '#000',
        shadowOpacity: darkMode ? 0 : 0.08,
        shadowRadius: 10,

        elevation: darkMode ? 0 : 4,
    },

    iconContainer: {
        width: wp(14),
        height: wp(14),

        borderRadius: wp(5),

        backgroundColor: theme.iconBackground,

        justifyContent: 'center',
        alignItems: 'center',

        marginRight: wp(4),
    },

    icon: {
        fontSize: rf(20),
    },

    content: {
        flex: 1,
    },

    emptyWrapper: {
        marginTop: hp(12),
        paddingHorizontal: wp(8),
        alignItems: 'center',
    },

    emptyTitle: {
        marginTop: hp(2),
        fontSize: rf(18),
        fontWeight: '700',
        color: theme.title,
        textAlign: 'center',
    },

    emptySubtext: {
        marginTop: hp(1),
        fontSize: rf(13),
        textAlign: 'center',
        color: theme.subtitle,
    },

    cardTitle: {
        fontSize: rf(16),
        fontWeight: '800',
        color: theme.title,
    },

    message: {
        marginTop: hp(1),

        color: theme.subtitle,

        fontSize: rf(14),
        lineHeight: rf(20),

        flexShrink: 1,
    },

    timeText: {
        marginTop: hp(1),
        fontSize: rf(11),
        color: theme.subtitle,
    },

    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
});