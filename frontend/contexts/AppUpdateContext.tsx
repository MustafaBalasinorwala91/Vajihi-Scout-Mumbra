import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
    ActivityIndicator, AppState, Image, Linking, Modal, Platform, ScrollView,
    StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { useTheme } from './ThemeContext';
import api from '../services/api';
import { rf } from '../utils/fonts';
import {
    installedCode, isOfficialBuildUrl, isRequiredRelease, releaseChannel,
    requiresNewBinary, validateRelease, type AndroidRelease,
} from '../services/appUpdatePolicy';

const LOGO = require('../assets/logo/vajihi-scout-logo.png');
const SNOOZE_MS = 24 * 60 * 60 * 1000;
const AUTO_INTERVAL_MS = 30 * 60 * 1000;
type Dialog =
    | { kind: 'native'; release: AndroidRelease; required: boolean }
    | { kind: 'otaReady' }
    | { kind: 'notice'; title: string; message: string };
type Mode = 'auto' | 'manual' | 'recheck';

type Context = {
    version: string;
    build: string | null;
    canCheck: boolean;
    checking: boolean;
    checkForUpdates: () => void;
};

const AppUpdateContext = createContext<Context | null>(null);

export function useAppUpdates() {
    const context = useContext(AppUpdateContext);
    if (!context) throw new Error('AppUpdateProvider is missing');
    return context;
}

// The native OTA hook is mounted only on real production Android builds;
// browsers, Expo Go, and the OTA-disabled test APK never subscribe to it.
function OtaPendingObserver({ report }: { report: (pending: boolean) => void }) {
    const { isUpdatePending } = Updates.useUpdates();
    useEffect(() => { report(isUpdatePending); }, [isUpdatePending, report]);
    return null;
}

