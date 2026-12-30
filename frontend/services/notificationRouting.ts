import type { Href } from 'expo-router';
import { announcementHref, isAnnouncementId } from './announcements';

export const isNotificationId = (value: unknown): value is string =>
    typeof value === 'string' && /^notif_[a-f0-9]{12}$/.test(value);

export function notificationHref(id: string): Href {
    return isNotificationId(id)
        ? { pathname: '/notification-target', params: { notification_id: id } } as unknown as Href
        : '/notifications';
}

// Routing data is untrusted; it can only select an allowlisted entry point.
// The new route verifies the notification belongs to the signed-in account.
export function notificationResponseHref(data: unknown): Href | null {
    if (!data || typeof data !== 'object') return null;
    const payload = data as Record<string, unknown>;
    if (payload.screen !== 'notifications' && payload.screen !== 'announcement') return null;
    if (isNotificationId(payload.notification_id)) {
        if (payload.screen === 'notifications' && payload.app_update === true) {
            // Even an expired release notice can open the public update checker.
            // The detail route still authorizes access to the stored notice.
            return {
                pathname: '/notification-target',
                params: { notification_id: payload.notification_id, app_update: '1' },
            } as unknown as Href;
        }
        return notificationHref(payload.notification_id);
    }
    if (payload.screen === 'announcement' && isAnnouncementId(payload.announcement_id)) {
        return announcementHref(payload.announcement_id);
    }
    return '/notifications';
}

export type PersonalAttendance = {
    attendance_type: string;
    date: string;
    event_name?: string | null;
    status: string;
};
export type NotificationTarget = {
    kind: string;
    title: string;
    message: string;
    announcement_id?: string;
    attendance?: PersonalAttendance;
};

export function targetHref(target: NotificationTarget, canManageMembers: boolean): Href | null {
    switch (target.kind) {
        case 'attendance': return '/(tabs)/attendance';
        case 'fees': return '/(tabs)/fees';
        case 'profile': return '/(tabs)/profile';
        case 'settings': return '/settings';
        case 'inventory': return '/(tabs)/inventory';
        case 'uniforms': return '/inventory/uniforms';
        case 'achievements': return '/achievements' as Href;
        case 'about': return '/about-band';
        case 'members': return canManageMembers ? '/manage-members' : '/(tabs)/profile';
        case 'announcement':
            return isAnnouncementId(target.announcement_id)
                ? announcementHref(target.announcement_id) : '/announcements' as Href;
        case 'announcements': return '/announcements' as Href;
        // Attendance records, birthday wishes and unrecognized future types
        // remain on the safe, authenticated details screen.
        default: return null;
    }
}

export function localNotificationHref(id: string, announcementId: unknown): Href | null {
    if (isNotificationId(id)) return notificationHref(id);
    return isAnnouncementId(announcementId) ? announcementHref(announcementId) : null;
}
