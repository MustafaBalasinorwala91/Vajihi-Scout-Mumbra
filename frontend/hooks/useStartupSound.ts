import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';

export const STARTUP_SOUND_KEY = 'vajihi_settings_startup_sound';
let launchHandled = false;

export function useStartupSound() {
    useEffect(() => {
        if (Platform.OS === 'web' || launchHandled) return;
        let cancelled = false;
        let player: ReturnType<typeof createAudioPlayer> | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const release = () => {
            if (timer) clearTimeout(timer);
            if (player) {
                try { player.remove(); } catch { /* Playback must not affect navigation. */ }
                player = undefined;
            }
        };
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') { cancelled = true; release(); }
        });
        void (async () => {
            try {
                const preference = await AsyncStorage.getItem(STARTUP_SOUND_KEY);
                if (cancelled || launchHandled) return;
                launchHandled = true;
                if (preference === 'false' || AppState.currentState !== 'active') return;
                await setAudioModeAsync({ playsInSilentMode: false, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' });
                if (cancelled || AppState.currentState !== 'active') return;
                player = createAudioPlayer(require('../assets/audio/startup-sound.mp3'));
                player.volume = 0.45;
                player.play();
                timer = setTimeout(release, 6500);
            } catch { release(); }
        })();
        return () => { cancelled = true; subscription.remove(); release(); };
    }, []);
}
