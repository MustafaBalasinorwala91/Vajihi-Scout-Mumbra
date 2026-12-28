import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { Announcement, eventLabel, postedAt } from '../../services/announcements';

export default function AnnouncementCard({ item, onPress }: { item: Announcement; onPress: () => void }) {
  const { theme } = useTheme();
  const urgent = item.category === 'Urgent';
  const labelColor = urgent ? theme.danger : theme.accent;
  const when = eventLabel(item);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.card, { backgroundColor: theme.card, borderColor: urgent ? theme.danger : theme.border, opacity: pressed ? 0.8 : 1 }]}>
      <View style={s.top}>
        <Text style={[s.category, { color: labelColor, backgroundColor: urgent ? theme.dangerBackground : theme.iconBackground }]}>{item.category}</Text>
        {item.pinned && <Ionicons name="pin" color={theme.accent} size={18} accessibilityLabel="Pinned" />}
        {!item.is_read && <Text style={{ color: theme.accent, fontWeight: '700', fontSize: 12 }}>New</Text>}
        <View style={{ flex: 1 }} />
        <Ionicons name="chevron-forward" size={20} color={theme.subtitle} />
      </View>
      <Text style={[s.title, { color: theme.title }]}>{item.title}</Text>
      <Text numberOfLines={2} style={[s.body, { color: theme.subtitle }]}>{item.message}</Text>
      {!!when && <Text style={[s.meta, { color: theme.title }]}>{when}</Text>}
      {!!item.venue && <Text numberOfLines={1} style={[s.meta, { color: theme.title }]}>{item.venue}</Text>}
      <Text style={[s.time, { color: theme.subtitle }]}>{postedAt(item.created_at)}{item.revision > 1 ? ' · Edited' : ''}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  card: { borderRadius: 18, padding: 16, borderWidth: 1, marginBottom: 12 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  category: { fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, overflow: 'hidden' },
  title: { fontSize: 18, fontWeight: '700', marginTop: 10 },
  body: { fontSize: 14, lineHeight: 21, marginTop: 6 },
  meta: { fontSize: 13, fontWeight: '600', marginTop: 8 },
  time: { fontSize: 12, marginTop: 10 },
});
