import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const DARK_MODE_KEY = 'vajihi_settings_dark_mode';
const light = {
    background: '#f4f4f4', card: '#ffffff', title: '#1a1a2e', subtitle: '#666666', section: '#1a1a2e',
    border: '#F3F0FF', iconBackground: '#f1edff', divider: '#eeeeee', input: '#f7f7fa', inputBorder: '#e6e6ee',
    placeholder: '#707078', surface: '#fafafa', tabBar: '#ffffff', tabBorder: '#e8e8e8', overlay: 'rgba(0,0,0,0.35)',
    primary: '#5B4FCE', accent: '#5B4FCE', onPrimary: '#ffffff', success: '#166534', successBackground: '#DCFCE7',
    warning: '#92400E', warningBackground: '#FEF3C7', danger: '#B91C1C', dangerBackground: '#FEE2E2',
    info: '#1D4ED8', infoBackground: '#DBEAFE', disabled: '#64646E', disabledBackground: '#E5E7EB',
};
export type AppTheme = typeof light;
const dark: AppTheme = {
    background: '#101018', card: '#1b1b27', title: '#ffffff', subtitle: '#b8b8c7', section: '#ffffff',
    border: '#2d2d3d', iconBackground: '#292440', divider: '#30303e', input: '#242431', inputBorder: '#3a3a4a',
    placeholder: '#a5a5b8', surface: '#15151f', tabBar: '#15151f', tabBorder: '#2d2d3d', overlay: 'rgba(0,0,0,0.62)',
    primary: '#5B4FCE', accent: '#B5A8FF', onPrimary: '#ffffff', success: '#86EFAC', successBackground: '#16382B',
    warning: '#FCD34D', warningBackground: '#3B2D16', danger: '#FDA4AF', dangerBackground: '#3B2028',
    info: '#93C5FD', infoBackground: '#1C304C', disabled: '#A1A1AA', disabledBackground: '#30303E',
};
interface ThemeContextType {
    darkMode: boolean;
    theme: AppTheme;
    loadingTheme: boolean;
    setDarkMode: (value: boolean) => Promise<void>;
    toggleDarkMode: () => Promise<void>;
}
const ThemeContext = createContext<ThemeContextType | undefined>(undefined);
export function ThemeProvider({ children }: { children: ReactNode }) {
    const [darkMode, setDarkModeState] = useState(false);
    const [loadingTheme, setLoadingTheme] = useState(true);
    useEffect(() => {
        let mounted = true;
        const loadTheme = async () => {
            try {
                const saved = await AsyncStorage.getItem(DARK_MODE_KEY);
                if (mounted && saved !== null) setDarkModeState(saved === 'true');
            } catch (error) { console.warn('Theme load error:', error); }
            finally { if (mounted) setLoadingTheme(false); }
        };
        void loadTheme();
        return () => { mounted = false; };
    }, []);
    const setDarkMode = useCallback(async (value: boolean) => {
        setDarkModeState(value);
        try { await AsyncStorage.setItem(DARK_MODE_KEY, String(value)); }
        catch (error) { console.warn('Theme save error:', error); }
    }, []);
    const toggleDarkMode = useCallback(async () => { await setDarkMode(!darkMode); }, [darkMode, setDarkMode]);
    const value = useMemo(() => ({ darkMode, theme: darkMode ? dark : light, loadingTheme, setDarkMode, toggleDarkMode }), [darkMode, loadingTheme, setDarkMode, toggleDarkMode]);
    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useTheme() {
    const context = useContext(ThemeContext);
    if (!context) throw new Error('useTheme must be used within a ThemeProvider');
    return context;
}