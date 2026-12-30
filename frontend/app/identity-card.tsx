import React, { useEffect, useRef, useState } from 'react';
import {
    AccessibilityInfo, ActivityIndicator, Animated, AppState, Easing, Image,
    ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import QRCode from 'react-native-qrcode-svg';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { rf } from '../utils/fonts';
import api from '../services/api';

const LOGO = require('../assets/logo/vajihi-scout-logo.png');
const GOLD = '#F2D38D';
const LIGHT = '#E6DDF8';
const INK = '#22133E';
type Card = {
    user_id: string; member_number: string; name: string; role?: string;
    picture?: string | null; position?: string | null; instrument?: string | null;
    joining_year?: string | null; badge?: string | null; its_no?: string | null;
    phone?: string | null; parent_contact?: string | null; email_id?: string | null;
    birth_date?: string | null; age?: string | null; full_address?: string | null;
};
type CardData = {
    card: Card; is_own: boolean; can_show_qr: boolean;
    can_view_contacts: boolean; can_view_its: boolean;
};
type QR = { token: string; expires: number };
const asText = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim() : 'Not provided';

function Field({ label, value }: { label: string; value: unknown }) {
    return <View style={styles.field}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text selectable style={styles.fieldValue}>{asText(value)}</Text>
    </View>;
}

function Portrait({ card, size = 88 }: { card: Card; size?: number }) {
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [card.picture]);
    return <View style={[styles.portrait, { width: size, height: size, borderRadius: size / 2 }]}>
        {card.picture && !failed
            ? <Image source={{ uri: card.picture }} resizeMode="cover" style={StyleSheet.absoluteFillObject}
                onError={() => setFailed(true)} accessibilityLabel="Member photograph" />
            : <Ionicons name="person" color={GOLD} size={size * 0.5} />}
    </View>;
}

