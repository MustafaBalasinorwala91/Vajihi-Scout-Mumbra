import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { useFocusEffect, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { rf } from '../utils/fonts';
import api from '../services/api';

type Member = { user_id: string; name: string; picture?: string | null; instrument?: string | null; tag?: string | null; badge?: string | null; role?: string };
type PositionTag = { value: string; name: string; color?: string };

function isMember(value: unknown): value is Member {
  if (!value || typeof value !== 'object') return false;
  const member = value as Partial<Member>;
  return typeof member.user_id === 'string' && !!member.user_id && typeof member.name === 'string';
}

function isPositionTag(value: unknown): value is PositionTag {
  if (!value || typeof value !== 'object') return false;
  const tag = value as Partial<PositionTag>;
  return typeof tag.value === 'string' && typeof tag.name === 'string';
}

function position(value?: string | null) {
  return value ? value.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Scout';
}

function chipColor(color: unknown, fallback: string) {
  return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function foreground(background: string) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16) / 255);
  const [r, g, b] = rgb.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.179 ? '#111118' : '#FFFFFF';
}

export default function MembersDirectory() {
  const { theme } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const [members, setMembers] = useState<Member[]>([]);
  const [tags, setTags] = useState<PositionTag[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    try {
      if (!user?.user_id) throw new Error('Authentication required');
      const options = { signal: controller.signal };
      const [directory, positions] = await Promise.allSettled([
        api.get('/members-directory', options),
        api.get('/tags', options),
      ]);
      if (controller.signal.aborted) return;
      if (directory.status !== 'fulfilled' || !Array.isArray(directory.value.data) || !directory.value.data.every(isMember)) {
        throw new Error('Invalid directory response');
      }
      setMembers(directory.value.data);
      // A failed tag lookup should not prevent access to the member directory.
      if (positions.status === 'fulfilled' && Array.isArray(positions.value.data)) {
        setTags(positions.value.data.filter(isPositionTag));
      }
    } catch {
      if (!controller.signal.aborted) setError('Unable to load members. Tap to retry.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [user?.user_id]);

  useFocusEffect(useCallback(() => {
    setMembers([]); setTags([]); setSearch(''); void load();
    return () => request.current?.abort();
  }, [load]));

  const tagMap = useMemo(() => new Map(tags.map(tag => [tag.value, tag])), [tags]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter(member => !q || [
      member.name, member.instrument,
      member.tag ? tagMap.get(member.tag)?.name || position(member.tag) : 'Scout',
      member.badge,
    ].some(v => typeof v === 'string' && v.toLowerCase().includes(q)));
  }, [members, search, tagMap]);

  return (
    <View style={[s.container, { backgroundColor: theme.background }]}>
      {focused && <StatusBar style="light" />}
      <LinearGradient colors={['#2B145A', '#5B3DF5']} style={[s.header, { paddingTop: insets.top + 16 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}
          style={({ pressed }) => [s.backButton, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
        </Pressable>
        <View style={s.headerContent}>
          <Text style={s.heading}>Members</Text>
          <Text style={s.headerSubtitle}>View Scout members</Text>
        </View>
      </LinearGradient>

      <View style={[s.search, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Ionicons name="search-outline" size={23} color={theme.subtitle} />
        <TextInput
          accessibilityLabel="Search members"
          value={search}
          onChangeText={setSearch}
          placeholder="Search members..."
          placeholderTextColor={theme.placeholder}
          style={[s.input, { color: theme.title }]}
          autoCorrect={false}
          returnKeyType="search"
        />
        {!!search && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')} hitSlop={8}>
          <Ionicons name="close-circle" size={20} color={theme.subtitle} />
        </Pressable>}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={item => item.user_id}
        contentContainerStyle={[s.list, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={busy && members.length > 0} onRefresh={() => void load()} tintColor={theme.accent} colors={[theme.accent]} />}
        ListHeaderComponent={error ? <Pressable accessibilityRole="button" onPress={() => void load()}><Text style={{ color: theme.danger, marginBottom: 12 }}>{error}</Text></Pressable> : null}
        ListEmptyComponent={busy ? <ActivityIndicator color={theme.accent} /> : error ? null : <Text style={{ color: theme.subtitle, textAlign: 'center', padding: 24 }}>No members found.</Text>}
        renderItem={({ item }) => {
          const tag = item.tag ? tagMap.get(item.tag) : undefined;
          const color = chipColor(tag?.color, theme.primary);
          const role = item.role === 'admin' ? 'Admin' : 'Member';
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View profile of ${item.name}`}
              onPress={() => router.push({ pathname: '/member-profile', params: { user_id: item.user_id } })}
              style={({ pressed }) => [s.card, { backgroundColor: theme.card, borderColor: theme.border, opacity: pressed ? 0.75 : 1 }]}
            >
              {item.picture
                ? <Image source={{ uri: item.picture }} style={s.avatar} resizeMode="cover" accessible={false} />
                : <View style={[s.avatar, s.avatarFallback, { backgroundColor: theme.iconBackground }]}>
                    <Ionicons name="person" size={26} color={theme.accent} />
                  </View>}
              <View style={s.memberInfo}>
                <Text style={[s.name, { color: theme.title }]}>{item.name}</Text>
                {!!item.tag && <Text style={[s.position, { backgroundColor: color, color: foreground(color) }]}>
                  {tag?.name || position(item.tag)}
                </Text>}
                <Text style={[s.detail, { color: theme.subtitle }]}>{role} • {item.instrument?.trim() || 'None'}</Text>
              </View>
              <View style={s.viewButton} accessible={false}>
                <Ionicons name="eye-outline" size={23} color="#FFFFFF" />
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 24, paddingBottom: 30, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  backButton: { width: 54, height: 54, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center', alignItems: 'center' },
  headerContent: { flex: 1, minWidth: 0 },
  heading: { fontSize: rf(28), fontWeight: '700', color: '#FFFFFF' },
  headerSubtitle: { fontSize: rf(14), color: '#E6E1FF', marginTop: 4 },
  search: { marginTop: 24, marginHorizontal: 24, paddingHorizontal: 18, borderRadius: 22, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
  input: { flex: 1, minWidth: 0, fontSize: rf(15), paddingVertical: 15 },
  list: { paddingHorizontal: 20, paddingTop: 24 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 26, padding: 10, minHeight: 72, marginBottom: 16 },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  avatarFallback: { justifyContent: 'center', alignItems: 'center' },
  memberInfo: { flex: 1, minWidth: 0, gap: 3 },
  name: { fontSize: rf(16), fontWeight: '600' },
  position: { fontSize: rf(12), fontWeight: '600', alignSelf: 'flex-start', maxWidth: '100%', borderRadius: 12, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4 },
  detail: { fontSize: rf(13) },
  viewButton: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#348B46', alignItems: 'center', justifyContent: 'center' },
});
