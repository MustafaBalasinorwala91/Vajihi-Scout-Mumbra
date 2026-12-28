import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { rf } from '../utils/fonts';
import api from '../services/api';
import { achievementHref, isScore, POINT_LABELS, type Category, type Score } from '../components/AchievementCard';

type Period = 'month' | 'year' | 'all';
type Bonus = 'special_event' | 'outstanding' | 'extra';
type History = { id: string; date: string; category: Category; points: number; reason: string; kind: 'attendance' | 'bonus'; awarded_by_name?: string };
type Fee = { points: number; months: string[]; points_per_month: number };
type Rules = Record<Category, number>;
type Birthday = { share: boolean; eligible: boolean };
const CATEGORIES = Object.keys(POINT_LABELS) as Category[];
const BONUS: Bonus[] = ['special_event', 'outstanding', 'extra'];

function validHistory(value: unknown): value is History {
  if (!value || typeof value !== 'object') return false;
  const h = value as Partial<History>;
  return typeof h.id === 'string' && typeof h.date === 'string' && typeof h.points === 'number' &&
    typeof h.reason === 'string' && CATEGORIES.includes(h.category as Category) && (h.kind === 'attendance' || h.kind === 'bonus');
}
function isRules(value: unknown): value is Rules {
  return !!value && typeof value === 'object' && CATEGORIES.every(key => {
    const v = (value as Partial<Rules>)[key];
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
  });
}
function isFee(value: unknown): value is Fee {
  if (!value || typeof value !== 'object') return false;
  const f = value as Partial<Fee>;
  return typeof f.points === 'number' && typeof f.points_per_month === 'number' &&
    Array.isArray(f.months) && f.months.every(m => typeof m === 'string');
}
function istDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date());
  const part = (name: string) => parts.find(p => p.type === name)?.value || '';
  return [part('year'), part('month'), part('day')].join('-');
}

