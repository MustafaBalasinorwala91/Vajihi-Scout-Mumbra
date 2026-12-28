import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, ScrollView, Pressable, Switch, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { AnnouncementFields, categories, announcementHref, announcementsHref, isAnnouncementId, getAnnouncement, createAnnouncement, updateAnnouncement, eventLabel, errorText } from '../services/announcements';

const blank: AnnouncementFields = { title: '', message: '', category: 'General', event_date: null, event_time: null, venue: null, pinned: false };
const clean = (f: AnnouncementFields): AnnouncementFields => ({ ...f, title: f.title.trim(), message: f.message.trim(), event_date: f.event_date?.trim() || null, event_time: f.event_time?.trim() || null, venue: f.venue?.trim() || null });
function validate(f: AnnouncementFields) {
  if (!f.title || !f.message) return 'Enter both a title and a message.';
  if (f.event_date) {
    const d = new Date(f.event_date + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.event_date) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== f.event_date || f.event_date.startsWith('0000')) return 'Enter a valid date in YYYY-MM-DD format.';
  }
  if (f.event_time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(f.event_time)) return 'Enter a valid time in HH:MM (24-hour IST).';
  return '';
}
export default function ManageAnnouncement() {
  const router = useRouter();
  const { announcement_id: id } = useLocalSearchParams<{ announcement_id?: string }>();
  const editing = isAnnouncementId(id);
  const { theme, darkMode } = useTheme();
  const { user } = useAuth();
  const [fields, setFields] = useState<AnnouncementFields>(blank);
  const [version, setVersion] = useState(0);
  const [notify, setNotify] = useState(true);
  const [loading, setLoading] = useState(editing);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [locked, setLocked] = useState(false);
  const lock = useRef(false);
  const requestId = useRef(Date.now().toString(36) + '_' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setPreview(false); setVersion(0); setFields(blank); setLocked(false); setLoading(editing);
    if (editing && isAnnouncementId(id)) {
      void getAnnouncement(id, controller.signal).then(data => {
        if (controller.signal.aborted) return;
        const { title, message, category, event_date, event_time, venue, pinned } = data;
        setFields({ title, message, category, event_date, event_time, venue, pinned }); setVersion(data.version);
      }).catch(e => { if (!controller.signal.aborted) setError(errorText(e, 'Unable to load announcement for editing.')); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }
    return () => controller.abort();
  }, [editing, id, user?.user_id]);
  function change<K extends keyof AnnouncementFields>(key: K, value: AnnouncementFields[K]) { setFields(old => ({ ...old, [key]: value })); }
  function showPreview() {
    const f = clean(fields), msg = validate(f);
    setError(msg);
    if (!msg) { setFields(f); setPreview(true); }
  }
  async function submit() {
    if (lock.current || user?.role !== 'admin' || (editing && !version)) return;
    const payload = clean(fields), msg = validate(payload);
    if (msg) { setError(msg); return; }
    lock.current = true; setBusy(true); setError('');
    // Keep the exact create payload for safe retries after an ambiguous network failure.
    if (!editing) setLocked(true);
    try {
      const result = editing && isAnnouncementId(id) ? await updateAnnouncement(id, payload, version, notify) : await createAnnouncement(payload, requestId.current);
      router.replace(announcementHref(result.announcement_id));
    } catch (e) {
      setError(errorText(e, editing ? 'Could not save. Return to the announcement to check whether the update succeeded.' : 'Publishing could not be confirmed. Retry the same message to avoid duplicates.'));
    } finally { lock.current = false; setBusy(false); }
  }
  const inputStyle = [s.input, { color: theme.title, backgroundColor: theme.input, borderColor: theme.inputBorder }];
  const back = () => router.canGoBack() ? router.back() : router.replace(announcementsHref);
  if (user?.role !== 'admin') return <SafeAreaView style={{ flex: 1, backgroundColor: theme.background, padding: 20 }}><Text style={{ color: theme.title }}>Admin access required.</Text><Pressable onPress={back}><Text style={{ color: theme.accent, marginTop: 20 }}>Go back</Text></Pressable></SafeAreaView>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar style={darkMode ? 'light' : 'dark'} />
      <View style={s.header}>
        <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="Go back" onPress={back} hitSlop={8}><Ionicons name="arrow-back" size={24} color={theme.title} /></Pressable>
        <Text style={[s.heading, { color: theme.title }]}>{editing ? 'Edit announcement' : 'New announcement'}</Text>
      </View>
      {loading ? <ActivityIndicator color={theme.accent} /> : <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
          {editing && !version ? <Text style={{ color: theme.danger }}>{error || 'Announcement not available.'}</Text> : <>
            {preview ? <View style={[s.preview, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={{ color: theme.accent, fontWeight: '700' }}>{fields.category}{fields.pinned ? ' · Pinned' : ''}</Text>
              <Text style={{ color: theme.title, fontSize: 23, fontWeight: '800', marginTop: 10 }}>{fields.title}</Text>
              {!!eventLabel(fields) && <Text style={{ color: theme.title, marginTop: 12 }}>{eventLabel(fields)}</Text>}
              {!!fields.venue && <Text style={{ color: theme.title, marginTop: 6 }}>Venue: {fields.venue}</Text>}
              <Text style={{ color: theme.title, fontSize: 16, lineHeight: 24, marginTop: 18 }}>{fields.message}</Text>
              <Text style={{ color: theme.subtitle, marginTop: 20, lineHeight: 19 }}>{editing ? (notify ? 'Content changes will notify members again.' : 'Save changes without a new alert.') : 'Publish to all signed-in members. Eligible devices will receive a push notification when push delivery is enabled.'}</Text>
            </View> : <>
              <Text style={[s.label, { color: theme.title }]}>Category</Text>
              <View style={s.chips}>{categories.map(category => <Pressable key={category} accessibilityRole="button" accessibilityState={{ selected: fields.category === category }} onPress={() => change('category', category)} style={[s.chip, { backgroundColor: fields.category === category ? theme.primary : theme.card, borderColor: fields.category === category ? theme.primary : theme.border }]}><Text style={{ color: fields.category === category ? theme.onPrimary : theme.title, fontWeight: '600' }}>{category}</Text></Pressable>)}</View>
              <Text style={[s.label, { color: theme.title }]}>Title</Text>
              <TextInput accessibilityLabel="Title" value={fields.title} onChangeText={v => change('title', v)} maxLength={120} placeholder="e.g. Sunday band practice" placeholderTextColor={theme.placeholder} style={inputStyle} />
              <Text style={[s.label, { color: theme.title }]}>Message</Text>
              <TextInput accessibilityLabel="Message" multiline textAlignVertical="top" value={fields.message} onChangeText={v => change('message', v)} maxLength={5000} placeholder="Write your own announcement here…" placeholderTextColor={theme.placeholder} style={[...inputStyle, { minHeight: 150 }]} />
              <Text style={[s.label, { color: theme.title }]}>Date (optional)</Text>
              <TextInput accessibilityLabel="Event date" value={fields.event_date || ''} onChangeText={v => change('event_date', v)} maxLength={10} placeholder="YYYY-MM-DD" placeholderTextColor={theme.placeholder} style={inputStyle} />
              <Text style={[s.label, { color: theme.title }]}>Time (optional, IST)</Text>
              <TextInput accessibilityLabel="Event time" value={fields.event_time || ''} onChangeText={v => change('event_time', v)} maxLength={5} placeholder="HH:MM (24-hour)" placeholderTextColor={theme.placeholder} style={inputStyle} />
              <Text style={[s.label, { color: theme.title }]}>Venue (optional)</Text>
              <TextInput accessibilityLabel="Venue" value={fields.venue || ''} onChangeText={v => change('venue', v)} maxLength={200} placeholder="Enter location" placeholderTextColor={theme.placeholder} style={inputStyle} />
              <View style={s.switchRow}><Text style={[s.switchLabel, { color: theme.title }]}>Pin to top</Text><Switch accessibilityLabel="Pin to top" value={fields.pinned} onValueChange={v => change('pinned', v)} trackColor={{ true: theme.primary }} /></View>
              {editing && <View style={s.switchRow}><Text style={[s.switchLabel, { color: theme.title }]}>Notify members about content changes</Text><Switch accessibilityLabel="Notify members about content changes" value={notify} onValueChange={setNotify} trackColor={{ true: theme.primary }} /></View>}
            </>}
            {!!error && <Text accessibilityRole="alert" style={{ color: theme.danger, marginTop: 14 }}>{error}</Text>}
            {preview && !locked && <Pressable disabled={busy} style={s.secondary} onPress={() => { setPreview(false); setError(''); }}><Text style={{ color: theme.accent, fontWeight: '700' }}>Back to editing</Text></Pressable>}
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => preview ? void submit() : showPreview()} style={[s.primary, { backgroundColor: theme.primary, opacity: busy ? 0.6 : 1 }]}>{busy ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={{ color: theme.onPrimary, fontWeight: '700', fontSize: 16 }}>{preview ? (editing ? 'Save changes' : locked ? 'Retry publish' : 'Publish announcement') : 'Preview announcement'}</Text>}</Pressable>
          </>}
        </ScrollView>
      </KeyboardAvoidingView>}
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 }, heading: { fontSize: 23, fontWeight: '800', flex: 1 },
  label: { marginBottom: 8, marginTop: 18, fontSize: 15, fontWeight: '700' },
  input: { borderRadius: 12, borderWidth: 1, padding: 14, fontSize: 16, minHeight: 48 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { borderRadius: 12, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 13 },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: 15, gap: 12 }, switchLabel: { flex: 1, fontSize: 15 },
  preview: { borderWidth: 1, borderRadius: 18, padding: 18 },
  primary: { borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 20, minHeight: 48 },
  secondary: { alignItems: 'center', padding: 12, marginTop: 12 },
});