export function AppUpdateProvider({ children, autoCheckEnabled }: { children: ReactNode; autoCheckEnabled: boolean }) {
    const { theme, loadingTheme } = useTheme();
    const insets = useSafeAreaInsets();
    const expoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
    const nativeAndroid = Platform.OS === 'android' && !expoGo && !__DEV__;
    const channel = releaseChannel(Constants.expoConfig?.extra?.vajihiPushTest === true, Updates.channel);
    const actualCode = installedCode(Application.nativeBuildVersion);
    const version = nativeAndroid
        ? Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? 'Unknown'
        : Constants.expoConfig?.version ?? 'Unknown';
    const canCheck = nativeAndroid && channel !== null && actualCode !== null;
    const build = nativeAndroid ? Application.nativeBuildVersion : null;
    const pendingRef = useRef(false);
    const reportPending = useCallback((pending: boolean) => { pendingRef.current = pending; }, []);
    const safeRef = useRef(autoCheckEnabled);
    safeRef.current = autoCheckEnabled;

    const [dialog, setDialogState] = useState<Dialog | null>(null);
    const dialogRef = useRef<Dialog | null>(null);
    const setDialog = useCallback((value: Dialog | null) => {
        dialogRef.current = value;
        setDialogState(value);
    }, []);
    const [checking, setChecking] = useState(false);
    const [opening, setOpening] = useState(false);
    const [actionError, setActionError] = useState('');
    const running = useRef(false);
    const manualPending = useRef(false);
    const actionBusy = useRef(false);
    const mounted = useRef(false);
    const lastAuto = useRef(0);
    const request = useRef<AbortController | null>(null);
    const localSnooze = useRef<{ versionCode: number; until: number } | null>(null);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            request.current?.abort();
        };
    }, []);

    const notify = useCallback((title: string, message: string) => {
        setDialog({ kind: 'notice', title, message });
    }, [setDialog]);

    const snoozeKey = 'vajihi_app_update_snooze_v1:' + channel + ':' + actualCode;

    const performCheck = useCallback(async function performCheck(mode: Mode) {
        if (!canCheck || !channel || actualCode === null || actionBusy.current) return;
        if (running.current) {
            // A notification tap must not be lost to a background startup check.
            if (mode === 'manual') manualPending.current = true;
            return;
        }
        if (mode === 'auto') {
            if (!safeRef.current || dialogRef.current || AppState.currentState !== 'active') return;
            if (Date.now() - lastAuto.current < AUTO_INTERVAL_MS) return;
            lastAuto.current = Date.now();
        }
        running.current = true;
        setChecking(true);
        setActionError('');
        const controller = new AbortController();
        request.current = controller;
        const { signal } = controller;

        try {
            const response = await api.get('/app/android-release', {
                params: { channel }, timeout: 8000, signal,
            });
            const release = validateRelease(response.data, channel);
            if (!mounted.current || signal.aborted) return;
            if (mode === 'auto' && (!safeRef.current || AppState.currentState !== 'active')) {
                // Try again if the user reaches a safe screen, without
                // interrupting a scan or an unsaved attendance form.
                lastAuto.current = 0;
                return;
            }
            if (release && requiresNewBinary(release, actualCode)) {
                const required = isRequiredRelease(release, actualCode);
                if (mode === 'auto' && !required) {
                    let saved = localSnooze.current;
                    if (!saved) {
                        try {
                            const raw = await AsyncStorage.getItem(snoozeKey);
                            if (raw) saved = JSON.parse(raw);
                        } catch { /* No saved reminder; the update is still optional. */ }
                    }
                    if (saved && saved.versionCode === release.version_code &&
                        typeof saved.until === 'number' && saved.until > Date.now() &&
                        saved.until <= Date.now() + SNOOZE_MS) return;
                }
                if (!mounted.current || signal.aborted) return;
                if (mode === 'auto' && (!safeRef.current || AppState.currentState !== 'active')) {
                    lastAuto.current = 0;
                    return;
                }
                setDialog({ kind: 'native', release, required });
                return;
            }
            // Existing Expo startup OTA checks remain unchanged. A manual
            // Settings check can additionally download a compatible update.
            if (mode === 'auto') return;
            if (mode === 'recheck') {
                setDialog(null);
                return;
            }
            if (channel === 'production' && Updates.isEnabled) {
                if (pendingRef.current) {
                    setDialog({ kind: 'otaReady' });
                    return;
                }
                const available = await Updates.checkForUpdateAsync();
                if (!mounted.current || signal.aborted) return;
                if (available.isAvailable) {
                    const fetched = await Updates.fetchUpdateAsync();
                    if (!mounted.current || signal.aborted) return;
                    if (fetched.isNew || pendingRef.current) {
                        setDialog({ kind: 'otaReady' });
                        return;
                    }
                    notify('Update checked', 'No new update was downloaded. A previously downloaded update can apply when you reopen the app.');
                    return;
                }
            }
            notify('No newer update found', channel === 'push-test'
                ? 'No newer test APK has been announced.'
                : 'No newer compatible update or APK is currently announced.');
        } catch {
            // A network outage or invalid metadata must not lock anyone out.
            if (mounted.current && !signal.aborted && mode !== 'auto') {
                notify('Update check unavailable', 'Unable to verify the latest release. You may continue using the app and check again later.');
            }
        } finally {
            if (request.current === controller) request.current = null;
            running.current = false;
            if (mounted.current) setChecking(false);
            const requested = manualPending.current;
            manualPending.current = false;
            if (requested && mounted.current && !signal.aborted && !dialogRef.current) {
                void performCheck('manual');
            }
        }
    }, [actualCode, canCheck, channel, notify, setDialog, snoozeKey]);

    const checkForUpdates = useCallback(() => { void performCheck('manual'); }, [performCheck]);

    useEffect(() => {
        if (!canCheck || loadingTheme || !autoCheckEnabled) return;
        const onActive = () => { void performCheck('auto'); };
        const timer = setTimeout(onActive, 1200);
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') onActive();
        });
        return () => {
            clearTimeout(timer);
            subscription.remove();
        };
    }, [autoCheckEnabled, canCheck, loadingTheme, performCheck]);

    const remindLater = useCallback((release: AndroidRelease) => {
        const reminder = { versionCode: release.version_code, until: Date.now() + SNOOZE_MS };
        localSnooze.current = reminder;
        void AsyncStorage.setItem(snoozeKey, JSON.stringify(reminder)).catch(() => {});
        setDialog(null);
    }, [setDialog, snoozeKey]);

    const dismiss = () => {
        if (checking || opening) return;
        if (dialog?.kind === 'native') {
            if (!dialog.required) remindLater(dialog.release);
        } else {
            setDialog(null);
        }
    };

    const openRelease = async (release: AndroidRelease, required: boolean) => {
        if (actionBusy.current || running.current || !isOfficialBuildUrl(release.download_url) ||
            release.channel !== channel || actualCode === null || !requiresNewBinary(release, actualCode)) return;
        actionBusy.current = true;
        setOpening(true);
        setActionError('');
        try {
            // Open only the known official EAS project build page. Android
            // installation is left to the system and the member's consent.
            await Linking.openURL(release.download_url);
            if (mounted.current && !required) remindLater(release);
        } catch {
            if (mounted.current) setActionError('Unable to open the official download page. Please try again.');
        } finally {
            actionBusy.current = false;
            if (mounted.current) setOpening(false);
        }
    };

    const restart = async () => {
        if (actionBusy.current || running.current || !Updates.isEnabled || channel !== 'production') return;
        actionBusy.current = true;
        setOpening(true);
        setActionError('');
        try { await Updates.reloadAsync(); }
        catch {
            if (mounted.current) setActionError('Could not restart. Close and reopen the app to apply the downloaded update.');
        } finally {
            actionBusy.current = false;
            if (mounted.current) setOpening(false);
        }
    };

    const nativeRelease = dialog?.kind === 'native' ? dialog.release : null;
    const required = dialog?.kind === 'native' && dialog.required;
    const busy = checking || opening;
    const ctaText = nativeRelease ? 'Update Now' : dialog?.kind === 'otaReady' ? 'Restart App' : 'OK';
    const title = nativeRelease ? required ? 'Update Required' : 'New Update Available'
        : dialog?.kind === 'otaReady' ? 'Update Ready' : dialog?.kind === 'notice' ? dialog.title : '';
    const message = nativeRelease ? 'A newer version of Vajihi Scout Mumbra is available.'
        : dialog?.kind === 'otaReady' ? 'The latest compatible update is downloaded. Restart when you are ready to apply it.'
        : dialog?.kind === 'notice' ? dialog.message : '';

    return <AppUpdateContext.Provider value={{
        version, build, canCheck, checking, checkForUpdates,
    }}>
        {canCheck && channel === 'production' && Updates.isEnabled && <OtaPendingObserver report={reportPending} />}
        {children}
        <Modal visible={dialog !== null} transparent animationType="fade" onRequestClose={dismiss}>
            <View style={[styles.overlay, { backgroundColor: theme.overlay, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18 }]}>
                <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={{ flexGrow: 0 }}>
                        <LinearGradient colors={['#24134D', '#5431A6']} style={styles.hero}>
                            <Image source={LOGO} style={styles.logo} resizeMode="contain" accessible={false} />
                            <Text style={styles.brand}>VAJIHI SCOUT MUMBRA</Text>
                            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
                            {nativeRelease && <View style={styles.versionPill}>
                                <Ionicons name="sparkles" size={15} color="#F4D58A" />
                                <Text style={styles.versionPillText}>Version {nativeRelease.version}</Text>
                            </View>}
                        </LinearGradient>
                        <View style={styles.body}>
                            <Text style={[styles.message, { color: theme.title }]}>{message}</Text>
                            {nativeRelease && <>
                                <Text style={[styles.muted, { color: theme.subtitle }]}>Installed: {version} · Build {build ?? '—'}</Text>
                                {nativeRelease.release_notes.length > 0 && <View style={[styles.notes, { backgroundColor: theme.input, borderColor: theme.border }]}>
                                    <Text style={[styles.notesTitle, { color: theme.title }]}>What's new</Text>
                                    {nativeRelease.release_notes.map((note, index) => <View key={index} style={styles.noteRow}>
                                        <Ionicons name="checkmark-circle-outline" size={18} color={theme.accent} />
                                        <Text style={[styles.noteText, { color: theme.subtitle }]}>{note}</Text>
                                    </View>)}
                                </View>}
                                <Text style={[styles.muted, { color: theme.subtitle }]}>Update Now opens the official download page. Download the APK and confirm installation on your device.</Text>
                            </>}
                            {actionError !== '' && <Text accessibilityLiveRegion="polite" style={[styles.message, { color: theme.danger }]}>{actionError}</Text>}
                            <TouchableOpacity accessibilityRole="button" disabled={busy} style={[styles.primary, { opacity: busy ? 0.65 : 1 }]} onPress={() => {
                                if (nativeRelease) void openRelease(nativeRelease, required);
                                else if (dialog?.kind === 'otaReady') void restart();
                                else dismiss();
                            }}>
                                {busy ? <ActivityIndicator color="#fff" /> : <>
                                    <Ionicons name={nativeRelease ? 'download-outline' : dialog?.kind === 'otaReady' ? 'refresh-outline' : 'checkmark-circle-outline'} color="#fff" size={21} />
                                    <Text style={styles.primaryText}>{ctaText}</Text>
                                </>}
                            </TouchableOpacity>
                            {nativeRelease && <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.secondary}
                                onPress={() => required ? void performCheck('recheck') : dismiss()}>
                                <Text style={[styles.secondaryText, { color: theme.accent }]}>{required ? 'Check again' : 'Remind me later'}</Text>
                            </TouchableOpacity>}
                            {dialog?.kind === 'otaReady' && <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.secondary} onPress={dismiss}>
                                <Text style={[styles.secondaryText, { color: theme.accent }]}>Restart later</Text>
                            </TouchableOpacity>}
                        </View>
                    </ScrollView>
                </View>
            </View>
        </Modal>
    </AppUpdateContext.Provider>;
}

