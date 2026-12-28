import React, { useCallback, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { rf } from '../utils/fonts';
import api from '../services/api';

export const POINT_LABELS = {
  practice: 'Practice', khidmat: 'Khidmat', duties: 'Duties',
  special_event: 'Special event', outstanding: 'Outstanding performance', extra: 'Extra contribution',
};
export type Category = keyof typeof POINT_LABELS;
export type Score = {
  user_id: string; name: string; instrument?: string | null; points: number; rank: number | null;
  level: string; breakdown: Record<Category, number>;
};
export function isScore(value: unknown): value is Score {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<Score>;
  return typeof s.user_id === 'string' && typeof s.name === 'string' &&
    typeof s.level === 'string' && typeof s.points === 'number' && Number.isFinite(s.points) &&
    (s.rank === null || (typeof s.rank === 'number' && Number.isFinite(s.rank))) &&
    !!s.breakdown && Object.keys(POINT_LABELS).every(k => typeof s.breakdown?.[k as Category] === 'number');
}
export function achievementHref(id?: string): Href {
  return (id ? '/achievements?member_id=' + encodeURIComponent(id) : '/achievements') as Href;
}
export default function AchievementCard({ memberId }: { memberId: string }) {
  const { theme } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const [score, setScore] = useState<Score | null>(null);
  const [busy, setBusy] = useState(true);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    setScore(null);
    setBusy(true);
    void (async () => {
      try {
        const { data } = await api.get(`/achievements/members/${encodeURIComponent(memberId)}`, {
          signal: controller.signal, params: { period: 'year', summary_only: true },
        });
        if (!controller.signal.aborted && isScore(data?.member) && data.member.user_id === memberId) setScore(data.member);
      } catch { /* The detail page provides a retry, independent of profile loading. */ }
      finally { if (!controller.signal.aborted) setBusy(false); }
    })();
    return () => controller.abort();
  }, [memberId, user?.user_id]));
  return <View style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
    <View style={s.top}>
      <View style={[s.icon, { backgroundColor: theme.warningBackground }]}>
        <Ionicons name="trophy" size={25} color={theme.warning} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.title, fontSize: rf(17), fontWeight: '800' }}>Scout Achievement Points</Text>
        <Text style={{ color: theme.subtitle, fontSize: rf(12), marginTop: 3 }}>Current calendar year</Text>
      </View>
    </View>
    {busy ? <ActivityIndicator color={theme.accent} /> : score ? <View style={{ gap: 12 }}>
      <View style={s.summary}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: theme.accent, fontSize: rf(32), fontWeight: '800' }}>{score.points.toLocaleString('en-IN')}</Text>
          <Text style={{ color: theme.subtitle }}>{score.level}</Text>
        </View>
        <View>
          <Text style={{ color: theme.title, fontSize: rf(23), fontWeight: '800', textAlign: 'center' }}>{score.rank === null ? '—' : '#' + score.rank}</Text>
          <Text style={{ color: theme.subtitle }}>Rank</Text>
        </View>
      </View>
      <View style={[s.breakdown, { borderColor: theme.border }]}>
        {(['practice', 'khidmat', 'duties'] as const).map(key => <View key={key} style={s.stat}>
          <Text style={{ color: theme.title, fontSize: rf(16), fontWeight: '700' }}>{score.breakdown[key]}</Text>
          <Text style={{ color: theme.subtitle, fontSize: rf(12), textAlign: 'center' }}>{POINT_LABELS[key]}</Text>
        </View>)}
      </View>
      <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>Bonus contributions: {score.breakdown.special_event + score.breakdown.outstanding + score.breakdown.extra} pts</Text>
    </View> : <Text style={{ color: theme.subtitle }}>Points unavailable. Open details to retry.</Text>}
    <Pressable accessibilityRole="button" onPress={() => router.push(achievementHref(memberId))} style={[s.button, { backgroundColor: theme.primary }]}>
      <Text style={{ color: theme.onPrimary, fontSize: rf(14), fontWeight: '700' }}>Points history & ranking</Text>
      <Ionicons name="chevron-forward" size={18} color={theme.onPrimary} />
    </Pressable>
  </View>;
}
const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 24, padding: 18, marginBottom: 20, gap: 16 },
  top: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  icon: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  summary: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  breakdown: { flexDirection: 'row', borderTopWidth: 1, paddingTop: 12, gap: 6 },
  stat: { flex: 1, alignItems: 'center', gap: 3 },
  button: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', padding: 13, minHeight: 48, borderRadius: 14 },
});
