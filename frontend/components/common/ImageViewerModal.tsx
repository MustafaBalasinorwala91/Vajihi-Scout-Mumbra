import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
type ImageViewerModalProps = { visible: boolean; images: string[]; initialIndex?: number; onClose: () => void; title?: string };
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export default function ImageViewerModal({ visible, images, initialIndex = 0, onClose, title = 'Image Preview' }: ImageViewerModalProps) {
    const { width, height } = useWindowDimensions();
    const [stage, setStage] = useState({ width, height: height * .6 });
    const [index, setIndex] = useState(0);
    const [zoom, setZoom] = useState(100);
    const [failed, setFailed] = useState(false);
    const scale = useRef(new Animated.Value(1)).current;
    const x = useRef(new Animated.Value(0)).current;
    const y = useRef(new Animated.Value(0)).current;
    const current = useRef({ scale: 1, x: 0, y: 0 });
    const gesture = useRef({ distance: 0, startScale: 1, lastX: 0, lastY: 0, pinched: false });
    const safeIndex = clamp(index, 0, Math.max(0, images.length - 1));
    const uri = images[safeIndex];
    const apply = useCallback(
        (s: number, tx: number, ty: number) => {
            s = clamp(s, 1, 4);

            tx = clamp(
                tx,
                -stage.width * (s - 1) / 2,
                stage.width * (s - 1) / 2
            );

            ty = clamp(
                ty,
                -stage.height * (s - 1) / 2,
                stage.height * (s - 1) / 2
            );

            current.current = { scale: s, x: tx, y: ty };

            scale.setValue(s);
            x.setValue(tx);
            y.setValue(ty);

            setZoom(Math.round(s * 100));
        },
        [stage.width, stage.height, scale, x, y]
    );
    const reset = useCallback(() => {
        apply(1, 0, 0);
    }, [apply]);

    useEffect(() => {
        if (visible) {
            setIndex(
                clamp(
                    Math.trunc(initialIndex) || 0,
                    0,
                    Math.max(0, images.length - 1)
                )
            );
        }
    }, [visible, initialIndex, images.length]);

    useEffect(() => {
        setFailed(false);
        reset();
    }, [visible, initialIndex, uri, reset]);
    const move = useCallback((delta: number) => {
        if (images.length > 1) {
            reset();
            setFailed(false);

            setIndex(i =>
                (
                    clamp(i, 0, images.length - 1) +
                    delta +
                    images.length
                ) % images.length
            );
        }
    }, [images.length, reset]);
    const responder = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => { gesture.current = { distance: 0, startScale: current.current.scale, lastX: 0, lastY: 0, pinched: false }; },
        onPanResponderMove: (event, state) => {
            const g = gesture.current;
            const touches = event.nativeEvent.touches;
            if (touches.length >= 2) {
                const d = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
                if (!g.distance) { g.distance = d; g.startScale = current.current.scale; }
                g.pinched = true;
                if (g.distance > 0) apply(g.startScale * d / g.distance, current.current.x, current.current.y);
            } else if (g.distance) { g.distance = 0; }
            else if (current.current.scale > 1) apply(current.current.scale, current.current.x + state.dx - g.lastX, current.current.y + state.dy - g.lastY);
            g.lastX = state.dx; g.lastY = state.dy;
        },
        onPanResponderRelease: (_, state) => {
            if (!gesture.current.pinched && current.current.scale === 1 && Math.abs(state.dx) > 65 && Math.abs(state.dx) > Math.abs(state.dy) * 1.5) move(state.dx < 0 ? 1 : -1);
            gesture.current.distance = 0;
        },
        onPanResponderTerminate: () => { gesture.current.distance = 0; },
    }), [apply, move]);
    const button = (name: React.ComponentProps<typeof Ionicons>['name'], label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={action} style={[styles.button, disabled && { opacity: .4 }]}><Ionicons name={name} size={24} color="#fff" /></Pressable>;
    if (!images.length) return null;
    return <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
        <SafeAreaProvider><SafeAreaView style={styles.backdrop}>
            <StatusBar style="light" />
            <View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.title} numberOfLines={1}>{title}</Text><Text style={styles.secondary}>{safeIndex + 1} / {images.length}</Text></View>{button('close', 'Close image viewer', onClose)}</View>
            <View style={styles.stage} onLayout={e => { const { width: w, height: h } = e.nativeEvent.layout; setStage(old => old.width === w && old.height === h ? old : { width: w, height: h }); }} {...responder.panHandlers}>
                {failed ? <Text style={styles.secondary}>Unable to load image.</Text> : <Animated.Image key={uri} accessibilityLabel={`Photo ${safeIndex + 1}`} source={{ uri }} onError={() => setFailed(true)} resizeMode="contain" style={{ width: stage.width, height: stage.height, transform: [{ translateX: x }, { translateY: y }, { scale }] }} />}
            </View>
            {images.length > 1 && <View style={styles.row}>{button('chevron-back', 'Previous photo', () => move(-1))}<Text style={[styles.secondary, { flex: 1, textAlign: 'center' }]}>Swipe at 100% or use arrows</Text>{button('chevron-forward', 'Next photo', () => move(1))}</View>}
            <View style={styles.zoom}>{button('remove', 'Zoom out', () => apply(current.current.scale - .5, current.current.x, current.current.y), zoom <= 100)}{button('refresh-outline', 'Reset zoom', reset)}<Text style={styles.title}>{zoom}%</Text>{button('add', 'Zoom in', () => apply(current.current.scale + .5, current.current.x, current.current.y), zoom >= 400)}</View>
            <Text style={[styles.secondary, { textAlign: 'center', padding: 8 }]}>Pinch to zoom • drag while zoomed</Text>
        </SafeAreaView></SafeAreaProvider>
    </Modal>;
}
const styles = StyleSheet.create({ backdrop: { flex: 1, backgroundColor: '#080808' }, row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 6, gap: 12 }, title: { color: '#fff', fontSize: 16, fontWeight: '700' }, secondary: { color: '#c9c9c9', fontSize: 12 }, button: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#292929', alignItems: 'center', justifyContent: 'center' }, stage: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, zoom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 6 } });