// Use the same card presentation for the owner and authorized member managers.
// The server decides which personal fields can be returned.
export default function IdentityCardScreen() {
    const router = useRouter();
    const focused = useIsFocused();
    const { user, hasPermission } = useAuth();
    const { theme, darkMode } = useTheme();
    const { width } = useWindowDimensions();
    const { user_id } = useLocalSearchParams<{ user_id?: string }>();
    const target = user_id === undefined ? user?.user_id : typeof user_id === 'string' ? user_id : undefined;
    const own = !!target && target === user?.user_id;
    const allowed = !!target && !!user?.user_id && (own || hasPermission('members'));
    const [appState, setAppState] = useState(AppState.currentState);
    const active = focused && appState === 'active';
    const [result, setResult] = useState<{ viewer: string; target: string; data: CardData } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [retry, setRetry] = useState(0);
    const [opened, setOpened] = useState(false);
    const [privateOpen, setPrivateOpen] = useState(false);
    const [scanMode, setScanMode] = useState(false);
    const [reduceMotion, setReduceMotion] = useState(false);
    const [transitioning, setTransitioning] = useState(false);
    const anim = useRef(new Animated.Value(1)).current;
    const transitionLock = useRef(false);
    const [qr, setQR] = useState<QR | null>(null);
    const [qrError, setQRError] = useState('');
    const [qrRetry, setQRRetry] = useState(0);
    const [clock, setClock] = useState(Date.now());
    const data = active && allowed && result && result.viewer === user?.user_id && result.target === target
        ? result.data : null;

    useEffect(() => {
        const sub = AppState.addEventListener('change', setAppState);
        let live = true;
        void AccessibilityInfo.isReduceMotionEnabled().then(v => { if (live) setReduceMotion(v); }).catch(() => {});
        const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => { live = false; sub.remove(); motion.remove(); anim.stopAnimation(); };
    }, [anim]);

    useEffect(() => {
        setResult(null); setLoading(true); setError(''); setPrivateOpen(false); setScanMode(false);
        if (!active || !allowed || !target || !user?.user_id) { setLoading(false); return; }
        const viewer = user.user_id;
        const controller = new AbortController();
        void (async () => {
            try {
                const response = await api.get(own ? '/identity-card/me' : '/identity-card/member/' + encodeURIComponent(target), { signal: controller.signal });
                const v = response.data;
                if (!v?.card || v.card.user_id !== target || typeof v.card.name !== 'string'
                    || typeof v.card.member_number !== 'string' || v.is_own !== own
                    || typeof v.can_view_contacts !== 'boolean' || typeof v.can_view_its !== 'boolean'
                    || typeof v.can_show_qr !== 'boolean' || (!own && v.can_show_qr)) throw new Error('Invalid card');
                if (!controller.signal.aborted) setResult({ viewer, target, data: v });
            } catch {
                if (!controller.signal.aborted) setError('Unable to load identity card. Check your connection and try again.');
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        })();
        return () => controller.abort();
    }, [active, allowed, target, own, user?.user_id, retry]);

    // No background polling, no persisted QR, and never render an expired token.
    const qrEnabled = !!data?.can_show_qr && own && opened && active;
    useEffect(() => {
        setQR(null); setQRError(''); setClock(Date.now());
        if (!qrEnabled) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const interval = setInterval(() => setClock(Date.now()), 500);
        const fetchQR = async () => {
            const started = Date.now();
            try {
                const { data: value } = await api.post('/identity-card/qr', {}, { signal: controller.signal });
                if (controller.signal.aborted) return;
                if (typeof value?.token !== 'string' || !value.token.startsWith('VSM1.')
                    || value.expires_in !== 60) throw new Error('Invalid QR');
                const expires = started + value.expires_in * 1000 - 2000;
                if (expires <= Date.now()) throw new Error('Expired QR response');
                setQR({ token: value.token, expires }); setClock(Date.now()); setQRError('');
                timer = setTimeout(() => void fetchQR(), Math.max(1000, expires - Date.now() - 13000));
            } catch {
                if (!controller.signal.aborted) {
                    setQRError('QR temporarily unavailable. Tap refresh to try again.');
                    timer = setTimeout(() => void fetchQR(), 15000);
                }
            }
        };
        void fetchQR();
        return () => { controller.abort(); clearInterval(interval); if (timer) clearTimeout(timer); };
    }, [qrEnabled, target, user?.user_id, qrRetry]);

    const flip = () => {
        if (transitionLock.current) return;
        setPrivateOpen(false); setScanMode(false);
        if (reduceMotion) { setOpened(v => !v); return; }
        transitionLock.current = true; setTransitioning(true);
        Animated.timing(anim, { toValue: 0, duration: 170, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
            if (!finished) { transitionLock.current = false; setTransitioning(false); anim.setValue(1); return; }
            setOpened(v => !v);
            Animated.timing(anim, { toValue: 1, duration: 230, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
                transitionLock.current = false; setTransitioning(false);
            });
        });
    };
    const goBack = () => router.canGoBack() ? router.back() : router.replace('/(tabs)/profile');
    const validQR = qrEnabled && qr && qr.expires > Math.max(clock, Date.now()) ? qr : null;
    const qrSize = Math.max(112, Math.min(scanMode ? 248 : 184, width - 120));
    const seconds = validQR ? Math.max(0, Math.ceil((validQR.expires - clock) / 1000)) : 0;
    const renderQR = () => (
        <View style={styles.qrSection}>
            {validQR ? <>
                <View style={styles.qrPaper}>
                    <QRCode value={validQR.token} size={qrSize} color="#191026" backgroundColor="#FFFFFF" quietZone={12} />
                </View>
                <Text style={styles.qrTime}>Refreshes automatically · {seconds}s</Text>
                {qrError ? <Text style={styles.qrTime}>{qrError}</Text> : null}
            </> : <>
                {!qrError && <ActivityIndicator color={GOLD} size="large" />}
                <Text style={styles.qrTime}>{qrError || 'Preparing secure QR…'}</Text>
            </>}
            <TouchableOpacity accessibilityRole="button" onPress={() => setQRRetry(x => x + 1)} style={styles.refresh}>
                <Ionicons name="refresh" color={GOLD} size={18} /><Text style={styles.actionText}>Refresh QR</Text>
            </TouchableOpacity>
        </View>
    );

    return <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: theme.background }}>
        {focused && <StatusBar style={darkMode ? 'light' : 'dark'} />}
        <View style={[styles.header, { backgroundColor: theme.background }]}>
            <TouchableOpacity style={[styles.back, { backgroundColor: theme.iconBackground }]} onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back">
                <Ionicons name="arrow-back" size={23} color={theme.title} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}><Text style={[styles.pageTitle, { color: theme.title }]}>{own ? 'My Identity Card' : 'Member Identity Card'}</Text>
                <Text style={[styles.pageSubtitle, { color: theme.subtitle }]}>Vajihi Scout Mumbra</Text></View>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
            {!allowed ? <Text style={{ color: theme.danger }}>Identity card access restricted.</Text> :
            !data ? <View style={styles.loading}>
                {loading ? <ActivityIndicator size="large" color={theme.accent} /> : <>
                    <Text style={{ color: theme.subtitle, textAlign: 'center' }}>{error || 'Identity card unavailable.'}</Text>
                    <TouchableOpacity accessibilityRole="button" onPress={() => setRetry(v => v + 1)}><Text style={{ color: theme.accent, padding: 16 }}>Try again</Text></TouchableOpacity>
                </>}
            </View> :
                <Animated.View style={[styles.cardShadow, {
                    opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }),
                    transform: [{ perspective: 1000 }, { rotateX: anim.interpolate({ inputRange: [0, 1], outputRange: ['-82deg', '0deg'] }) }],
                }]}>
                    <LinearGradient colors={['#23104B', '#402087', '#281252']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cardOuter}>
                        <View style={styles.frame}>
                            {!opened ? <TouchableOpacity activeOpacity={0.92} accessibilityRole="button" accessibilityLabel="Open identity card" disabled={transitioning} onPress={flip} style={styles.cover}>
                                <View pointerEvents="none" style={styles.cornerTL} /><View pointerEvents="none" style={styles.cornerBR} />
                                <Text style={styles.coverTop}>V A J I H I   S C O U T   M U M B R A</Text>
                                <Image source={LOGO} resizeMode="contain" style={styles.logo} accessibilityLabel="Vajihi Scout Mumbra official logo" />
                                <Text style={styles.brand}>VAJIHI SCOUT</Text>
                                <Text style={styles.cardType}>I D E N T I T Y  C A R D</Text>
                                <View style={styles.goldRule} />
                                <Text style={styles.coverName}>{data.card.name}</Text>
                                <Text style={styles.coverNumber}>{data.card.member_number}</Text>
                                <View style={styles.openPill}><Ionicons name="finger-print-outline" color={GOLD} size={21} /><Text style={styles.actionText}>Tap to open</Text></View>
                            </TouchableOpacity> :
                            <>
                                <View style={styles.masthead}>
                                    <Image source={LOGO} resizeMode="contain" style={styles.miniLogo} accessible={false} />
                                    <View style={{ flex: 1 }}><Text style={styles.mastTitle}>VAJIHI SCOUT MUMBRA</Text><Text style={styles.mastSubtitle}>OFFICIAL MEMBERSHIP CARD</Text></View>
                                </View>
                                <View style={styles.goldRule} />
                                {scanMode ? <View style={styles.scanIdentity}>
                                    <Portrait card={data.card} size={72} />
                                    <Text style={[styles.memberName, { textAlign: 'center' }]}>{data.card.name}</Text>
                                    <Text style={styles.numberText}>{data.card.member_number}</Text>
                                    {renderQR()}
                                    <Text style={styles.privacyNote}>Show this screen to the attendance marker. Personal details are hidden.</Text>
                                    <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} onPress={() => setScanMode(false)}><Text style={styles.actionText}>Back to identity card</Text></TouchableOpacity>
                                </View> : <>
                                    <View style={styles.memberRow}>
                                        <Portrait card={data.card} />
                                        <View style={{ flex: 1, minWidth: 0 }}>
                                            <Text style={styles.memberName}>{data.card.name}</Text>
                                            <Text style={styles.position}>{asText(data.card.position)}</Text>
                                            <Text style={styles.numberText}>{data.card.member_number}</Text>
                                        </View>
                                    </View>
                                    <View style={styles.grid}><Field label="Role" value={data.card.role === 'admin' ? 'Administrator' : 'Member'} />
                                        <Field label="Instrument" value={data.card.instrument} />
                                        <Field label="Member since" value={data.card.joining_year} />
                                        <Field label="Badge" value={data.card.badge} /></View>
                                    {data.can_show_qr && <View style={styles.scanPanel}>
                                        {renderQR()}
                                        <TouchableOpacity accessibilityRole="button" onPress={() => { setPrivateOpen(false); setScanMode(true); }} style={styles.goldButton}>
                                            <Ionicons name="scan-outline" color={INK} size={20} /><Text style={styles.goldButtonText}>Show QR only</Text>
                                        </TouchableOpacity>
                                    </View>}
                                    {(data.can_view_contacts || data.can_view_its) && <View style={styles.privatePanel}>
                                        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: privateOpen }} onPress={() => setPrivateOpen(v => !v)} style={styles.privateHeader}>
                                            <Ionicons name="lock-closed-outline" color={GOLD} size={20} /><Text style={[styles.actionText, { flex: 1 }]}>{privateOpen ? 'Hide personal details' : 'Show full personal details'}</Text>
                                            <Ionicons name={privateOpen ? 'chevron-up' : 'chevron-down'} color={GOLD} size={18} />
                                        </TouchableOpacity>
                                        {privateOpen && <View style={{ gap: 11 }}>
                                            <Text style={styles.privacyNote}>Personal information — hide before showing your QR.</Text>
                                            {data.can_view_its && <Field label="ITS Number" value={data.card.its_no} />}
                                            {data.can_view_contacts && <>
                                                <View style={styles.grid}><Field label="Phone" value={data.card.phone} /><Field label="Parent contact" value={data.card.parent_contact} />
                                                    <Field label="Birth date" value={data.card.birth_date} /><Field label="Age" value={data.card.age} /></View>
                                                <Field label="Email address" value={data.card.email_id} />
                                                <Field label="Residential address" value={data.card.full_address} />
                                            </>}
                                        </View>}
                                    </View>}
                                    {!data.can_show_qr && <Text style={styles.privacyNote}>{own ? 'Administrator accounts are not part of the attendance roster.' : 'For attendance, the member must show their own live QR.'}</Text>}
                                    <View style={styles.goldRule} />
                                    <TouchableOpacity accessibilityRole="button" disabled={transitioning} onPress={flip} style={styles.outlineButton}>
                                        <Ionicons name="folder-open-outline" color={GOLD} size={20} /><Text style={styles.actionText}>Close folder</Text>
                                    </TouchableOpacity>
                                </>}
                            </>}
                        </View>
                    </LinearGradient>
                </Animated.View>}
        </ScrollView>
    </SafeAreaView>;
}

