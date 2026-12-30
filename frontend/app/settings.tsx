import React, { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Linking,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isAxiosError } from 'axios';
import api from '../services/api';
import { wp, hp } from '../utils/responsive';
import { rf } from '../utils/fonts';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAppUpdates } from '../contexts/AppUpdateContext';
import { STARTUP_SOUND_KEY } from '../hooks/useStartupSound';
const STORAGE_KEYS = {
    language: 'vajihi_settings_language',
    country: 'vajihi_settings_country',
};
const PASSWORD_POLICY = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;
function errorMessage(error: unknown) {
    if (isAxiosError(error) && typeof error.response?.data?.detail === 'string') return error.response.data.detail;
    return 'Please check your connection and try again.';
}

type DialogAction = { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void | Promise<void> };
type SettingsDialog = { title: string; message: string; actions: DialogAction[] };

type ModalType = 'password' | 'language' | 'socials' | null;
function SettingsCard({
    icon,
    title,
    subtitle,
    right,
    onPress,
    danger = false,
}: {
    icon: React.ComponentProps<typeof Ionicons>['name'];
    title: string;
    subtitle: string;
    right?: React.ReactNode;
    onPress?: () => void;
    danger?: boolean;
}) {
    const { theme, darkMode } = useTheme();
    const Container = onPress ? TouchableOpacity : View;
    return (
        <Container
            {...(onPress ? { activeOpacity: 0.8, onPress, accessibilityRole: 'button' as const } : {})}
            style={[
                styles.card,
                {
                    backgroundColor: theme.card,
                    borderColor: theme.border,
                    elevation: darkMode ? 0 : 4,
                },
            ]}
        >
            <View style={styles.cardLeft}>
                <View
                    style={[
                        styles.iconContainer,
                        {
                            backgroundColor: danger ? theme.dangerBackground : theme.iconBackground,
                        },
                    ]}
                >
                    <Ionicons
                        name={icon}
                        size={22}
                        color={danger ? theme.danger : theme.accent}
                    />
                </View>
                <View style={{ flex: 1 }}>
                    <Text
                        style={[
                            styles.cardTitle,
                            {
                                color: danger ? theme.danger : theme.title,
                            },
                        ]}
                    >
                        {title}
                    </Text>
                    <Text style={[styles.cardSubtitle, { color: theme.subtitle }]}>
                        {subtitle}
                    </Text>
                </View>
            </View>
            {right}
        </Container>
    );
}