export default function AchievementsScreen() {
  const router = useRouter();
  const { member_id } = useLocalSearchParams<{ member_id?: string }>();
  const id = typeof member_id === 'string' && member_id ? member_id : null;
  const { theme } = useTheme();
  const { user } = useAuth();
  const admin = user?.role === 'admin';
  const own = !!id && id === user?.user_id;
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<Period>('year');
  const [rows, setRows] = useState<Score[]>([]);
  const [score, setScore] = useState<Score | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [more, setMore] = useState(false);
  const [fee, setFee] = useState<Fee | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const [draftRules, setDraftRules] = useState<Partial<Record<Category, string>>>({});
  const [editingRules, setEditingRules] = useState(false);
  const [birthday, setBirthday] = useState<Birthday | null>(null);
  const [busy, setBusy] = useState(true);
  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const actionLock = useRef(false);
  const request = useRef<AbortController | null>(null);
  const paginationRequest = useRef<AbortController | null>(null);
  const [showBonus, setShowBonus] = useState(false);
  const [bonusCategory, setBonusCategory] = useState<Bonus>('special_event');
  const [awardDate, setAwardDate] = useState(istDate);
  const [reason, setReason] = useState('');
  const bonusRequest = useRef<{ key: string; id: string } | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  const load = useCallback(async () => {
    request.current?.abort(); paginationRequest.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setMoreBusy(false); setBusy(true); setError('');
    setScore(null); setRows([]); setHistory([]); setFee(null); setMore(false); setBirthday(null);
    try {
      if (!user?.user_id) throw new Error('Authentication required');
      const { data } = await api.get(id ? `/achievements/members/${encodeURIComponent(id)}` : '/achievements/leaderboard',
        { signal: controller.signal, params: { period } });
      if (controller.signal.aborted) return;
      if (isRules(data?.rules)) setRules(data.rules);
      if (id) {
        if (!isScore(data?.member) || data.member.user_id !== id || !Array.isArray(data?.history) || !data.history.every(validHistory)) throw new Error('Invalid score');
        setScore(data.member); setHistory(data.history); setMore(data.has_more === true);
        if (isFee(data.fee_compliance)) setFee(data.fee_compliance);
        if (own) {
          try {
            const response = await api.get('/achievements/birthday-preference', { signal: controller.signal });
            if (!controller.signal.aborted && typeof response.data?.share === 'boolean' && typeof response.data?.eligible === 'boolean') setBirthday(response.data);
          } catch { /* Score remains available if preference is temporarily unavailable. */ }
        }
      } else {
        if (!Array.isArray(data?.members) || !data.members.every(isScore)) throw new Error('Invalid leaderboard');
        setRows(data.members);
      }
    } catch {
      if (!controller.signal.aborted) setError('Unable to load achievements. Pull down to retry.');
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }, [id, own, period, user?.user_id]);
  useFocusEffect(useCallback(() => {
    setActionError(''); setShowBonus(false); setEditingRules(false); setRevokeId(null);
    void load();
    return () => { request.current?.abort(); paginationRequest.current?.abort(); };
  }, [load]));

  const moreHistory = async () => {
    if (!id || moreBusy || !more || busy) return;
    paginationRequest.current?.abort();
    const controller = new AbortController(); paginationRequest.current = controller;
    setMoreBusy(true);
    try {
      const { data } = await api.get(`/achievements/members/${encodeURIComponent(id)}`, { signal: controller.signal, params: { period, offset: history.length } });
      if (controller.signal.aborted) return;
      if (!isScore(data?.member) || data.member.user_id !== id || !Array.isArray(data.history) || !data.history.every(validHistory)) throw new Error('Invalid history');
      setHistory(current => [...new Map([...current, ...data.history as History[]].map(h => [h.id, h])).values()]);
      setMore(data.has_more === true && data.history.length > 0 && history.length + data.history.length <= 5000);
    } catch { if (!controller.signal.aborted) setActionError('Unable to load more history. Try again.'); }
    finally { if (!controller.signal.aborted) setMoreBusy(false); }
  };

  const perform = async (work: () => Promise<void>) => {
    if (actionLock.current) return;
    actionLock.current = true; setActionBusy(true); setActionError('');
    try { await work(); }
    catch { setActionError('Unable to complete the request. Please check the details and try again.'); }
    finally { actionLock.current = false; setActionBusy(false); }
  };
  const award = () => {
    if (!id || !admin || reason.trim().length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(awardDate)) return setActionError('Enter a valid date and award reason.');
    const key = JSON.stringify([id, bonusCategory, awardDate, reason.trim()]);
    if (bonusRequest.current?.key !== key) bonusRequest.current = { key, id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) };
    const requestId = bonusRequest.current!.id;
    void perform(async () => {
      await api.post('/achievements/bonus', { user_id: id, category: bonusCategory, date: awardDate, reason: reason.trim(), request_id: requestId });
      bonusRequest.current = null; setReason(''); setShowBonus(false); await load();
    });
  };
  const revoke = () => {
    if (!admin || !revokeId || revokeReason.trim().length < 3) return setActionError('Enter a correction reason.');
    void perform(async () => {
      await api.post(`/achievements/bonus/${encodeURIComponent(revokeId)}/revoke`, { reason: revokeReason.trim() });
      setRevokeId(null); setRevokeReason(''); await load();
    });
  };
  const saveRules = () => {
    if (!admin) return;
    const payload = Object.fromEntries(CATEGORIES.map(key => [key, Number(draftRules[key])]));
    if (CATEGORIES.some(key => !/^\d+$/.test(draftRules[key] || '') || payload[key] < 0 || payload[key] > 100)) {
      setActionError('All point values must be whole numbers from 0 to 100.'); return;
    }
    void perform(async () => { await api.put('/achievements/rules', payload); setEditingRules(false); await load(); });
  };
  const updateBirthday = (share: boolean) => {
    if (!own || !birthday?.eligible) return;
    void perform(async () => {
      const { data } = await api.put('/achievements/birthday-preference', { share });
      if (typeof data?.share === 'boolean' && typeof data?.eligible === 'boolean') setBirthday(data);
    });
  };

  const chip = (label: string, selected: boolean, press: () => void, key?: string) =>
    <Pressable key={key || label} accessibilityRole="button" accessibilityState={{ selected }} onPress={press}
      style={[s.chip, { backgroundColor: selected ? theme.primary : theme.card, borderColor: selected ? theme.primary : theme.border }]}>
      <Text style={{ color: selected ? theme.onPrimary : theme.title, fontWeight: '600', fontSize: rf(13) }}>{label}</Text>
    </Pressable>;
  const button = (label: string, press: () => void, danger = false) =>
    <Pressable accessibilityRole="button" disabled={actionBusy} onPress={press}
      style={[s.button, { backgroundColor: danger ? theme.dangerBackground : theme.primary, opacity: actionBusy ? 0.65 : 1 }]}>
      <Text style={{ color: danger ? theme.danger : theme.onPrimary, fontWeight: '700' }}>{label}</Text>
    </Pressable>;
  const field = (value: string, change: (v: string) => void, placeholder: string, numeric = false) =>
    <TextInput accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={theme.placeholder}
      value={value} onChangeText={change} editable={!actionBusy} maxLength={numeric ? 3 : 200}
      keyboardType={numeric ? 'number-pad' : 'default'} style={[s.input, { backgroundColor: theme.input, borderColor: theme.inputBorder, color: theme.title }]} />;
  const panel = { backgroundColor: theme.card, borderColor: theme.border };

  return <View style={{ flex: 1, backgroundColor: theme.background }}>
    {focused && <StatusBar style="light" />}
    <LinearGradient colors={['#2B145A', '#5B3DF5']} style={[s.header, { paddingTop: insets.top + 16 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')} style={s.back}>
        <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={s.heading}>{id ? 'Achievement Points' : 'Scout Leaderboard'}</Text>
        <Text style={s.subtitle}>{id ? 'Contribution & points history' : 'Recognizing active Scout members'}</Text>
      </View>
    </LinearGradient>
    <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 28, gap: 14 }}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void load()} tintColor={theme.accent} colors={[theme.accent]} />}
      keyboardShouldPersistTaps="handled">
      <View style={s.chips}>
        {chip('Monthly', period === 'month', () => setPeriod('month'))}
        {chip('Yearly', period === 'year', () => setPeriod('year'))}
        {chip('Lifetime', period === 'all', () => setPeriod('all'))}
      </View>
      {!!error && <Text accessibilityRole="alert" style={{ color: theme.danger }}>{error}</Text>}
      {!!actionError && <Text accessibilityRole="alert" style={{ color: theme.danger }}>{actionError}</Text>}
      {busy ? <ActivityIndicator size="large" color={theme.accent} /> : id && score ? <>
        <LinearGradient colors={['#2B145A', '#5B3DF5']} style={s.scoreCard}>
          <Ionicons name="trophy" size={42} color="#FFD76A" />
          <Text style={{ color: '#FFFFFF', fontSize: rf(19), fontWeight: '700', textAlign: 'center' }}>{score.name}</Text>
          <Text style={{ color: '#FFD76A', fontSize: rf(42), fontWeight: '800' }}>{score.points.toLocaleString('en-IN')}</Text>
          <Text style={{ color: '#E8E1FF' }}>{score.level} · Rank {score.rank == null ? '—' : '#' + score.rank}</Text>
        </LinearGradient>
        <View style={[s.card, panel]}>
          <Text style={[s.title, { color: theme.title }]}>Points breakdown</Text>
          {CATEGORIES.map(key => <View key={key} style={s.row}>
            <Text style={{ color: theme.title, flex: 1 }}>{POINT_LABELS[key]}</Text>
            <Text style={{ color: theme.accent, fontWeight: '700' }}>{score.breakdown[key]} pts</Text>
          </View>)}
          <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>Public points exclude fee compliance.</Text>
        </View>
        {fee && <View style={[s.card, panel]}>
          <Text style={[s.title, { color: theme.title }]}>Private fee compliance</Text>
          <Text style={{ color: theme.accent, fontSize: rf(24), fontWeight: '800' }}>{fee.points} pts</Text>
          <Text style={{ color: theme.subtitle }}>{fee.months.length} paid months · {fee.points_per_month} pts/month. Not part of ranking.</Text>
          {!!fee.months.length && <Text style={{ color: theme.subtitle }}>{fee.months.join(' · ')}</Text>}
        </View>}
        {own && birthday && <View style={[s.card, panel]}>
          <Text style={[s.title, { color: theme.title }]}>Birthday wishes</Text>
          <View style={s.row}>
            <Text style={{ color: theme.title, flex: 1 }}>Share my birthday with the Scout community</Text>
            <Switch value={birthday.share} disabled={actionBusy || !birthday.eligible} onValueChange={updateBirthday} trackColor={{ true: theme.primary }} />
          </View>
          <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>{birthday.eligible ? 'Optional. Members get a greeting with your name only, not your age or birth year.' : 'Personal greetings are private. Community sharing is available to adult members.'}</Text>
        </View>}
        {admin && <View style={[s.card, panel]}>
          <Text style={[s.title, { color: theme.title }]}>Award bonus points</Text>
          {!showBonus ? button('Add award', () => setShowBonus(true)) : <>
            <View style={s.chips}>{BONUS.map(key => chip(POINT_LABELS[key] + ' · ' + (rules?.[key] ?? '—'), bonusCategory === key, () => setBonusCategory(key), key))}</View>
            {field(awardDate, setAwardDate, 'Date (YYYY-MM-DD)')}
            {field(reason, setReason, 'Public award reason')}
            <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>Do not include private personal or financial information.</Text>
            {button('Confirm award', award)}
            <Pressable onPress={() => setShowBonus(false)}><Text style={{ color: theme.accent }}>Cancel</Text></Pressable>
          </>}
        </View>}
        <View style={[s.card, panel]}>
          <Text style={[s.title, { color: theme.title }]}>Points history</Text>
          {!history.length && <Text style={{ color: theme.subtitle }}>No awards in this period.</Text>}
          {history.map(h => <View key={h.id} style={{ borderBottomWidth: 1, borderColor: theme.divider, paddingBottom: 12, gap: 5 }}>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.title, fontWeight: '700' }}>{POINT_LABELS[h.category]}</Text>
                <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>{h.date} · {h.reason}</Text>
                {!!h.awarded_by_name && <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>Awarded by {h.awarded_by_name}</Text>}
              </View>
              <Text style={{ color: theme.success, fontWeight: '800' }}>+{h.points}</Text>
            </View>
            {admin && h.kind === 'bonus' && (revokeId === h.id ? <View style={{ gap: 8 }}>
              {field(revokeReason, setRevokeReason, 'Reason for correction')}
              {button('Confirm revoke', revoke, true)}
              <Pressable onPress={() => setRevokeId(null)}><Text style={{ color: theme.accent }}>Cancel</Text></Pressable>
            </View> : <Pressable accessibilityRole="button" onPress={() => { setRevokeId(h.id); setRevokeReason(''); }}>
              <Text style={{ color: theme.danger, fontSize: rf(12) }}>Revoke award</Text>
            </Pressable>)}
          </View>)}
          {more && button(moreBusy ? 'Loading…' : 'Load more history', () => void moreHistory())}
        </View>
        {button('View leaderboard', () => router.push(achievementHref()))}
      </> : !id ? <>
        {admin && rules && <View style={[s.card, panel]}>
          <Text style={[s.title, { color: theme.title }]}>Scoring rules</Text>
          {!editingRules ? button('Manage point values', () => {
            setDraftRules(Object.fromEntries(CATEGORIES.map(key => [key, String(rules[key])])));
            setEditingRules(true);
          }) : <>
            <Text style={{ color: theme.warning }}>Attendance rate changes recalculate past scores. Existing bonus awards keep their awarded value.</Text>
            {CATEGORIES.map(key => <View key={key} style={{ gap: 4 }}>
              <Text style={{ color: theme.title }}>{POINT_LABELS[key]}</Text>
              {field(draftRules[key] || '', v => setDraftRules(old => ({ ...old, [key]: v })), POINT_LABELS[key], true)}
            </View>)}
            {button('Save scoring rules', saveRules)}
            <Pressable onPress={() => setEditingRules(false)}><Text style={{ color: theme.accent }}>Cancel</Text></Pressable>
          </>}
        </View>}
        {!rows.length && !error && <Text style={{ color: theme.subtitle }}>No members to rank yet.</Text>}
        {rows.map(row => <Pressable key={row.user_id} accessibilityRole="button" accessibilityLabel={`View ${row.name}'s achievements`}
          style={[s.memberCard, panel]} onPress={() => router.push(achievementHref(row.user_id))}>
          <View style={[s.rank, { backgroundColor: row.rank != null && row.rank <= 3 ? theme.warningBackground : theme.iconBackground }]}>
            <Text style={{ color: row.rank != null && row.rank <= 3 ? theme.warning : theme.accent, fontWeight: '800' }}>{row.rank == null ? '—' : '#' + row.rank}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: theme.title, fontWeight: '700', fontSize: rf(15) }}>{row.name}</Text>
            <Text style={{ color: theme.subtitle, fontSize: rf(12) }}>{row.level}</Text>
          </View>
          <Text style={{ color: theme.accent, fontWeight: '800' }}>{row.points.toLocaleString('en-IN')} pts</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.subtitle} />
        </Pressable>)}
      </> : null}
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingBottom: 26, borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  back: { width: 48, height: 48, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: rf(24), fontWeight: '800', color: '#FFFFFF' },
  subtitle: { fontSize: rf(13), color: '#DED4FF', marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 42, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderRadius: 22 },
  scoreCard: { padding: 24, borderRadius: 26, gap: 8, alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  title: { fontSize: rf(17), fontWeight: '800' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  input: { borderWidth: 1, borderRadius: 11, minHeight: 48, padding: 12 },
  button: { borderRadius: 12, minHeight: 46, alignItems: 'center', justifyContent: 'center', padding: 12 },
  memberCard: { borderWidth: 1, borderRadius: 18, padding: 12, gap: 10, minHeight: 72, flexDirection: 'row', alignItems: 'center' },
  rank: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