const styles = StyleSheet.create({
    overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
    panel: { width: '100%', maxWidth: 440, maxHeight: '100%', borderRadius: 28, borderWidth: 1, overflow: 'hidden' },
    hero: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 24, paddingBottom: 22, gap: 8 },
    logo: { width: 70, height: 80 },
    brand: { color: '#F4D58A', fontWeight: '800', letterSpacing: 1.4, fontSize: rf(12), textAlign: 'center' },
    title: { color: '#fff', fontSize: rf(23), fontWeight: '800', textAlign: 'center' },
    versionPill: { borderRadius: 20, marginTop: 4, borderColor: 'rgba(244,213,138,0.45)', borderWidth: 1, paddingHorizontal: 14, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 6 },
    versionPillText: { color: '#F4D58A', fontWeight: '700', fontSize: rf(13) },
    body: { padding: 20, gap: 12 },
    message: { fontSize: rf(15), lineHeight: rf(22), textAlign: 'center' },
    muted: { fontSize: rf(12), lineHeight: rf(18), textAlign: 'center' },
    notes: { padding: 14, borderRadius: 16, borderWidth: 1, gap: 10 },
    notesTitle: { fontSize: rf(15), fontWeight: '800' },
    noteRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    noteText: { flex: 1, fontSize: rf(13), lineHeight: rf(19) },
    primary: { backgroundColor: '#5B3DF5', minHeight: 50, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
    primaryText: { fontSize: rf(15), fontWeight: '800', color: '#fff' },
    secondary: { minHeight: 44, padding: 9, justifyContent: 'center', alignItems: 'center' },
    secondaryText: { fontSize: rf(14), fontWeight: '700', textAlign: 'center' },
});
