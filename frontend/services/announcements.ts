import type { Href } from 'expo-router';
import { isAxiosError } from 'axios';
import api from './api';

export const categories = ['Practice', 'Duty', 'Khidmat', 'Event', 'General', 'Urgent'] as const;
export type Category = typeof categories[number];
export type AnnouncementFields = {
  title: string; message: string; category: Category;
  event_date: string | null; event_time: string | null; venue: string | null; pinned: boolean;
};
export type Announcement = AnnouncementFields & {
  announcement_id: string; author_name: string; created_at: string;
  updated_at: string; version: number; revision: number; is_read: boolean;
};
export type ReadStatus = {
  revision: number; total: number;
  read: { user_id: string; name: string; read_at: string }[];
  unread: { user_id: string; name: string }[];
};
export const announcementsHref = '/announcements' as Href;
export const announcementHref = (id: string) => ({ pathname: '/announcement-details', params: { announcement_id: id } }) as Href;
export const manageHref = (id?: string) => (id ? { pathname: '/manage-announcement', params: { announcement_id: id } } : '/manage-announcement') as Href;
export const isAnnouncementId = (value: unknown): value is string => typeof value === 'string' && /^ann_[a-f0-9]{32}$/.test(value);
const endpoint = (id: string) => '/announcements/' + encodeURIComponent(id);
export async function listAnnouncements(limit = 20, offset = 0, signal?: AbortSignal) {
  return (await api.get<{ items: Announcement[]; has_more: boolean }>('/announcements', { params: { limit, offset }, signal })).data;
}
export async function getAnnouncement(id: string, signal?: AbortSignal) {
  return (await api.get<Announcement>(endpoint(id), { signal })).data;
}
export async function markAnnouncementRead(id: string, revision: number, signal?: AbortSignal) {
  await api.post(endpoint(id) + '/read', { revision }, { signal });
}
export async function createAnnouncement(fields: AnnouncementFields, request_id: string) {
  return (await api.post<Announcement>('/announcements', { ...fields, request_id })).data;
}
export async function updateAnnouncement(id: string, fields: AnnouncementFields, version: number, notify_members: boolean) {
  return (await api.put<Announcement>(endpoint(id), { ...fields, version, notify_members })).data;
}
export async function deleteAnnouncement(id: string) { await api.delete(endpoint(id)); }
export async function getReadStatus(id: string, signal?: AbortSignal) {
  return (await api.get<ReadStatus>(endpoint(id) + '/read-status', { signal })).data;
}
export function errorText(error: unknown, fallback: string) {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (error.response?.status === 422) return 'Check the announcement fields and try again.';
  }
  return fallback;
}
export function postedAt(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 'Date unavailable' : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function eventLabel(item: AnnouncementFields) {
  const parts: string[] = [];
  if (item.event_date) {
    const d = new Date(item.event_date + 'T00:00:00+05:30');
    if (!Number.isNaN(d.getTime())) parts.push(d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));
  }
  if (item.event_time) {
    const [h, m] = item.event_time.split(':').map(Number);
    parts.push((h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM') + ' IST');
  }
  return parts.join(' · ');
}
