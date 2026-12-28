import React, { useCallback, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { Announcement, ReadStatus, getAnnouncement, markAnnouncementRead, getReadStatus, deleteAnnouncement, isAnnouncementId, announcementsHref, manageHref, postedAt, eventLabel, errorText } from '../services/announcements';

export default function AnnouncementDetails() {
  const router = useRouter();
  const { announcement_id: id } = useLocalSearchParams<{ announcement_id?: string }>();
  const { theme, darkMode } = useTheme();
  const { user } = useAuth();
  const admin = user?.role === 'admin';
  const [item, setItem] = useState<Announcement | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [readStatus, setReadStatus] = useState<ReadStatus | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteLock = useRef(false);
  const detailRequest = useRef<AbortController | null>(null);
  const statusRequest = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    detailRequest.current?.abort(); statusRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setItem(null); setReadStatus(null); setStatusError(''); setStatusBusy(false); setError(''); setReadError(''); setBusy(true); setConfirmDelete(false);
    try {
      if (!isAnnouncementId(id)) throw new Error('Invalid announcement');
      const data = await getAnnouncement(id, controller.signal);
      if (controller.signal.aborted) return;
      setItem(data); setBusy(false);
      if (!data.is_read) {
        try {
          await markAnnouncementRead(id, data.revision, controller.signal);
          if (!controller.signal.aborted) setItem({ ...data, is_read: true });
        } catch (e) {
          if (!controller.signal.aborted) setReadError(errorText(e, 'Unable to confirm read status. Reload to retry.'));
        }
      }
    } catch (e) { if (!controller.signal.aborted) setError(errorText(e, 'Unable to open this announcement.')); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }, [id, user?.user_id]);
  useFocusEffect(useCallback(() => { void load(); return () => { detailRequest.current?.abort(); statusRequest.current?.abort(); }; }, [load]));
  async function showStatus() {
    if (!admin || !isAnnouncementId(id) || !item) return;
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    setStatusBusy(true); setStatusError(''); setReadStatus(null);
    try {
      const result = await getReadStatus(id, controller.signal);
      if (controller.signal.aborted) return;
      if (result.revision !== item.revision) { setStatusError('Announcement updated. Reload to see the latest read status.'); return; }
      setReadStatus(result);
    } catch (e) { if (!controller.signal.aborted) setStatusError(errorText(e, 'Unable to load member read status.')); }
    finally { if (!controller.signal.aborted) setStatusBusy(false); }
  }
  async function remove() {
    if (!admin || !isAnnouncementId(id) || deleteLock.current) return;
    deleteLock.current = true; setDeleting(true); setError('');
    try { await deleteAnnouncement(id); router.replace(announcementsHref); }
    catch (e) { setError(errorText(e, 'Unable to remove announcement. Reload to confirm its status.')); }
    finally { deleteLock.current = false; setDeleting(false); setConfirmDelete(false); }
  }
  const when = item ? eventLabel(item) : '';
  const back = () => router.canGoBack() ? router.back() : router.replace(announcementsHref);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar style={darkMode ? 'light' : 'dark'} />
      <View style={s.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={10} onPress={back}><Ionicons name="arrow-back" size={24} color={theme.title} /></Pressable>
        <Text style={[s.heading, { color: theme.title }]}>Announcement</Text>
      </View>
      {busy ? <ActivityIndicator color={theme.accent} /> : <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 32 }}>
        {!!error && <Text style={{ color: theme.danger, marginBottom: 14 }}>{error}</Text>}
        {!item ? <Pressable onPress={() => void load()}><Text style={{ color: theme.accent, fontWeight: '700' }}>Retry</Text></Pressable> : <>
          <View style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={{ color: item.category === 'Urgent' ? theme.danger : theme.accent, fontWeight: '700' }}>{item.category}{item.pinned ? ' · Pinned' : ''}</Text>
            <Text style={[s.title, { color: theme.title }]}>{item.title}</Text>
            <Text style={[s.meta, { color: theme.subtitle }]}>Posted by {item.author_name} · {postedAt(item.created_at)}{item.version > 1 ? ' · Updated' : ''}</Text>
            {(!!when || !!item.venue) && <View style={[s.event, { backgroundColor: theme.iconBackground }]}>
              {!!when && <Text style={{ color: theme.title, fontWeight: '600' }}>{when}</Text>}
              {!!item.venue && <Text style={{ color: theme.title, marginTop: when ? 5 : 0 }}>Venue: {item.venue}</Text>}
            </View>}
            <Text selectable style={[s.message, { color: theme.title }]}>{item.message}</Text>
          </View>
          {!!readError && <Pressable onPress={() => void load()}><Text style={{ color: theme.warning, paddingVertical: 10 }}>{readError} Tap to reload.</Text></Pressable>}
          {admin && <>
            <View style={s.actions}>
              <Pressable accessibilityRole="button" disabled={deleting} onPress={() => router.push(manageHref(item.announcement_id))} style={[s.button, { backgroundColor: theme.primary }]}><Text style={{ color: theme.onPrimary, fontWeight: '700' }}>Edit</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={deleting} onPress={() => setConfirmDelete(true)} style={[s.button, { backgroundColor: theme.dangerBackground }]}><Text style={{ color: theme.danger, fontWeight: '700' }}>Delete</Text></Pressable>
            </View>
            {confirmDelete && <View style={[s.card, { backgroundColor: theme.dangerBackground, borderColor: theme.danger, marginTop: 12 }]}>
              <Text style={{ color: theme.danger, fontWeight: '700' }}>Remove this announcement for everyone?</Text>
              <Text style={{ color: theme.title, marginTop: 6 }}>Previously delivered phone notifications cannot be recalled.</Text>
              <View style={s.actions}>
                <Pressable disabled={deleting} onPress={() => setConfirmDelete(false)} style={s.button}><Text style={{ color: theme.title }}>Cancel</Text></Pressable>
                <Pressable disabled={deleting} onPress={() => void remove()} style={s.button}><Text style={{ color: theme.danger, fontWeight: '700' }}>{deleting ? 'Removing…' : 'Confirm delete'}</Text></Pressable>
              </View>
            </View>}
            <Pressable accessibilityRole="button" disabled={statusBusy || deleting} onPress={() => void showStatus()} style={[s.card, { backgroundColor: theme.card, borderColor: theme.border, marginTop: 16 }]}>
              <Text style={{ color: theme.accent, fontWeight: '700' }}>{statusBusy ? 'Loading read status…' : readStatus ? 'Refresh member read status' : 'View member read status'}</Text>
            </Pressable>
            {!!statusError && <Text style={{ color: theme.danger, marginTop: 10 }}>{statusError}</Text>}
            {readStatus && <View style={[s.card, { backgroundColor: theme.card, borderColor: theme.border, marginTop: 12 }]}>
              <Text style={[s.heading, { color: theme.title }]}>{readStatus.read.length} / {readStatus.total} members opened</Text>
              <Text style={[s.group, { color: theme.success }]}>Read ({readStatus.read.length})</Text>
              {readStatus.read.map(member => <View key={member.user_id} style={s.member}><Text style={{ color: theme.title }}>{member.name}</Text><Text style={{ color: theme.subtitle, fontSize: 12 }}>{postedAt(member.read_at)}</Text></View>)}
              <Text style={[s.group, { color: theme.warning }]}>Not opened ({readStatus.unread.length})</Text>
              {readStatus.unread.map(member => <Text key={member.user_id} style={[s.member, { color: theme.title }]}>{member.name}</Text>)}
              <Text style={{ color: theme.subtitle, fontSize: 12, marginTop: 12 }}>Read status records opening the latest version, not confirmation of attendance.</Text>
            </View>}
          </>}
        </>}
      </ScrollView>}
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 },
  heading: { fontSize: 20, fontWeight: '800', flexShrink: 1 },
  card: { borderWidth: 1, borderRadius: 18, padding: 18 }, title: { fontSize: 25, fontWeight: '800', marginTop: 12 },
  meta: { fontSize: 12, lineHeight: 18, marginTop: 10 }, event: { padding: 14, borderRadius: 12, marginTop: 18 },
  message: { fontSize: 16, lineHeight: 25, marginTop: 20 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 16 },
  button: { minHeight: 44, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, justifyContent: 'center', alignItems: 'center', flexGrow: 1 },
  group: { fontWeight: '700', marginTop: 18, fontSize: 16 }, member: { marginTop: 10 },
});
