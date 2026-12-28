import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

export async function registerForPushNotifications(): Promise<string | null> {
    if (Platform.OS !== 'android' && Platform.OS !== 'ios') return null;
    if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
    if (!Device.isDevice) return null;

    try {
        const Notifications = await import('expo-notifications');
        Notifications.setNotificationHandler({
            handleNotification: async () => ({
                shouldShowBanner: true,
                shouldShowList: true,
                shouldPlaySound: true,
                shouldSetBadge: false,
            }),
        });

        if (Platform.OS === 'android') {
            await Notifications.setNotificationChannelAsync('default', {
                name: 'default',
                importance: Notifications.AndroidImportance.MAX,
            });
        }

        let { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted') {
            ({ status } = await Notifications.requestPermissionsAsync());
        }
        if (status !== 'granted') return null;

        const projectId = Constants.easConfig?.projectId ??
            Constants.expoConfig?.extra?.eas?.projectId;
        if (typeof projectId !== 'string' || !projectId) {
            if (__DEV__) console.warn('Push registration skipped: EAS project ID missing.');
            return null;
        }

        const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
        return data;
    } catch {
        if (__DEV__) console.warn('Push registration failed. Check native notification configuration and connectivity.');
        return null;
    }
}
