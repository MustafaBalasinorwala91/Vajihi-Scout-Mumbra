import React, { useCallback, useRef, useState } from 'react';
import { View, Text, Pressable, FlatList, RefreshControl, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { Announcement, listAnnouncements, announcementHref, manageHref } from '../services/announcements';
import AnnouncementCard from '../components/announcements/AnnouncementCard';

export default function AnnouncementsScreen() {
  const router = useRouter();
  const { theme, darkMode } = useTheme();
  const { user } = useAuth();
  const [items, setItems] = useState<Announcement[]>([]);
  const [busy, setBusy] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const offset = useRef(0);
  const load = useCallback(async (append = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    if (!append) { offset.current = 0; setMore(false); }
    try {
      const data = await listAnnouncements(20, append ? offset.current : 0, controller.signal);
      if (controller.signal.aborted) return;
      offset.current += data.items.length;
      setItems(previous => append ? [...new Map([...previous, ...data.items].map(item => [item.announcement_id, item] as const)).values()] : data.items);
      setMore(data.has_more);
    } catch { if (!controller.signal.aborted) setError('Unable to load announcements. Please try again.'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }, [user?.user_id]);
  useFocusEffect(useCallback(() => { setItems([]); void load(); return () => request.current?.abort(); }, [load]));
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar style={darkMode ? 'light' : 'dark'} />
      <View style={s.header}>
        <Pressable accessibilityLabel="Go back" accessibilityRole="button" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}><Ionicons name="arrow-back" size={24} color={theme.title} /></Pressable>
        <Text style={[s.title, { color: theme.title }]}>Announcements</Text>
      </View>
      {user?.role === 'admin' && <Pressable accessibilityRole="button" onPress={() => router.push(manageHref())} style={[s.primary, { backgroundColor: theme.primary }]}><Text style={{ color: theme.onPrimary, fontWeight: '700' }}>+ New announcement</Text></Pressable>}
      <FlatList data={items} keyExtractor={item => item.announcement_id} contentContainerStyle={{ padding: 18, paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={busy && items.length > 0} onRefresh={() => void load()} tintColor={theme.accent} colors={[theme.accent]} />}
        ListHeaderComponent={error ? <Pressable onPress={() => void load()} style={{ marginBottom: 14 }}><Text style={{ color: theme.danger }}>{error} Tap to retry.</Text></Pressable> : null}
        ListEmptyComponent={busy ? <ActivityIndicator color={theme.accent} /> : error ? null : <Text style={{ textAlign: 'center', color: theme.subtitle, marginTop: 40 }}>No announcements have been published.</Text>}
        ListFooterComponent={more ? <Pressable disabled={busy} onPress={() => void load(true)} style={{ padding: 16, alignItems: 'center' }}>{busy ? <ActivityIndicator color={theme.accent} /> : <Text style={{ color: theme.accent, fontWeight: '700' }}>Load more</Text>}</Pressable> : null}
        renderItem={({ item }) => <AnnouncementCard item={item} onPress={() => router.push(announcementHref(item.announcement_id))} />}
      />
    </SafeAreaView>
  );
}
const s = StyleSheet.create({ header: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 }, title: { fontSize: 24, fontWeight: '800', flex: 1 }, primary: { marginHorizontal: 18, borderRadius: 14, padding: 15, alignItems: 'center' } });
