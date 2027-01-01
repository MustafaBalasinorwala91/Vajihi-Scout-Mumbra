import React, { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator, AppState, Image, Linking, Modal, Platform, ScrollView,
    StyleSheet, Text, TouchableOpacity, Vibration, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { isAxiosError } from 'axios';
import { useTheme } from '../../contexts/ThemeContext';
import { rf } from '../../utils/fonts';
import api from '../../services/api';

export type ScanFeedback = {
    name: string; picture?: string | null;
    status: 'present' | 'already' | 'changed' | 'not-in-roster';
};

type Props = {
    onClose: () => void;
    onVerified: (userId: string, picture?: string | null) => ScanFeedback;
    eventName: string;
    date: string;
    present: number;
    total: number;
};

// This modal is mounted only from the existing attendance marking screen.
// It never writes attendance; verified members update the parent's draft map.
export default function AttendanceQRScanner({ onClose, onVerified, eventName, date, present, total }: Props) {
    const { theme } = useTheme();
    const [permission, requestPermission] = useCameraPermissions();
    const [active, setActive] = useState(AppState.currentState === 'active');
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
    const [error, setError] = useState('');
    const [torch, setTorch] = useState(false);
    const [cameraError, setCameraError] = useState(false);
    const [cameraKey, setCameraKey] = useState(0);
    const [photoError, setPhotoError] = useState(false);
    const inFlight = useRef(false);
    const lastCode = useRef('');
    const request = useRef<AbortController | null>(null);
    const cooldown = useRef<ReturnType<typeof setTimeout> | null>(null);
    const live = useRef(true);
    const verified = useRef(onVerified);
    verified.current = onVerified;

    useEffect(() => {
        live.current = true;
        const subscription = AppState.addEventListener('change', state => {
            setActive(state === 'active');
            if (state !== 'active') {
                request.current?.abort();
                if (cooldown.current) clearTimeout(cooldown.current);
                inFlight.current = false;
                lastCode.current = '';
                setBusy(false);
                setFeedback(null);
            }
        });
        return () => {
            live.current = false;
            request.current?.abort();
            if (cooldown.current) clearTimeout(cooldown.current);
            subscription.remove();
        };
    }, []);

    const close = () => {
        request.current?.abort();
        onClose();
    };

    const scan = async ({ data }: BarcodeScanningResult) => {
        if (!live.current || !active || inFlight.current || !data || lastCode.current === data) return;
        lastCode.current = data;
        inFlight.current = true;
        setBusy(true); setFeedback(null); setError(''); setPhotoError(false);
        const controller = new AbortController();
        request.current = controller;
        try {
            if (!data.startsWith('VSM1.') || data.length > 1024) {
                setError('This is not a Vajihi attendance QR.');
                return;
            }
            const response = await api.post('/identity-card/verify?include_picture=true', { token: data }, { signal: controller.signal });
            if (!live.current || controller.signal.aborted) return;
            const id = response.data?.user_id;
            if (typeof id !== 'string' || !id) throw new Error('Invalid response');
            const picture = response.data?.picture;
            const result = verified.current(id, typeof picture === 'string' || picture === null ? picture : undefined);
            setFeedback(result);
            if (result.status !== 'not-in-roster' && Platform.OS !== 'web') {
                try { Vibration.vibrate(70); } catch { /* feedback must not affect the draft */ }
            }
        } catch (e) {
            if (!live.current || controller.signal.aborted) return;
            const status = isAxiosError(e) ? e.response?.status : undefined;
            setError(status === 410 ? 'QR expired. Ask the member to refresh it.'
                : status === 400 ? 'Invalid Vajihi attendance QR.'
                : status === 404 ? 'Member is no longer eligible for attendance.'
                : status === 403 || status === 401 ? 'Attendance access denied. Sign in again or check your permissions.'
                : 'Could not verify QR. Check your connection and retry. No attendance was marked.');
        } finally {
            if (live.current && !controller.signal.aborted) {
                // Keep the camera ready without re-submitting the same code on every frame.
                cooldown.current = setTimeout(() => {
                    inFlight.current = false;
                    if (live.current) setBusy(false);
                }, 900);
            }
        }
    };

    const retry = () => {
        if (inFlight.current) return;
        lastCode.current = ''; setError(''); setFeedback(null);
        if (cameraError) { setCameraError(false); setCameraKey(v => v + 1); }
    };
    const resultColor = feedback?.status === 'not-in-roster' ? theme.warning : theme.success;

    return <Modal visible animationType="slide" onRequestClose={close}>
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
            <View style={styles.header}>
                <TouchableOpacity onPress={close} style={[styles.close, { backgroundColor: theme.iconBackground }]} accessibilityRole="button" accessibilityLabel="Close camera and return to manual marking">
                    <Ionicons name="arrow-back" size={23} color={theme.title} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}><Text style={[styles.heading, { color: theme.title }]}>Scan Attendance QR</Text>
                    <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>{eventName} · {date}</Text></View>
            </View>
            <ScrollView contentContainerStyle={styles.body}>
                <View style={[styles.progress, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <Text style={{ color: theme.subtitle, fontSize: rf(13) }}>Marked present in this draft</Text>
                    <Text style={{ color: theme.accent, fontSize: rf(21), fontWeight: '800' }}>{present} / {total}</Text>
                    <View style={[styles.track, { backgroundColor: theme.iconBackground }]}><View style={{ height: 6, width: `${total ? Math.min(100, present / total * 100) : 0}%`, backgroundColor: theme.accent, borderRadius: 10 }} /></View>
                </View>
                {!permission ? <ActivityIndicator color={theme.accent} /> : !permission.granted ? <View style={[styles.info, { backgroundColor: theme.card }]}>
                    <Ionicons name="camera-outline" size={36} color={theme.accent} />
                    <Text style={{ color: theme.title, fontWeight: '700', fontSize: rf(16) }}>Camera access is required</Text>
                    <Text style={{ color: theme.subtitle, textAlign: 'center' }}>Allow camera access to scan the member's identity card. Manual marking is always available.</Text>
                    <TouchableOpacity style={styles.primary} accessibilityRole="button" onPress={() => {
                        if (permission.canAskAgain) void requestPermission().catch(() => setError('Unable to request camera permission.'));
                        else void Linking.openSettings().catch(() => setError('Open app settings manually to enable the camera.'));
                    }}><Text style={styles.primaryText}>{permission.canAskAgain ? 'Allow camera' : 'Open settings'}</Text></TouchableOpacity>
                </View> : <View style={styles.cameraWrap}>
                    {active && !cameraError && <CameraView key={cameraKey} style={StyleSheet.absoluteFillObject}
                        facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                        enableTorch={torch} onBarcodeScanned={busy ? undefined : result => void scan(result)}
                        onMountError={() => { setCameraError(true); setError('Camera could not start. Retry or mark manually.'); }} />}
                    <View pointerEvents="none" style={styles.cameraOverlay}>
                        <View style={styles.scanFrame}><View style={styles.line} /></View>
                        <Text style={styles.cameraHint}>{busy ? 'Verifying…' : 'Place the member’s QR inside the frame'}</Text>
                    </View>
                    {busy && <ActivityIndicator style={styles.spinner} color="#FFF" size="large" />}
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={torch ? 'Turn flashlight off' : 'Turn flashlight on'}
                        style={styles.flash} onPress={() => setTorch(v => !v)}><Ionicons name={torch ? 'flash-off' : 'flash'} size={23} color="#FFF" /></TouchableOpacity>
                </View>}
                {error ? <View style={[styles.result, { backgroundColor: theme.dangerBackground }]}>
                    <Ionicons name="alert-circle-outline" color={theme.danger} size={29}/><Text style={{ flex: 1, color: theme.danger, fontSize: rf(13) }}>{error}</Text>
                </View> : feedback ? <View style={[styles.result, { backgroundColor: feedback.status === 'not-in-roster' ? theme.warningBackground : theme.successBackground }]}>
                    {feedback.picture && !photoError ? <Image source={{ uri: feedback.picture }} style={styles.avatar} onError={() => setPhotoError(true)} /> :
                        <View style={[styles.avatar, { backgroundColor: theme.card, alignItems: 'center', justifyContent: 'center' }]}><Ionicons name="person" color={resultColor} size={25}/></View>}
                    <View style={{ flex: 1 }}><Text style={{ fontWeight: '800', color: theme.title, fontSize: rf(16) }}>{feedback.name}</Text>
                        <Text style={{ color: resultColor, fontSize: rf(13), marginTop: 4 }}>
                            {feedback.status === 'not-in-roster' ? 'Not in this attendance roster — not marked'
                                : feedback.status === 'already' ? 'Already marked Present'
                                : feedback.status === 'changed' ? 'Changed from Absent to Present'
                                : 'Marked Present in the draft'}
                        </Text></View>
                    <Ionicons name={feedback.status === 'not-in-roster' ? 'alert-circle' : 'checkmark-circle'} color={resultColor} size={25}/>
                </View> : <Text style={{ color: theme.subtitle, textAlign: 'center' }}>Verify the displayed photograph against the person. All marks are saved only when you submit attendance.</Text>}
                {(!!error || !!feedback) && <TouchableOpacity disabled={busy} onPress={retry} style={{ padding: 12, opacity: busy ? 0.5 : 1 }} accessibilityRole="button">
                    <Text style={{ color: theme.accent, fontWeight: '700', textAlign: 'center' }}>Scan again</Text>
                </TouchableOpacity>}
                <TouchableOpacity accessibilityRole="button" onPress={close} style={styles.primary}>
                    <Ionicons name="list-outline" color="#FFF" size={22}/><Text style={styles.primaryText}>Return to manual marking</Text>
                </TouchableOpacity>
            </ScrollView>
        </SafeAreaView>
    </Modal>;
}

const styles = StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18 },
    close: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    heading: { fontSize: rf(21), fontWeight: '800' },
    body: { padding: 18, paddingTop: 0, gap: 14 },
    progress: { borderRadius: 17, borderWidth: 1, padding: 14, gap: 6 },
    track: { height: 6, borderRadius: 10, overflow: 'hidden' },
    cameraWrap: { height: 310, backgroundColor: '#14121A', borderRadius: 20, overflow: 'hidden', justifyContent: 'center' },
    cameraOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 18 },
    scanFrame: { width: 210, height: 210, borderColor: '#F2D38D', borderWidth: 3, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
    line: { height: 2, backgroundColor: '#A2E7BA', width: '90%' },
    cameraHint: { color: '#FFF', fontSize: rf(12), paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: '#000B', textAlign: 'center' },
    spinner: { position: 'absolute', alignSelf: 'center' },
    flash: { position: 'absolute', top: 12, right: 12, borderRadius: 23, width: 46, height: 46, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0009' },
    info: { borderRadius: 18, padding: 20, gap: 12, alignItems: 'center' },
    result: { borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
    avatar: { width: 52, height: 52, borderRadius: 26 },
    primary: { backgroundColor: '#5B3DF5', minHeight: 50, borderRadius: 14, padding: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
    primaryText: { color: '#FFF', fontSize: rf(14), fontWeight: '800', textAlign: 'center' },
});