const styles = StyleSheet.create({
    header: { paddingHorizontal: 20, paddingBottom: 14, paddingTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
    back: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    pageTitle: { fontSize: rf(23), fontWeight: '800' },
    pageSubtitle: { fontSize: rf(12), marginTop: 3 },
    scroll: { padding: 18, paddingBottom: 30, alignItems: 'center' },
    loading: { padding: 24, alignItems: 'center', gap: 12 },
    cardShadow: { width: '100%', maxWidth: 500, elevation: 7, shadowColor: '#120824', shadowOpacity: 0.22, shadowOffset: { width: 0, height: 7 }, shadowRadius: 15, borderRadius: 26 },
    cardOuter: { padding: 8, borderRadius: 26, borderWidth: 1, borderColor: '#8E6CCB' },
    frame: { borderWidth: 1.5, borderColor: GOLD, borderRadius: 20, padding: 16, overflow: 'hidden', gap: 16 },
    cover: { minHeight: 400, paddingVertical: 22, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', gap: 13 },
    coverTop: { color: LIGHT, fontSize: rf(9), fontWeight: '700', textAlign: 'center' },
    logo: { width: '78%', maxWidth: 178, height: 184 },
    brand: { color: GOLD, fontSize: rf(27), fontWeight: '800', textAlign: 'center', letterSpacing: 1.6 },
    cardType: { color: '#FFF1D1', fontSize: rf(12), fontWeight: '700', textAlign: 'center' },
    goldRule: { height: 1, backgroundColor: '#A8854F', alignSelf: 'stretch', opacity: 0.9 },
    coverName: { color: '#FFF', fontSize: rf(18), fontWeight: '700', textAlign: 'center' },
    coverNumber: { color: GOLD, textAlign: 'center', fontSize: rf(12), fontWeight: '600' },
    cornerTL: { position: 'absolute', top: -8, left: -6, width: 28, height: 28, borderLeftWidth: 2, borderTopWidth: 2, borderColor: GOLD },
    cornerBR: { position: 'absolute', bottom: -8, right: -6, width: 28, height: 28, borderRightWidth: 2, borderBottomWidth: 2, borderColor: GOLD },
    openPill: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 30, paddingHorizontal: 18, paddingVertical: 10, borderColor: '#AC8B53', backgroundColor: '#FFFFFF10', marginTop: 4 },
    masthead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    miniLogo: { width: 46, height: 58 },
    mastTitle: { color: GOLD, fontSize: rf(15), fontWeight: '900', letterSpacing: 0.7 },
    mastSubtitle: { color: LIGHT, fontSize: rf(9), letterSpacing: 1, marginTop: 4, fontWeight: '600' },
    memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    portrait: { borderWidth: 2, borderColor: GOLD, backgroundColor: '#FFFFFF14', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    memberName: { color: '#FFF', fontSize: rf(20), fontWeight: '800', flexShrink: 1 },
    position: { color: GOLD, fontSize: rf(13), fontWeight: '600', marginTop: 4 },
    numberText: { color: LIGHT, fontSize: rf(11), marginTop: 5, fontWeight: '600' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    field: { flexGrow: 1, flexBasis: '43%', minWidth: 0, borderRadius: 11, padding: 10, backgroundColor: '#FFFFFF0D' },
    fieldLabel: { color: '#DFD1ED', fontSize: rf(11), fontWeight: '600', marginBottom: 4 },
    fieldValue: { color: '#FFFFFF', fontSize: rf(13), fontWeight: '600', flexShrink: 1 },
    scanPanel: { backgroundColor: '#140D32A0', borderRadius: 17, padding: 12, alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#725DB3' },
    qrSection: { alignSelf: 'stretch', alignItems: 'center', gap: 8, paddingVertical: 4 },
    qrPaper: { backgroundColor: '#FFFFFF', borderRadius: 10, padding: 6 },
    qrTime: { color: LIGHT, fontSize: rf(11), textAlign: 'center' },
    refresh: { flexDirection: 'row', gap: 6, alignItems: 'center', padding: 9, minHeight: 44 },
    goldButton: { width: '100%', minHeight: 46, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, backgroundColor: GOLD, justifyContent: 'center', alignItems: 'center', gap: 8, flexDirection: 'row' },
    goldButtonText: { color: INK, fontSize: rf(14), fontWeight: '800' },
    privatePanel: { backgroundColor: '#FFFFFF0B', borderWidth: 1, borderColor: '#8A72BA', padding: 10, borderRadius: 14 },
    privateHeader: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center' },
    privacyNote: { color: LIGHT, fontSize: rf(11), lineHeight: rf(16) },
    actionText: { color: GOLD, fontSize: rf(13), fontWeight: '700', textAlign: 'center' },
    outlineButton: { alignSelf: 'center', borderColor: GOLD, borderWidth: 1, paddingHorizontal: 18, paddingVertical: 12, minHeight: 46, gap: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 30 },
    scanIdentity: { alignItems: 'center', gap: 12 },
});
