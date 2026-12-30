import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isAxiosError } from 'axios';
import { useAuth } from '../contexts/AuthContext';
import { useAppUpdates } from '../contexts/AppUpdateContext';
import { useTheme } from '../contexts/ThemeContext';
import { rf } from '../utils/fonts';
import api from '../services/api';
import { isNotificationId, targetHref, type NotificationTarget } from '../services/notificationRouting';

type Result = {
    key: string;
    target?: NotificationTarget;
    error?: string;
    unavailable?: boolean;
};
const readable = (value: unknown) => typeof value === 'string' && value.trim() ? value : '—';
const categoryLabel = (value: unknown) => {
    const name = readable(value);
    return name === '—' ? name : name.charAt(0).toUpperCase() + name.slice(1);
};
const dateLabel = (value: unknown) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return readable(value);
    const date = new Date(value + 'T00:00:00+05:30');
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata',
    });
};

export default function NotificationTargetScreen() {
    const router = useRouter();
    const { notification_id, app_update } = useLocalSearchParams<{ notification_id?: string; app_update?: string }>();
    const { user, hasPermission } = useAuth();
    const { theme } = useTheme();
    const { canCheck, checking, checkForUpdates } = useAppUpdates();
    const openedUpdate = useRef<string | null>(null);
    const insets = useSafeAreaInsets();
    const focused = useIsFocused();
    const userId = user?.user_id;
    const canManageMembers = hasPermission('members') || user?.role === 'admin';
    const key = String(userId ?? '') + ':' + String(notification_id ?? '');
    const [result, setResult] = useState<Result | null>(null);
    const [retry, setRetry] = useState(0);

    useFocusEffect(useCallback(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setResult(null);
        if (!userId || !isNotificationId(notification_id)) {
            setResult({ key, unavailable: true, error: 'This notification is no longer available.' });
            return () => controller.abort();
        }
        void (async () => {
            try {
                const { data } = await api.get<NotificationTarget>(
                    '/notifications/target/' + encodeURIComponent(notification_id),
                    { signal, timeout: 15000 },
                );
                if (signal.aborted) return;
                if (!data || typeof data.kind !== 'string' || typeof data.title !== 'string' ||
                    typeof data.message !== 'string') throw new Error('Invalid notification response');
                // A notification opened from the system tray is marked read too.
                // Failure to update read status must not block the destination.
                try {
                    await api.put('/notifications/read/' + encodeURIComponent(notification_id), {},
                        { signal, timeout: 3500 });
                } catch { /* best effort, inbox refresh can retry */ }
                if (signal.aborted) return;
                const destination = targetHref(data, canManageMembers);
                if (destination) {
                    router.replace(destination);
                    return;
                }
                setResult({ key, target: data });
            } catch (error) {
                if (signal.aborted) return;
                const unavailable = isAxiosError(error) && error.response?.status === 404;
                setResult({
                    key, unavailable,
                    error: unavailable
                        ? 'This notification may have expired or is not available for your account.'
                        : 'Unable to open the notification. Please try again.',
                });
            }
        })();
        return () => controller.abort();
    }, [userId, notification_id, key, canManageMembers, router, retry]));

    const current = result?.key === key ? result : null;
    const target = current?.target;
    // A push hint never grants access to a notification. If it has expired,
    // the same public release check is safe; no stored member data is shown.
    const isAppUpdate = target?.kind === 'app_update' ||
        (app_update === '1' && current?.unavailable === true && !!userId);
    const updateButton = isAppUpdate && (canCheck ?
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: checking, busy: checking }}
            disabled={checking} style={[styles.primary, { opacity: checking ? 0.65 : 1 }]} onPress={checkForUpdates}>
            {checking ? <ActivityIndicator color="white" /> : <Ionicons name="cloud-download-outline" size={20} color="white" />}
            <Text style={styles.primaryText}>{checking ? 'Checking for updates…' : 'Check for Updates'}</Text>
        </TouchableOpacity> : <View style={[styles.panel, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.body, { color: theme.subtitle }]}>Use the installed release APK to check for updates, or contact your administrator.</Text>
        </View>);
    useEffect(() => {
        if (!focused || !isAppUpdate || !canCheck || openedUpdate.current === key) return;
        openedUpdate.current = key;
        checkForUpdates();
    }, [focused, isAppUpdate, canCheck, key, checkForUpdates]);

    const attendance = target?.kind === 'attendance_record' ? target.attendance : undefined;
    const attendanceUnavailable = target?.kind === 'attendance_unavailable';
    const isAttendance = Boolean(attendance || attendanceUnavailable);
    const present = attendance?.status === 'present';
    const absent = attendance?.status === 'absent';
    const statusColor = present ? '#16A34A' : absent ? theme.danger : theme.accent;
    const back = () => router.canGoBack() ? router.back() : router.replace('/notifications');
    const panel = { backgroundColor: theme.card, borderColor: theme.border };

    return <View style={[styles.screen, { backgroundColor: theme.background }]}>
        {focused && <StatusBar style="light" />}
        <LinearGradient colors={['#2B145A', '#5B3DF5']} style={[styles.header, { paddingTop: insets.top + 16 }]}>
            <TouchableOpacity style={styles.back} accessibilityRole="button" accessibilityLabel="Go back" onPress={back}>
                <Ionicons name="arrow-back" size={24} color="white" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle}>{isAppUpdate ? 'App Update' : isAttendance ? 'My Attendance Details' : 'Notification Details'}</Text>
                <Text style={styles.headerSubtitle}>Vajihi Scout Mumbra</Text>
            </View>
        </LinearGradient>
        {!current ? <View style={styles.center}>
            <ActivityIndicator size="large" color={theme.accent} />
            <Text style={{ color: theme.subtitle, marginTop: 12 }}>Opening notification…</Text>
        </View> : <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 28 }}>
            {current.error ? <View style={[styles.panel, panel]}>
                <Ionicons name="information-circle-outline" size={32} color={theme.accent} />
                <Text style={[styles.title, { color: theme.title }]}>{isAppUpdate ? "Check the latest release" : "Notification unavailable"}</Text>
                <Text style={[styles.body, { color: theme.subtitle }]}>{isAppUpdate ? "This notice is no longer available, but you can still check for the latest verified release." : current.error}</Text>
                {!current.unavailable && <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={() => setRetry(v => v + 1)}>
                    <Text style={styles.primaryText}>Try again</Text>
                </TouchableOpacity>}
            </View> : target && <>
                {attendance && <View style={[styles.panel, panel]}>
                    <View style={styles.statusRow}>
                        <Ionicons name={present ? 'checkmark-circle' : absent ? 'close-circle' : 'calendar-outline'} size={44} color={statusColor} />
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.label, { color: theme.subtitle }]}>Current attendance status</Text>
                            <Text style={[styles.status, { color: statusColor }]}>{categoryLabel(attendance.status)}</Text>
                        </View>
                    </View>
                    <View style={[styles.rule, { backgroundColor: theme.border }]} />
                    {[
                        ['Event', readable(attendance.event_name)],
                        ['Attendance type', categoryLabel(attendance.attendance_type)],
                        ['Date', dateLabel(attendance.date)],
                    ].map(([label, value]) => <View key={label} style={styles.field}>
                        <Text style={[styles.label, { color: theme.subtitle }]}>{label}</Text>
                        <Text style={[styles.value, { color: theme.title }]}>{value}</Text>
                    </View>)}
                </View>}
                {attendanceUnavailable && <View style={[styles.panel, panel]}>
                    <Text style={[styles.title, { color: theme.title }]}>Record no longer available</Text>
                    <Text style={[styles.body, { color: theme.subtitle }]}>The original attendance record may have been removed. Check your current attendance history.</Text>
                </View>}
                <View style={[styles.panel, panel]}>
                    <Ionicons name={isAppUpdate ? 'cloud-download-outline' : isAttendance ? 'calendar-outline' : 'notifications-outline'} size={28} color={theme.accent} />
                    <Text style={[styles.title, { color: theme.title }]}>{target.title}</Text>
                    <Text style={[styles.body, { color: theme.subtitle }]}>{target.message}</Text>
                    {attendance && <Text style={[styles.label, { color: theme.subtitle }]}>This message reflects the original update. The status above is the latest saved record.</Text>}
                </View>
                {isAttendance && <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={() => router.replace('/(tabs)/attendance')}>
                    <Text style={styles.primaryText}>View all attendance</Text>
                    <Ionicons name="chevron-forward" size={20} color="white" />
                </TouchableOpacity>}
            </>}
            {updateButton}
            <TouchableOpacity accessibilityRole="button" style={[styles.secondary, { borderColor: theme.border }]} onPress={() => router.replace('/notifications')}>
                <Text style={[styles.secondaryText, { color: theme.accent }]}>Back to notifications</Text>
            </TouchableOpacity>
        </ScrollView>}
    </View>;
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingBottom: 24, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
    back: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
    headerTitle: { color: '#fff', fontSize: rf(23), fontWeight: '800' },
    headerSubtitle: { color: 'rgba(255,255,255,0.80)', fontSize: rf(13), marginTop: 5 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
    panel: { borderWidth: 1, borderRadius: 24, padding: 20, marginBottom: 16, gap: 10 },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    status: { fontSize: rf(25), fontWeight: '800', marginTop: 3 },
    label: { fontSize: rf(12), lineHeight: rf(18) },
    value: { fontSize: rf(17), fontWeight: '700', marginTop: 3 },
    field: { marginTop: 6 },
    rule: { height: StyleSheet.hairlineWidth, marginVertical: 8 },
    title: { fontSize: rf(19), fontWeight: '800' },
    body: { fontSize: rf(14), lineHeight: rf(21) },
    primary: { marginVertical: 8, padding: 16, minHeight: 48, borderRadius: 16, backgroundColor: '#5B3DF5', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
    primaryText: { color: '#fff', fontSize: rf(15), fontWeight: '700' },
    secondary: { borderWidth: 1, borderRadius: 16, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 14, marginTop: 8 },
    secondaryText: { fontSize: rf(14), fontWeight: '700' },
});
