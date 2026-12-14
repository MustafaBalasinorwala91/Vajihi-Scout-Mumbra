import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

const backendUrl = (process.env.EXPO_PUBLIC_BACKEND_URL ?? '')
    .trim()
    .replace(/\/+$/, '');

const baseURL = backendUrl
    ? `${backendUrl.replace(/\/api$/i, '')}/api`
    : undefined;

const api = axios.create({
    baseURL,
    timeout: 30000,
    headers: {
        'Content-Type': 'application/json',
    },
});

api.interceptors.request.use(async (config) => {
    if (!baseURL || !/^https?:\/\/[^/\s]+/i.test(baseURL)) {
        throw new Error('Invalid or missing EXPO_PUBLIC_BACKEND_URL. Check your frontend environment configuration.');
    }

    const token = await AsyncStorage.getItem('session_token');
    if (token && !config.headers.has('Authorization')) {
        config.headers.set('Authorization', `Bearer ${token}`);
    }

    return config;
});

export default api;
