import React, { useCallback, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, StyleSheet, AppState } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { Announcement, listAnnouncements, announcementsHref, announcementHref, manageHref } from '../../services/announcements';
import AnnouncementCard from '../announcements/AnnouncementCard';
import { rf } from '../../utils/fonts';

export default function AnnouncementsSection({ refreshKey }: { refreshKey: number }) {
  const { theme } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    setItems([]); setLoading(true); setFailed(false);
    if (!user?.user_id) { setLoading(false); return () => controller.abort(); }
    let fetching = false;
    const refresh = async () => {
      if (fetching || controller.signal.aborted) return;
      fetching = true;
      try {
        const result = await listAnnouncements(2, 0, controller.signal);
        if (!controller.signal.aborted) { setItems(result.items); setFailed(false); }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        fetching = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void refresh();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 45000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { controller.abort(); clearInterval(timer); subscription.remove(); };
  }, [refreshKey, user?.user_id]));
  return (
    <View style={s.section}>
      <View style={s.headingRow}>
        <Text style={[s.heading, { color: theme.section }]}>Announcements</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push(announcementsHref)} hitSlop={8}><Text style={{ color: theme.accent, fontWeight: '700', fontSize: rf(14) }}>View all ›</Text></Pressable>
      </View>
      {loading ? <ActivityIndicator color={theme.accent} /> : failed ? <Text style={{ color: theme.subtitle }}>Unable to load announcements. Open View all to retry.</Text> :
        items.length ? items.map(item => <AnnouncementCard key={item.announcement_id} item={item} onPress={() => router.push(announcementHref(item.announcement_id))} />) :
          <View style={[s.empty, { backgroundColor: theme.card, borderColor: theme.border }]}><Text style={{ color: theme.subtitle }}>No announcements yet.</Text></View>}
      {user?.role === 'admin' && <Pressable accessibilityRole="button" onPress={() => router.push(manageHref())} style={[s.create, { borderColor: theme.accent }]}><Text style={{ color: theme.accent, fontWeight: '700', textAlign: 'center' }}>+ New announcement</Text></Pressable>}
    </View>
  );
}
const s = StyleSheet.create({
  section: { marginTop: 26, paddingHorizontal: 18 },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  heading: { fontSize: rf(22), fontWeight: '800' },
  empty: { padding: 16, borderWidth: 1, borderRadius: 16 },
  create: { padding: 12, borderWidth: 1, borderRadius: 12, marginTop: 8 },
});