export default function SettingsScreen() {
    const router = useRouter();
    const { logout, user } = useAuth();
    const insets = useSafeAreaInsets();
    const { version, build, canCheck, checking, checkForUpdates } = useAppUpdates();
    const { darkMode, theme, setDarkMode } = useTheme();
    const [startupSound, setStartupSound] = useState(true);
    const [startupSoundReady, setStartupSoundReady] = useState(false);
    const startupSoundBusy = useRef(false);
    useEffect(() => {
        let active = true;
        void AsyncStorage.getItem(STARTUP_SOUND_KEY).then(value => {
            if (active) { setStartupSound(value !== 'false'); setStartupSoundReady(true); }
        }).catch(() => { /* Keep the control disabled if storage cannot be read. */ });
        return () => { active = false; };
    }, []);
    const updateStartupSound = async (value: boolean) => {
        if (startupSoundBusy.current || !startupSoundReady) return;
        startupSoundBusy.current = true;
        setStartupSoundReady(false);
        try { await AsyncStorage.setItem(STARTUP_SOUND_KEY, String(value)); setStartupSound(value); }
        catch { showDialog('Unable to save', 'Please try changing the startup sound preference again.'); }
        finally { startupSoundBusy.current = false; setStartupSoundReady(true); }
    };
    const [notifications, setNotifications] = useState(true);
    const [privacyMode, setPrivacyMode] = useState(true);
    const [language, setLanguage] = useState('English');
    const [country, setCountry] = useState('India');
    const [socials, setSocials] = useState({
        instagram_id: '',
        instagram_link: '',
        whatsapp_number: '',
        whatsapp_link: '',
        youtube_id: '',
        youtube_link: '',
    });
    const [dialog, setDialog] = useState<SettingsDialog | null>(null);
    const dialogActionLock = useRef(false);
    const showDialog = (title: string, message: string, actions: DialogAction[] = [{ text: 'OK' }]) => {
        dialogActionLock.current = false;
        setDialog({ title, message, actions });
    };
    const dismissDialog = () => {
        dialogActionLock.current = true;
        setDialog(null);
    };
    const selectDialogAction = (action: DialogAction) => {
        if (dialogActionLock.current) return;
        dismissDialog();
        void action.onPress?.();
    };
    const [modalType, setModalType] = useState<ModalType>(null);
    const [savingPassword, setSavingPassword] = useState(false);
    const [oldPassword, setOldPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [loadingSettings, setLoadingSettings] = useState(true);
    const [savingNotificationPreference, setSavingNotificationPreference] = useState(false);
    const [preferencesReady, setPreferencesReady] = useState(false);
    const [preferencesError, setPreferencesError] = useState('Preferences unavailable. Tap to reload.');
    const [loadAttempt, setLoadAttempt] = useState(0);
    const preferenceBusy = useRef(false);
    const passwordBusy = useRef(false);
    const logoutBusy = useRef(false);
    const [loggingOut, setLoggingOut] = useState(false);
    useEffect(() => {
        let active = true;
        const controller = new AbortController();
        setLoadingSettings(true);
        setPreferencesReady(false);
        setPreferencesError('Preferences unavailable. Tap to reload.');
        setSocials({ instagram_id: '', instagram_link: '', whatsapp_number: '', whatsapp_link: '', youtube_id: '', youtube_link: '' });
        async function load() {
            try {
                const [local, prefs, about] = await Promise.allSettled([
                    AsyncStorage.multiGet([STORAGE_KEYS.language, STORAGE_KEYS.country]),
                    api.get('/settings/preferences', { signal: controller.signal }),
                    api.get('/about/settings', { signal: controller.signal }),
                ]);
                if (!active) return;
                if (local.status === 'fulfilled') {
                    const values = Object.fromEntries(local.value);
                    setLanguage(values[STORAGE_KEYS.language] || 'English');
                    setCountry(values[STORAGE_KEYS.country] || 'India');
                }
                if (prefs.status === 'fulfilled') {
                    const data = prefs.value.data;
                    if (typeof data?.notifications_enabled === 'boolean' && typeof data.privacy_mode === 'boolean') {
                        setNotifications(data.notifications_enabled);
                        setPrivacyMode(data.privacy_mode);
                        setPreferencesReady(true);
                    } else {
                        setPreferencesError('Invalid preferences response. Tap to reload.');
                    }
                } else {
                    const status = isAxiosError(prefs.reason) ? prefs.reason.response?.status : undefined;
                    setPreferencesError(status ? `Unable to load preferences (HTTP ${status}). Tap to reload.` : 'Unable to connect to preferences service. Tap to reload.');
                }
                if (about.status === 'fulfilled') {
                    const d = about.value.data;
                    const str = (v: unknown) => typeof v === 'string' ? v : '';
                    setSocials({ instagram_id: str(d?.instagram_id), instagram_link: str(d?.instagram_link), whatsapp_number: str(d?.whatsapp_number), whatsapp_link: str(d?.whatsapp_link), youtube_id: str(d?.youtube_id), youtube_link: str(d?.youtube_link) });
                }
            } finally { if (active) setLoadingSettings(false); }
        }
        void load();
        return () => { active = false; controller.abort(); };
    }, [user?.user_id, loadAttempt]);
    const updatePreferences = async (values: { notifications_enabled?: boolean; privacy_mode?: boolean }) => {
        if (preferenceBusy.current || !preferencesReady) return;
        preferenceBusy.current = true;
        setSavingNotificationPreference(true);
        try {
            const { data } = await api.put('/settings/preferences', values);
            if (typeof data?.notifications_enabled !== 'boolean' || typeof data?.privacy_mode !== 'boolean') throw new Error('Invalid preferences response');
            setNotifications(data.notifications_enabled);
            setPrivacyMode(data.privacy_mode);
        } catch (error) {
            setPreferencesReady(false);
            showDialog('Unable to confirm settings', errorMessage(error) + ' Reload preferences before trying again.');
        } finally { preferenceBusy.current = false; setSavingNotificationPreference(false); }
    };
    const updateNotificationPreference = (value: boolean) => updatePreferences({ notifications_enabled: value });
    const updatePrivacyPreference = (value: boolean) => updatePreferences({ privacy_mode: value });
    const updateDarkMode = (value: boolean) => { if (!preferenceBusy.current) void setDarkMode(value); };
    const closePassword = () => {
        if (passwordBusy.current) return;
        setOldPassword(''); setNewPassword(''); setConfirmPassword(''); setModalType(null);
    };
    const openSocial = async (url: string) => {
        if (!/^https:\/\/[^\s/]+/i.test(url)) { showDialog('Invalid link', 'A valid HTTPS link is required.'); return; }
        try { await Linking.openURL(url); } catch { showDialog('Unable to open link', 'Please try again.'); }
    };
    const handleLogout = async () => {
        showDialog(
            'Logout',
            'Are you sure you want to logout?',
            [
                {
                    text: 'Cancel',
                    style: 'cancel',
                },
                {
                    text: 'Logout',
                    style: 'destructive',
                    onPress: async () => {
                        if (logoutBusy.current) return;

                        logoutBusy.current = true;
                        setLoggingOut(true);

                        try {
                            await logout();
                        } catch {
                            showDialog(
                                'Logout failed',
                                'Please try again.'
                            );
                        } finally {
                            logoutBusy.current = false;
                            setLoggingOut(false);
                        }
                    },
                },
            ]
        );
    };
    const openContact = async (type: 'email' | 'phone') => {
        const url =
            type === 'email'
                ? 'mailto:vajihiscoutmumbra@gmail.com'
                : 'tel:+919930585875';
        try {
            const supported = await Linking.canOpenURL(url);
            if (!supported) {
                showDialog(
                    type === 'email' ? 'Email unavailable' : 'Calling unavailable',
                    type === 'email'
                        ? 'No email application is available on this device.'
                        : 'No calling application is available on this device.'
                );
                return;
            }
            await Linking.openURL(url);
        } catch {
            showDialog('Unable to open', 'Please try again on your device.');
        }
    };
    const handleContact = () => {
        showDialog(
            'Contact Us',
            'Vajihi Scout Mumbra\n\nEmail: vajihiscoutmumbra@gmail.com\nPhone: +91 9930585875',
            [
                {
                    text: 'Email',
                    onPress: () => openContact('email'),
                },
                {
                    text: 'Call',
                    onPress: () => openContact('phone'),
                },
                {
                    text: 'Close',
                    style: 'cancel',
                },
            ]
        );
    };
    const handleChangePassword = async () => {
        if (passwordBusy.current) return;
        if (!oldPassword) { showDialog('Required', 'Enter your current password.'); return; }
        if (!PASSWORD_POLICY.test(newPassword)) { showDialog('Invalid password', 'Use at least 8 characters, uppercase, lowercase, a number and one of @$!%*?&.'); return; }
        if (newPassword !== confirmPassword) { showDialog('Password mismatch', 'Passwords do not match.'); return; }
        if (oldPassword === newPassword) { showDialog('Invalid password', 'Choose a different password.'); return; }
        passwordBusy.current = true; setSavingPassword(true);
        try {
            await api.post('/auth/change-password', { old_password: oldPassword, new_password: newPassword });
            setOldPassword(''); setNewPassword(''); setConfirmPassword(''); setModalType(null);
            showDialog('Password Updated', 'Your password has been changed successfully.');
        } catch (error) { showDialog('Unable to change password', errorMessage(error)); }
        finally { passwordBusy.current = false; setSavingPassword(false); }
    };
    const selectLanguage = async (value: string) => {
        try { await AsyncStorage.setItem(STORAGE_KEYS.language, value); setLanguage(value); }
        catch { showDialog('Unable to save language', 'Please try again.'); }
    };
    const selectCountry = async (value: string) => {
        try { await AsyncStorage.setItem(STORAGE_KEYS.country, value); setCountry(value); }
        catch { showDialog('Unable to save country', 'Please try again.'); }
    };
    const resetSettings = () => {
        if (preferenceBusy.current || !preferencesReady) return;
        showDialog('Reset Settings', 'Restore appearance, notification, privacy and language preferences?', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Reset', style: 'destructive', onPress: async () => {
                    if (preferenceBusy.current) return;
                    preferenceBusy.current = true; setSavingNotificationPreference(true);
                    try {
                        const { data } = await api.put('/settings/preferences', { notifications_enabled: true, privacy_mode: true });
                        if (typeof data?.notifications_enabled !== 'boolean' || typeof data?.privacy_mode !== 'boolean') throw new Error('Invalid preferences response');
                        setNotifications(data.notifications_enabled); setPrivacyMode(data.privacy_mode);
                        await AsyncStorage.multiSet([[STORAGE_KEYS.language, 'English'], [STORAGE_KEYS.country, 'India']]);
                        setLanguage('English'); setCountry('India'); await setDarkMode(false);
                        showDialog('Settings Reset', 'Default preferences applied.');
                    } catch (error) { setPreferencesReady(false); showDialog('Reset not fully confirmed', errorMessage(error)); }
                    finally { preferenceBusy.current = false; setSavingNotificationPreference(false); }
                }
            },
        ]);
    };
    const dialogContent = dialog ? (
        <View style={[styles.dialogOverlay, { backgroundColor: theme.overlay, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
            <View accessibilityViewIsModal style={[styles.dialogCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
                    <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.title }]}>{dialog.title}</Text>
                    <Text style={[styles.dialogMessage, { color: theme.subtitle }]}>{dialog.message}</Text>
                </ScrollView>
                <View style={styles.dialogActions}>
                    {dialog.actions.map((action, index) => (
                        <TouchableOpacity key={`${index}-${action.text}`} accessibilityRole="button"
                            onPress={() => selectDialogAction(action)}
                            style={[styles.dialogButton, { backgroundColor: action.style === 'destructive' ? theme.dangerBackground : theme.input }, dialog.title === 'Contact Us' && { flexGrow: 0, marginLeft: action.text === 'Close' ? 'auto' : 0 }]}>
                            <Text style={[styles.dialogButtonText, { color: action.style === 'destructive' ? theme.danger : action.style === 'cancel' ? theme.subtitle : theme.accent }]}>{action.text}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
            </View>
        </View>
    ) : null;
    if (loadingSettings) {
        return (
            <View style={[styles.loadingContainer, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={theme.accent} />
                <Text style={[styles.loadingText, { color: theme.subtitle }]}>
                    Loading settings...
                </Text>
            </View>
        );
    }
    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <LinearGradient
                colors={['#2B145A', '#5B3DF5']}
                style={[styles.header, { paddingTop: insets.top + 12 }]}
            >
                <TouchableOpacity
                    style={styles.backButton}
                    accessibilityLabel="Go back"
                    onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}
                >
                    <Ionicons name="arrow-back" size={26} color="#fff" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Settings</Text>
                <TouchableOpacity
                    style={styles.headerAction}
                    accessibilityLabel="Reset settings"
                    disabled={!preferencesReady || savingNotificationPreference}
                    onPress={resetSettings}
                >
                    <Ionicons name="sparkles-outline" size={24} color="#fff" />
                </TouchableOpacity>
            </LinearGradient>
            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
            >
                <View style={styles.content}>
                    {!preferencesReady && <TouchableOpacity onPress={() => setLoadAttempt(n => n + 1)} style={[styles.optionRow, { backgroundColor: theme.warningBackground, borderColor: theme.warning }]}><Text style={{ color: theme.warning, flex: 1 }}>{preferencesError}</Text></TouchableOpacity>}
                    <Text style={[styles.sectionTitle, { color: theme.section }]}>
                        Appearance
                    </Text>
                    <SettingsCard
                        icon="moon-outline"
                        title="Dark Mode"
                        subtitle={
                            darkMode
                                ? 'Dark theme is enabled'
                                : 'Switch between dark and light theme'
                        }
                        right={
                            <Switch
                                value={darkMode}
                                accessibilityLabel="Dark Mode"
                                disabled={savingNotificationPreference}
                                onValueChange={updateDarkMode}
                                trackColor={{
                                    false: '#ccc',
                                    true: '#5B4FCE',
                                }}
                                thumbColor="#fff"
                            />
                        }
                    />
                    {Platform.OS !== 'web' && <SettingsCard
                        icon="volume-medium-outline"
                        title="Startup Sound"
                        subtitle="Play the Vajihi Band signature on app launch"
                        right={<Switch value={startupSound} disabled={!startupSoundReady}
                            accessibilityLabel="Startup Sound" onValueChange={updateStartupSound}
                            trackColor={{ false: '#ccc', true: '#5B4FCE' }} thumbColor="#fff" />}
                    />}
                    <Text style={[styles.sectionTitle, { color: theme.section }]}>
                        Security
                    </Text>
                    <SettingsCard
                        icon="lock-closed-outline"
                        title="Change Password"
                        subtitle="Update your account password"
                        right={
                            <Ionicons
                                name="chevron-forward"
                                size={22}
                                color={theme.subtitle}
                            />
                        }
                        onPress={() => setModalType('password')}
                    />
                    <SettingsCard
                        icon="shield-checkmark-outline"
                        title="Privacy Mode"
                        subtitle={
                            !preferencesReady
                                ? 'Privacy preference not confirmed'
                                : privacyMode
                                    ? 'Privacy preference enabled'
                                    : 'Privacy mode is disabled'
                        }
                        right={
                            <Switch
                                value={privacyMode}
                                accessibilityLabel="Privacy Mode"
                                disabled={!preferencesReady || savingNotificationPreference}
                                onValueChange={updatePrivacyPreference}
                                trackColor={{
                                    false: '#ccc',
                                    true: '#5B4FCE',
                                }}
                                thumbColor="#fff"
                            />
                        }
                    />
                    <Text style={[styles.sectionTitle, { color: theme.section }]}>
                        Notifications
                    </Text>
                    <SettingsCard
                        icon="notifications-outline"
                        title="Notifications"
                        subtitle={
                            !preferencesReady
                                ? 'Notification preference not confirmed'
                                : notifications
                                    ? 'Notification preference enabled'
                                    : 'Notification preference disabled'
                        }
                        right={
                            savingNotificationPreference ? (
                                <ActivityIndicator size="small" color={theme.accent} />
                            ) : (
                                <Switch
                                    value={notifications}
                                    accessibilityLabel="Notifications"
                                    disabled={!preferencesReady || savingNotificationPreference}
                                    onValueChange={updateNotificationPreference}
                                    trackColor={{
                                        false: '#ccc',
                                        true: '#5B4FCE',
                                    }}
                                    thumbColor="#fff"
                                />
                            )
                        }
                    />
                    <Text style={[styles.sectionTitle, { color: theme.section }]}>
                        Preferences
                    </Text>
                    <SettingsCard
                        icon="language-outline"
                        title="Language & Country"
                        subtitle={`${language} • ${country}`}
                        right={
                            <Ionicons
                                name="chevron-forward"
                                size={22}
                                color={theme.subtitle}
                            />
                        }
                        onPress={() => setModalType('language')}
                    />
                    <Text style={[styles.sectionTitle, { color: theme.section }]}>
                        Support
                    </Text>
                    <SettingsCard
                        icon="call-outline"
                        title="Contact Us"
                        subtitle="Get help and support"
                        right={
                            <Ionicons
                                name="chevron-forward"
                                size={22}
                                color={theme.subtitle}
                            />
                        }
                        onPress={handleContact}
                    />
                    <SettingsCard
                        icon="share-social-outline"
                        title="Socials"
                        subtitle="Follow and connect with our band"
                        right={
                            <Ionicons
                                name="chevron-forward"
                                size={22}
                                color={theme.subtitle}
                            />
                        }
                        onPress={() => setModalType('socials')}
                    />
                    <SettingsCard
                        icon="people-circle-outline"
                        title="About Our Band"
                        subtitle="Know our legacy, history and organisation"
                        right={
                            <Ionicons
                                name="chevron-forward"
                                size={22}
                                color={theme.subtitle}
                            />
                        }
                        onPress={() => router.push('/about-band')}
                    />
                    <SettingsCard
                        icon="information-circle-outline"
                        title="App Info"
                        subtitle={`Version ${version}${build ? ` · Build ${build}` : ''}`}
                        right={
                            <Ionicons
                                name="chevron-forward"
                                size={22}
                                color={theme.subtitle}
                            />
                        }
                        onPress={() =>
                            showDialog(
                                'Vajihi Scout App',
                                `Version ${version}\nPremium Band & Community Management App`
                            )
                        }
                    />
                    {Platform.OS === 'android' && <SettingsCard
                        icon="cloud-download-outline"
                        title="Check for Updates"
                        subtitle={checking ? 'Checking for updates…' : canCheck
                            ? `Installed version ${version}`
                            : 'Available in an installed release APK'}
                        right={checking
                            ? <ActivityIndicator size="small" color={theme.accent} />
                            : <Ionicons name="chevron-forward" size={22} color={theme.subtitle} />}
                        onPress={() => {
                            if (!canCheck) showDialog('Updates unavailable', 'Open the installed Vajihi Scout release or test APK to check for updates.');
                            else if (!checking) checkForUpdates();
                        }}
                    />}
                    <Text style={[styles.sectionTitle, { color: theme.section }]}>
                        Account
                    </Text>
                    <SettingsCard
                        icon="log-out-outline"
                        title="Logout"
                        subtitle="Sign out from your account"
                        danger
                        onPress={loggingOut ? undefined : handleLogout}
                        right={
                            <MaterialIcons
                                name="logout"
                                size={22}
                                color={theme.danger}
                            />
                        }
                    />
                </View>
            </ScrollView>
            <Modal
                visible={modalType === 'password'}
                transparent
                animationType="slide"
                onRequestClose={dialog ? dismissDialog : closePassword}
            >
                <KeyboardAvoidingView
                    style={[styles.modalOverlay, { backgroundColor: theme.overlay }]}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                    <View
                        style={[
                            styles.modalCard,
                            {
                                backgroundColor: theme.card,
                                paddingBottom: Math.max(insets.bottom, 16),
                            },
                        ]}
                    >
                        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                            <View style={styles.modalHeader}>
                                <View>
                                    <Text style={[styles.modalTitle, { color: theme.title }]}>
                                        Change Password
                                    </Text>
                                    <Text style={[styles.modalSubtitle, { color: theme.subtitle }]}>
                                        Keep your account secure
                                    </Text>
                                </View>
                                <TouchableOpacity
                                    onPress={closePassword}
                                    disabled={savingPassword}
                                >
                                    <Ionicons
                                        name="close-circle"
                                        size={28}
                                        color={theme.subtitle}
                                    />
                                </TouchableOpacity>
                            </View>
                            <TextInput
                                value={oldPassword}
                                onChangeText={setOldPassword}
                                placeholder="Current password"
                                placeholderTextColor={theme.placeholder}
                                editable={!savingPassword}
                                secureTextEntry
                                autoCapitalize="none"
                                style={[
                                    styles.input,
                                    {
                                        backgroundColor: theme.input,
                                        borderColor: theme.inputBorder,
                                        color: theme.title,
                                    },
                                ]}
                            />
                            <TextInput
                                value={newPassword}
                                onChangeText={setNewPassword}
                                placeholder="New password (minimum 8 characters)"
                                placeholderTextColor={theme.placeholder}
                                editable={!savingPassword}
                                secureTextEntry
                                autoCapitalize="none"
                                style={[
                                    styles.input,
                                    {
                                        backgroundColor: theme.input,
                                        borderColor: theme.inputBorder,
                                        color: theme.title,
                                    },
                                ]}
                            />
                            <TextInput
                                value={confirmPassword}
                                onChangeText={setConfirmPassword}
                                placeholder="Confirm new password"
                                placeholderTextColor={theme.placeholder}
                                editable={!savingPassword}
                                secureTextEntry
                                autoCapitalize="none"
                                style={[
                                    styles.input,
                                    {
                                        backgroundColor: theme.input,
                                        borderColor: theme.inputBorder,
                                        color: theme.title,
                                    },
                                ]}
                            />
                            <TouchableOpacity
                                style={styles.primaryButton}
                                onPress={handleChangePassword}
                                disabled={savingPassword}
                            >
                                {savingPassword ? (
                                    <ActivityIndicator color="#fff" />
                                ) : (
                                    <Text style={styles.primaryButtonText}>
                                        Update Password
                                    </Text>
                                )}
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.secondaryButton,
                                    { borderColor: theme.inputBorder },
                                ]}
                                onPress={closePassword}
                                disabled={savingPassword}
                            >
                                <Text
                                    style={[
                                        styles.secondaryButtonText,
                                        { color: theme.title },
                                    ]}
                                >
                                    Cancel
                                </Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                </KeyboardAvoidingView>
                {dialogContent}
            </Modal>
            <Modal
                visible={modalType === 'language'}
                transparent
                animationType="slide"
                onRequestClose={dialog ? dismissDialog : () => setModalType(null)}
            >
                <View style={[styles.modalOverlay, { backgroundColor: theme.overlay }]}>
                    <View
                        style={[
                            styles.modalCard,
                            {
                                backgroundColor: theme.card,
                                paddingBottom: Math.max(insets.bottom, 16),
                            },
                        ]}
                    >
                        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                            <View style={styles.modalHeader}>
                                <View>
                                    <Text style={[styles.modalTitle, { color: theme.title }]}>
                                        Language & Country
                                    </Text>
                                    <Text style={[styles.modalSubtitle, { color: theme.subtitle }]}>
                                        Choose your preferred settings
                                    </Text>
                                </View>
                                <TouchableOpacity onPress={() => setModalType(null)}>
                                    <Ionicons
                                        name="close-circle"
                                        size={28}
                                        color={theme.subtitle}
                                    />
                                </TouchableOpacity>
                            </View>
                            <Text style={[styles.fieldLabel, { color: theme.title }]}>
                                Language
                            </Text>
                            {['English', 'Hindi', 'Gujarati', 'Urdu'].map((item) => (
                                <TouchableOpacity
                                    key={item}
                                    style={[
                                        styles.optionRow,
                                        {
                                            backgroundColor:
                                                language === item
                                                    ? darkMode
                                                        ? '#2d2650'
                                                        : '#f1edff'
                                                    : theme.input,
                                            borderColor:
                                                language === item
                                                    ? theme.accent
                                                    : theme.inputBorder,
                                        },
                                    ]}
                                    onPress={() => selectLanguage(item)}
                                >
                                    <Text
                                        style={[
                                            styles.optionText,
                                            {
                                                color: theme.title,
                                            },
                                        ]}
                                    >
                                        {item}
                                    </Text>
                                    {language === item && (
                                        <Ionicons
                                            name="checkmark-circle"
                                            size={22}
                                            color={theme.accent}
                                        />
                                    )}
                                </TouchableOpacity>
                            ))}
                            <Text style={[styles.fieldLabel, { color: theme.title }]}>
                                Country
                            </Text>
                            {['India'].map((item) => (
                                <TouchableOpacity
                                    key={item}
                                    style={[
                                        styles.optionRow,
                                        {
                                            backgroundColor: theme.input,
                                            borderColor: theme.inputBorder,
                                        },
                                    ]}
                                    onPress={() => selectCountry(item)}
                                >
                                    <Text style={[styles.optionText, { color: theme.title }]}>
                                        🇮🇳 {item}
                                    </Text>
                                    {country === item && (
                                        <Ionicons
                                            name="checkmark-circle"
                                            size={22}
                                            color={theme.accent}
                                        />
                                    )}
                                </TouchableOpacity>
                            ))}
                            <View
                                style={[
                                    styles.infoBox,
                                    {
                                        backgroundColor: darkMode ? '#20202d' : '#f7f5ff',
                                    },
                                ]}
                            >
                                <Ionicons
                                    name="information-circle-outline"
                                    size={19}
                                    color={theme.accent}
                                />
                                <Text style={[styles.infoText, { color: theme.subtitle }]}>
                                    Saved on this device. App translation is not implemented yet.
                                </Text>
                            </View>
                            <TouchableOpacity
                                style={styles.primaryButton}
                                onPress={() => setModalType(null)}
                            >
                                <Text style={styles.primaryButtonText}>Done</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                </View>
                {dialogContent}
            </Modal>
            <Modal
                visible={modalType === 'socials'}
                transparent
                animationType="slide"
                onRequestClose={dialog ? dismissDialog : () => setModalType(null)}
            >
                <View style={[styles.modalOverlay, { backgroundColor: theme.overlay }]}>
                    <View
                        style={[
                            styles.modalCard,
                            {
                                backgroundColor: theme.card,
                                paddingBottom: Math.max(insets.bottom, 16),
                            },
                        ]}
                    >
                        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                            <View style={styles.modalHeader}>
                                <View>
                                    <Text
                                        style={[
                                            styles.modalTitle,
                                            { color: theme.title },
                                        ]}
                                    >
                                        Socials
                                    </Text>
                                    <Text
                                        style={[
                                            styles.modalSubtitle,
                                            { color: theme.subtitle },
                                        ]}
                                    >
                                        Follow and connect with Vajihi Scout Mumbra
                                    </Text>
                                </View>
                                <TouchableOpacity
                                    onPress={() => setModalType(null)}
                                >
                                    <Ionicons
                                        name="close-circle"
                                        size={28}
                                        color={theme.subtitle}
                                    />
                                </TouchableOpacity>
                            </View>
                            {/* Instagram */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                disabled={!socials.instagram_link}
                                onPress={() => {
                                    if (socials.instagram_link) {
                                        void openSocial(socials.instagram_link);
                                    }
                                }}
                                style={[
                                    styles.socialRow,
                                    {
                                        backgroundColor: theme.input,
                                        borderColor: theme.inputBorder,
                                    },
                                ]}
                            >
                                <View
                                    style={[
                                        styles.socialIcon,
                                        { backgroundColor: '#FDE7F3' },
                                    ]}
                                >
                                    <Ionicons
                                        name="logo-instagram"
                                        size={25}
                                        color="#E1306C"
                                    />
                                </View>
                                <View style={styles.socialInfo}>
                                    <Text
                                        style={[
                                            styles.socialTitle,
                                            { color: theme.title },
                                        ]}
                                    >
                                        Instagram
                                    </Text>
                                    <Text
                                        style={[
                                            styles.socialId,
                                            { color: theme.subtitle },
                                        ]}
                                    >
                                        {socials.instagram_id || 'Not added'}
                                    </Text>
                                    {socials.instagram_link ? (
                                        <Text
                                            numberOfLines={1}
                                            style={[
                                                styles.socialLink,
                                                { color: theme.accent },
                                            ]}
                                        >
                                            {socials.instagram_link}
                                        </Text>
                                    ) : null}
                                </View>
                                {socials.instagram_link ? (
                                    <Ionicons
                                        name="open-outline"
                                        size={20}
                                        color={theme.accent}
                                    />
                                ) : null}
                            </TouchableOpacity>
                            {/* WhatsApp */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                disabled={!socials.whatsapp_link}
                                onPress={() => {
                                    if (socials.whatsapp_link) {
                                        void openSocial(socials.whatsapp_link);
                                    }
                                }}
                                style={[
                                    styles.socialRow,
                                    {
                                        backgroundColor: theme.input,
                                        borderColor: theme.inputBorder,
                                    },
                                ]}
                            >
                                <View
                                    style={[
                                        styles.socialIcon,
                                        { backgroundColor: '#E4F8EA' },
                                    ]}
                                >
                                    <Ionicons
                                        name="logo-whatsapp"
                                        size={25}
                                        color="#25D366"
                                    />
                                </View>
                                <View style={styles.socialInfo}>
                                    <Text
                                        style={[
                                            styles.socialTitle,
                                            { color: theme.title },
                                        ]}
                                    >
                                        WhatsApp
                                    </Text>
                                    <Text
                                        style={[
                                            styles.socialId,
                                            { color: theme.subtitle },
                                        ]}
                                    >
                                        {socials.whatsapp_number || 'Not added'}
                                    </Text>
                                    {socials.whatsapp_link ? (
                                        <Text
                                            numberOfLines={1}
                                            style={[
                                                styles.socialLink,
                                                { color: theme.accent },
                                            ]}
                                        >
                                            {socials.whatsapp_link}
                                        </Text>
                                    ) : null}
                                </View>
                                {socials.whatsapp_link ? (
                                    <Ionicons
                                        name="open-outline"
                                        size={20}
                                        color={theme.accent}
                                    />
                                ) : null}
                            </TouchableOpacity>
                            {/* YouTube */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                disabled={!socials.youtube_link}
                                onPress={() => {
                                    if (socials.youtube_link) {
                                        void openSocial(socials.youtube_link);
                                    }
                                }}
                                style={[
                                    styles.socialRow,
                                    {
                                        backgroundColor: theme.input,
                                        borderColor: theme.inputBorder,
                                    },
                                ]}
                            >
                                <View
                                    style={[
                                        styles.socialIcon,
                                        { backgroundColor: '#FFE7E7' },
                                    ]}
                                >
                                    <Ionicons
                                        name="logo-youtube"
                                        size={25}
                                        color="#FF0000"
                                    />
                                </View>
                                <View style={styles.socialInfo}>
                                    <Text
                                        style={[
                                            styles.socialTitle,
                                            { color: theme.title },
                                        ]}
                                    >
                                        YouTube
                                    </Text>
                                    <Text
                                        style={[
                                            styles.socialId,
                                            { color: theme.subtitle },
                                        ]}
                                    >
                                        {socials.youtube_id || 'Not added'}
                                    </Text>
                                    {socials.youtube_link ? (
                                        <Text
                                            numberOfLines={1}
                                            style={[
                                                styles.socialLink,
                                                { color: theme.accent },
                                            ]}
                                        >
                                            {socials.youtube_link}
                                        </Text>
                                    ) : null}
                                </View>
                                {socials.youtube_link ? (
                                    <Ionicons
                                        name="open-outline"
                                        size={20}
                                        color={theme.accent}
                                    />
                                ) : null}
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.primaryButton}
                                onPress={() => setModalType(null)}
                            >
                                <Text style={styles.primaryButtonText}>
                                    Done
                                </Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                </View>
                {dialogContent}
            </Modal>
            <Modal visible={dialog !== null && modalType === null} transparent animationType="fade" onRequestClose={dismissDialog}>
                {dialogContent}
            </Modal>
        </View>
    );
}
const styles = StyleSheet.create({
    dialogOverlay: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 20,
        zIndex: 100,
    },
    dialogCard: {
        width: '100%', maxWidth: 440, maxHeight: '100%',
        borderRadius: 24, borderWidth: 1, padding: 22,
    },
    dialogMessage: { fontSize: rf(14), lineHeight: rf(21), marginTop: 12, marginBottom: 20 },
    dialogActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' },
    dialogButton: { flexGrow: 1, minHeight: 48, minWidth: 64, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
    dialogButtonText: { fontSize: rf(14), fontWeight: '700', textAlign: 'center' },
    container: {
        flex: 1,
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: hp(1.5),
        fontSize: rf(14),
    },
    header: {
        paddingTop: hp(8),
        paddingBottom: hp(4),
        paddingHorizontal: wp(5),
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderBottomLeftRadius: wp(8),
        borderBottomRightRadius: wp(8),
    },
    backButton: {
        width: Math.max(48, wp(11)),
        height: Math.max(48, wp(11)),
        borderRadius: wp(5.5),
        backgroundColor: 'rgba(255,255,255,0.18)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    headerAction: {
        width: Math.max(48, wp(11)),
        height: Math.max(48, wp(11)),
        borderRadius: wp(5.5),
        backgroundColor: 'rgba(255,255,255,0.18)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    headerTitle: {
        fontSize: rf(26),
        fontWeight: '800',
        color: '#fff',
    },
    content: {
        padding: wp(5),
    },
    sectionTitle: {
        fontSize: rf(18),
        fontWeight: '700',
        marginBottom: hp(1.5),
        marginTop: hp(1),
    },
    card: {
        borderRadius: wp(7),
        borderWidth: 1,
        padding: wp(5),
        marginBottom: hp(2),
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: {
            width: 0,
            height: 3,
        },
        shadowOpacity: 0.08,
        shadowRadius: 8,
        elevation: 4,
    },
    cardLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    iconContainer: {
        width: wp(13),
        height: wp(13),
        borderRadius: wp(4),
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: wp(4),
    },
    cardTitle: {
        fontSize: rf(15),
        fontWeight: '700',
    },
    cardSubtitle: {
        marginTop: hp(0.5),
        fontSize: rf(12),
        flexShrink: 1,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.55)',
        justifyContent: 'flex-end',
    },
    modalCard: {
        width: '100%',
        borderTopLeftRadius: wp(7),
        borderTopRightRadius: wp(7),
        padding: wp(5),
        maxHeight: '92%',
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: hp(2.5),
    },
    modalTitle: {
        fontSize: rf(21),
        fontWeight: '800',
    },
    modalSubtitle: {
        marginTop: hp(0.5),
        fontSize: rf(12),
    },
    input: {
        minHeight: Math.max(48, hp(6.5)),
        borderWidth: 1,
        borderRadius: wp(4),
        paddingHorizontal: wp(4),
        fontSize: rf(14),
        marginBottom: hp(1.5),
    },
    primaryButton: {
        minHeight: Math.max(48, hp(6.5)),
        borderRadius: wp(4),
        backgroundColor: '#5B4FCE',
        justifyContent: 'center',
        alignItems: 'center',
        marginTop: hp(1),
    },
    primaryButtonText: {
        color: '#fff',
        fontSize: rf(15),
        fontWeight: '800',
    },
    secondaryButton: {
        minHeight: Math.max(48, hp(6.5)),
        borderRadius: wp(4),
        borderWidth: 1,
        justifyContent: 'center',
        alignItems: 'center',
        marginTop: hp(1.2),
    },
    secondaryButtonText: {
        fontSize: rf(15),
        fontWeight: '700',
    },
    fieldLabel: {
        fontSize: rf(14),
        fontWeight: '700',
        marginBottom: hp(1),
        marginTop: hp(0.5),
    },
    optionRow: {
        minHeight: Math.max(48, hp(6)),
        borderWidth: 1,
        borderRadius: wp(4),
        paddingHorizontal: wp(4),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: hp(1),
    },
    optionText: {
        fontSize: rf(14),
        fontWeight: '600',
    },
    socialRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderRadius: wp(4.5),
        padding: wp(3.2),
        marginBottom: hp(1.5),
    },
    socialIcon: {
        width: wp(13),
        height: wp(13),
        borderRadius: wp(4),
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: wp(3.5),
    },
    socialInfo: {
        flex: 1,
        minWidth: 0,
    },
    socialTitle: {
        fontSize: rf(15),
        fontWeight: '800',
    },
    socialId: {
        fontSize: rf(13),
        marginTop: hp(0.3),
    },
    socialLink: {
        fontSize: rf(12),
        marginTop: hp(0.3),
    },
    infoBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: wp(2),
        padding: wp(3.5),
        borderRadius: wp(4),
        marginTop: hp(1),
    },
    infoText: {
        flex: 1,
        fontSize: rf(12),
        lineHeight: rf(18),
    },
});