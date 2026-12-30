import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Pressable, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../services/api';
import HeaderSection from '../../components/home/HeaderSection';
import WelcomeCard from '../../components/home/WelcomeCard';
import AnnouncementsSection from '../../components/home/AnnouncementsSection';
import SummaryCard from '../../components/home/SummaryCard';
import QuickActionCard from '../../components/home/QuickActionCard';
import { rf } from '../../utils/fonts';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
type Icon = React.ComponentProps<typeof Ionicons>['name'];
type Action = {
  title: string;
  description: string;
  icon: Icon;
  colors: [
    string,
    string
  ];
  route: Href;
  show?: boolean;
};
type Stats = {
  practice: string;
  khidmat: string;
  duties: string;
  paid: string;
  pending: string;
};
const empty: Stats = { practice: '—', khidmat: '—', duties: '—', paid: '—', pending: '—' };
const money = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? `₹${v.toLocaleString('en-IN')}` : '—';
export default function HomeScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { width, fontScale } = useWindowDimensions();
  const singleColumn = width < 340 || fontScale > 1.4;
  const { theme } = useTheme();
  const { user, hasPermission } = useAuth();
  const attendance = hasPermission('attendance');
  const fees = hasPermission('fees');
  const [stats, setStats] = useState<Stats>(empty);
  const [busy, setBusy] = useState(false);
  const [announcementRefresh, setAnnouncementRefresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const year = Number(new Intl.DateTimeFormat('en-IN', { year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date()));
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!user?.user_id) {
      setStats(empty);
      setBusy(false);
      return;
    }
    setBusy(true);
    setFailed(false);
    setStats(empty);
    const options = { signal: controller.signal };
    const prefix = attendance ? '/attendance/overall-stats/' : '/attendance/my-stats/';
    const results = await Promise.allSettled([
      api.get(prefix + 'practice', options),
      api.get(prefix + 'khidmat', options),
      api.get(prefix + 'duties', options),
      api.get(
        fees ? '/fees/annual-summary' : '/fees/my/annual',
        { ...options, params: { year } }
      ),
    ]);
    if (controller.signal.aborted)
      return;
    const percent = (r: typeof results[number]) => {
      if (r.status !== 'fulfilled')
        return '—';
      const d = r.value.data;
      return typeof d?.percentage === 'number' && Number(d.present) + Number(d.absent) > 0 ? `${d.percentage}%` : '—';
    };
    const f = results[3].status === 'fulfilled'
      ? results[3].value.data
      : null;

    const totals = f?.configured
      ? (fees ? f : f.summary)
      : null;

    setStats({
      practice: percent(results[0]),
      khidmat: percent(results[1]),
      duties: percent(results[2]),
      paid: money(totals?.total_paid),
      pending: money(totals?.total_pending),
    });
    setFailed(results.some(r => r.status === 'rejected'));
    setBusy(false);
  }, [user?.user_id, attendance, fees, year]);
  useFocusEffect(useCallback(() => { void load(); return () => request.current?.abort(); }, [load]));
  const actions: Action[] = [
    { title: 'My Identity Card', description: 'Digital membership & QR attendance', icon: 'card', colors: ['#5B3DF5', '#2B145A'], route: '/identity-card' as Href },
    { title: attendance ? 'Mark Attendance' : 'My Attendance', description: attendance ? 'Mark & manage member attendance' : 'View your attendance records', icon: 'checkmark-circle', colors: ['#5B3DF5', '#2B145A'], route: '/(tabs)/attendance' },
    { title: fees ? 'Manage Fees' : 'My Fees', description: fees ? 'Collect & track member fees' : 'View your fee records', icon: 'cash', colors: ['#6A3DFF', '#2B145A'], route: '/(tabs)/fees' },
    { title: hasPermission('inventory') || hasPermission('uniforms') ? 'Manage Inventory' : 'Inventory', description: 'View uniforms and inventory items', icon: 'construct', colors: ['#5B3DF5', '#32106E'], route: '/(tabs)/inventory' },
    { title: 'Manage Members', description: 'Add, update & manage members', icon: 'people', colors: ['#6A3DFF', '#2B145A'], route: '/manage-members', show: hasPermission('members') },
    { title: 'Members', description: 'View Scout member profiles', icon: 'people', colors: ['#6A3DFF', '#2B145A'], route: '/members-directory' as Href, show: !hasPermission('members') },
    {
      title: 'Scout Achievements',
      description: 'Achievement points & member rankings',
      icon: 'trophy',
      colors: ['#8E2BFF', '#2B145A'],
      route: '/achievements' as Href,
    },
    { title: 'Band Learning Centre', description: 'Notes, marches & practice videos', icon: 'musical-notes', colors: ['#8E2BFF', '#2B145A'], route: '/learning-centre' as Href },
    { title: 'About Us', description: 'Learn more about Vajihi Scout Mumbra', icon: 'information-circle', colors: ['#8E2BFF', '#2B145A'], route: '/about-band' },
    { title: 'Assign Positions', description: 'Assign & manage member positions', icon: 'ribbon', colors: ['#8E2BFF', '#2B145A'], route: '/assign-tags', show: user?.role === 'admin' },
  ];
  return <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#2B145A' }}>{isFocused && <StatusBar style="light" />}<View style={{ flex: 1, backgroundColor: theme.background }}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={busy} onRefresh={() => { setAnnouncementRefresh(value => value + 1); void load(); }} colors={[theme.accent]} tintColor={theme.accent} />}>
    <HeaderSection /><WelcomeCard />
    <AnnouncementsSection refreshKey={announcementRefresh} />
    <View style={styles.section}><Text style={[styles.heading, { color: theme.section }]}>Overview</Text>
      {failed && <Pressable onPress={() => void load()} accessibilityRole="button"><Text style={{ color: theme.danger, marginBottom: 12 }}>Some data could not load. Tap to retry.</Text></Pressable>}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.summaryRow}>
        <SummaryCard wide={singleColumn} icon="checkmark-done" value={stats.practice} title="Practice" subtitle={attendance ? 'Overall attendance' : 'My attendance'} color="#166534" />
        <SummaryCard wide={singleColumn} icon="calendar" value={stats.khidmat} title="Khidmat" subtitle={attendance ? 'Overall attendance' : 'My attendance'} color="#1D4ED8" />
        <SummaryCard
          wide={singleColumn}
          icon="clipboard"
          value={stats.duties}
          title="Duties"
          subtitle={attendance ? 'Overall attendance' : 'My attendance'}
          color="#7C3AED"
        />
        <SummaryCard wide={singleColumn} icon="cash" value={stats.paid} title={fees ? 'Fees collected' : 'My fees paid'} subtitle={String(year)} color="#92400E" />
        <SummaryCard wide={singleColumn} icon="clipboard" value={stats.pending} title="Fees pending" subtitle={`${fees ? 'All members' : 'My fees'} · ${year}`} color="#5B4FCE" />
      </ScrollView>
      {(busy || Object.values(stats).includes("—")) && <Text style={{ color: theme.subtitle, fontSize: rf(12), marginTop: 8 }}>{busy ? 'Loading overview…' : '— indicates unavailable or no recorded data.'}</Text>}
    </View>
    <View style={styles.section}><Text style={[styles.heading, { color: theme.section }]}>Quick Actions</Text><View style={styles.grid}>{actions.filter(a => a.show !== false).map(a => <QuickActionCard key={a.title} {...a} onPress={() => router.push(a.route)} />)}</View></View>
  </ScrollView></View></SafeAreaView>;
}
const styles = StyleSheet.create({ section: { marginTop: 26, paddingHorizontal: 18 }, heading: { fontSize: rf(22), fontWeight: '800', marginBottom: 20 }, summaryRow: { paddingRight: 12, paddingBottom: 8 }, grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16 } });
