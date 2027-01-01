import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, StyleSheet, TouchableOpacity, View, AccessibilityInfo } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../../services/api';
import { rf } from '../../utils/fonts';
import { useAuth } from '../../contexts/AuthContext';
interface Props { color?: string; size?: number }
export default function NotificationBell({ color = '#fff', size = rf(28) }: Props) {
    const router = useRouter();
    const { user } = useAuth();
    const [hasUnread, setHasUnread] = useState(false);
    const [focused, setFocused] = useState(false);
    const [reduceMotion, setReduceMotion] = useState(true);
    const shake = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        let active = true;
        AccessibilityInfo.isReduceMotionEnabled().then(v => { if (active) setReduceMotion(v); }).catch(() => { });
        const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => { active = false; sub.remove(); };
    }, []);
    useFocusEffect(useCallback(() => {
        let active = true;
        let pending = false;
        const controller = new AbortController();
        setFocused(true);
        setHasUnread(false);
        const load = async () => {
            if (pending || !active || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
            pending = true;
            try {
                const token = await AsyncStorage.getItem('session_token');
                if (!active) return;
                if (!token || !user?.user_id) { setHasUnread(false); return; }
                const response = await api.get('/notifications/unread-count', { signal: controller.signal });
                if (active && typeof response.data?.count === 'number') setHasUnread(response.data.count > 0);
            } catch (error: any) {
                if (active && [401, 403].includes(error?.response?.status)) setHasUnread(false);
            } finally { pending = false; }
        };
        void load();
        const timer = setInterval(load, 60000);
        const subscription = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
        return () => { active = false; controller.abort(); clearInterval(timer); subscription.remove(); setFocused(false); };
    }, [user?.user_id]));
    useEffect(() => {
        if (!hasUnread || !focused || reduceMotion) { shake.setValue(0); return; }
        const loop = Animated.loop(Animated.sequence([
            ...[1, -1, 1, 0].map(toValue => Animated.timing(shake, { toValue, duration: 120, useNativeDriver: true, isInteraction: false })),
            Animated.delay(2500),
        ]));
        loop.start();
        return () => { loop.stop(); shake.setValue(0); };
    }, [hasUnread, focused, reduceMotion, shake]);
    return <TouchableOpacity accessibilityRole="button" accessibilityLabel={hasUnread ? 'Notifications, unread messages' : 'Notifications'} activeOpacity={0.8} style={styles.container} onPress={() => router.push('/notifications')}>
        <Animated.View style={{ transform: [{ rotate: shake.interpolate({ inputRange: [-1, 1], outputRange: ['-12deg', '12deg'] }) }] }}>
            <Ionicons name="notifications" size={size} color={color} />
        </Animated.View>
        {hasUnread && <View style={styles.dot} />}
    </TouchableOpacity>;
}
const styles = StyleSheet.create({ container: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }, dot: { position: 'absolute', top: 4, right: 4, width: 12, height: 12, borderRadius: 6, backgroundColor: '#FF3B30', borderWidth: 2, borderColor: '#fff' } });
