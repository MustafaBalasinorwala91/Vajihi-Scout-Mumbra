import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    BackHandler,
    FlatList,
    Linking,
    Platform,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { rf } from '../utils/fonts';
import api from '../services/api';

type Icon = React.ComponentProps<typeof Ionicons>['name'];
type Kind = 'folder' | 'video' | 'audio' | 'image' | 'pdf' | 'document' | 'file';
type Item = {
    id: string;
    name: string;
    kind: Kind;
    size: string | null;
    modified_at: string | null;
    view_url: string | null;
};
type Folder = { id?: string; name: string };
type Page = {
    folder: { id: string; name: string; is_root: boolean };
    items: Item[];
    next_page_token: string | null;
};
type LoadMode = 'initial' | 'refresh' | 'more';
type Filter = 'all' | 'video' | 'notes';
const ROOT: Folder = { name: 'Band Learning Centre' };
const KINDS: Kind[] = ['folder', 'video', 'audio', 'image', 'pdf', 'document', 'file'];
const GOOGLE_VIEW = /^https:\/\/(drive|docs|sheets|slides)\.google\.com\//i;

function isItem(value: unknown): value is Item {
    if (!value || typeof value !== 'object') return false;
    const item = value as Partial<Item>;
    return typeof item.id === 'string' && !!item.id &&
        typeof item.name === 'string' && typeof item.kind === 'string' &&
        KINDS.includes(item.kind) &&
        (item.size === null || typeof item.size === 'string') &&
        (item.modified_at === null || typeof item.modified_at === 'string') &&
        (item.view_url === null || (typeof item.view_url === 'string' && GOOGLE_VIEW.test(item.view_url)));
}

function isPage(value: unknown): value is Page {
    if (!value || typeof value !== 'object') return false;
    const page = value as Partial<Page>;
    return !!page.folder && typeof page.folder.id === 'string' &&
        typeof page.folder.name === 'string' && typeof page.folder.is_root === 'boolean' &&
        Array.isArray(page.items) && page.items.every(isItem) &&
        (page.next_page_token === null || typeof page.next_page_token === 'string');
}

function sizeLabel(value: string | null) {
    if (!value) return '';
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
    if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${n} B`;
}

function iconFor(item: Item): Icon {
    if (item.kind === 'folder') return 'folder-open-outline';
    if (item.kind === 'video') return 'play-circle-outline';
    if (item.kind === 'audio') return 'musical-notes-outline';
    if (item.kind === 'image') return 'image-outline';
    return 'document-text-outline';
}

const LABELS: Record<Kind, string> = {
    folder: 'Folder', video: 'Practice video', audio: 'Audio', image: 'Image',
    pdf: 'PDF notes', document: 'Document', file: 'File',
};

export default function LearningCentreScreen() {
    const router = useRouter();
    const focused = useIsFocused();
    const insets = useSafeAreaInsets();
    const { user } = useAuth();
    const { theme } = useTheme();
    const [trail, setTrail] = useState<Folder[]>([ROOT]);
    const location = trail[trail.length - 1];
    const folderId = location.id;
    const [items, setItems] = useState<Item[]>([]);
    const [nextToken, setNextToken] = useState<string | null>(null);
    const [busy, setBusy] = useState<LoadMode | null>('initial');
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<Filter>('all');
    const [viewerError, setViewerError] = useState('');
    const [openingId, setOpeningId] = useState<string | null>(null);
    const request = useRef<AbortController | null>(null);
    const opening = useRef(false);

    const load = useCallback(async (mode: LoadMode, pageToken?: string) => {
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setBusy(mode);
        setError('');
        if (mode !== 'more') setNextToken(null);
        try {
            if (!user?.user_id) throw new Error('Authentication required');
            const { data } = await api.get('/learning/items', {
                signal: controller.signal,
                params: {
                    ...(folderId ? { folder_id: folderId } : {}),
                    ...(pageToken ? { page_token: pageToken } : {}),
                },
            });
            if (controller.signal.aborted) return;
            if (!isPage(data) || (folderId ? data.folder.id !== folderId : !data.folder.is_root)) {
                throw new Error('Invalid Learning Centre response');
            }
            setItems(previous => {
                const map = new Map<string, Item>();
                if (mode === 'more') previous.forEach(item => map.set(item.id, item));
                data.items.forEach(item => map.set(item.id, item));
                return [...map.values()].sort((a, b) =>
                    Number(a.kind !== 'folder') - Number(b.kind !== 'folder') ||
                    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
                );
            });
            setNextToken(data.next_page_token === pageToken ? null : data.next_page_token);
        } catch {
            if (!controller.signal.aborted) {
                setError(mode === 'more'
                    ? 'More items could not load. Please retry.'
                    : 'Learning materials could not load. Please try again.');
            }
        } finally {
            if (!controller.signal.aborted) setBusy(null);
        }
    }, [folderId, user?.user_id]);

    useFocusEffect(useCallback(() => {
        setItems([]);
        setNextToken(null);
        setSearch('');
        setFilter('all');
        setViewerError('');
        void load('initial');
        return () => request.current?.abort();
    }, [load]));

    const goBack = useCallback(() => {
        if (trail.length > 1) {
            request.current?.abort();
            setItems([]);
            setNextToken(null);
            setBusy('initial');
            setTrail(previous => previous.slice(0, -1));
        } else if (router.canGoBack()) {
            router.back();
        } else {
            router.replace('/(tabs)/home');
        }
    }, [router, trail.length]);

    useFocusEffect(useCallback(() => {
        if (Platform.OS !== 'android' || trail.length <= 1) return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            goBack();
            return true;
        });
        return () => subscription.remove();
    }, [goBack, trail.length]));

    const openFolder = (item: Item) => {
        request.current?.abort();
        setItems([]);
        setNextToken(null);
        setBusy('initial');
        setTrail(previous => [...previous, { id: item.id, name: item.name.trim() }]);
    };

    const openFile = async (item: Item) => {
        if (opening.current) return;
        const url = item.view_url;
        if (!url || !GOOGLE_VIEW.test(url)) {
            setViewerError('This file cannot be opened. Ask the administrator to check it.');
            return;
        }
        opening.current = true;
        setOpeningId(item.id);
        setViewerError('');
        try {
            if (Platform.OS === 'web') {
                await Linking.openURL(url);
            } else {
                await WebBrowser.openBrowserAsync(url);
            }
        } catch {
            setViewerError('Unable to open the Google Drive viewer. Please try again.');
        } finally {
            opening.current = false;
            setOpeningId(null);
        }
    };

    const visible = useMemo(() => {
        const q = search.trim().toLocaleLowerCase();
        return items.filter(item => {
            if (filter === 'video' && item.kind !== 'video') return false;
            if (filter === 'notes' && !['pdf', 'document', 'image'].includes(item.kind)) return false;
            return !q || item.name.toLocaleLowerCase().includes(q);
        });
    }, [items, filter, search]);

    const hasFiles = items.some(item => item.kind !== 'folder');
    const refresh = () => { if (busy !== 'initial') void load('refresh'); };

    return (
        <View style={[s.screen, { backgroundColor: theme.background }]}>
            {focused && <StatusBar style="light" />}
            <LinearGradient colors={['#2B145A', '#5B3DF5']} style={[s.header, { paddingTop: insets.top + 16 }]}>
                <View style={s.headerRow}>
                    <Pressable accessibilityRole="button" accessibilityLabel={folderId ? 'Back to previous folder' : 'Go back'} onPress={goBack} style={s.back}>
                        <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
                    </Pressable>
                    <View style={s.headerText}>
                        <Text style={s.title}>{location.name}</Text>
                        <Text style={s.subtitle}>{folderId ? 'Learning materials' : 'Notes, marches & practice videos'}</Text>
                    </View>
                </View>
            </LinearGradient>

            <View style={s.controls}>
                {!!folderId && <Text numberOfLines={2} style={[s.breadcrumb, { color: theme.subtitle }]}>
                    {trail.slice(0, -1).map(entry => entry.name).join(' / ')}
                </Text>}
                <View style={[s.searchBox, { backgroundColor: theme.input, borderColor: theme.inputBorder }]}>
                    <Ionicons name="search-outline" size={22} color={theme.subtitle} />
                    <TextInput
                        style={[s.searchInput, { color: theme.title }]}
                        accessibilityLabel="Search this folder"
                        placeholder={folderId ? 'Search this folder...' : 'Search learning folders...'}
                        placeholderTextColor={theme.placeholder}
                        value={search}
                        onChangeText={setSearch}
                        autoCorrect={false}
                        returnKeyType="search"
                    />
                    {!!search && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')} hitSlop={8}>
                        <Ionicons name="close-circle" size={22} color={theme.subtitle} />
                    </Pressable>}
                </View>
                {hasFiles && <View style={s.filters}>
                    {([{ key: 'all', label: 'All' }, { key: 'video', label: 'Videos' }, { key: 'notes', label: 'Notes' }] as const).map(option => (
                        <Pressable
                            key={option.key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: filter === option.key }}
                            onPress={() => setFilter(option.key)}
                            style={[s.filter, {
                                backgroundColor: filter === option.key ? theme.primary : theme.card,
                                borderColor: filter === option.key ? theme.primary : theme.border,
                            }]}
                        >
                            <Text style={{ color: filter === option.key ? theme.onPrimary : theme.subtitle, fontSize: rf(13), fontWeight: '600' }}>{option.label}</Text>
                        </Pressable>
                    ))}
                </View>}
            </View>

            <FlatList
                data={visible}
                keyExtractor={item => item.id}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[s.list, { paddingBottom: insets.bottom + 24 }]}
                refreshControl={<RefreshControl refreshing={busy === 'refresh'} onRefresh={refresh} colors={[theme.accent]} tintColor={theme.accent} />}
                ListHeaderComponent={
                    error || viewerError ? <View style={[s.notice, { backgroundColor: theme.warningBackground }]}>
                        <Text accessibilityRole="alert" style={{ color: theme.warning, flex: 1 }}>{error || viewerError}</Text>
                        {error && <Pressable accessibilityRole="button" onPress={() => void load(nextToken ? 'more' : 'refresh', nextToken || undefined)} hitSlop={8}>
                            <Text style={{ color: theme.warning, fontWeight: '700' }}>Retry</Text>
                        </Pressable>}
                        {!error && <Pressable accessibilityRole="button" accessibilityLabel="Dismiss error" onPress={() => setViewerError('')} hitSlop={8}>
                            <Ionicons name="close" size={22} color={theme.warning} />
                        </Pressable>}
                    </View> : null
                }
                ListEmptyComponent={
                    busy === 'initial' || busy === 'refresh' ? <ActivityIndicator size="large" color={theme.accent} style={{ marginTop: 36 }} />
                        : error ? null : <View style={s.empty}>
                            <Ionicons name="folder-open-outline" size={54} color={theme.subtitle} />
                            <Text style={[s.emptyText, { color: theme.title }]}>{search.trim() || filter !== 'all' ? 'No matching materials' : 'No materials yet'}</Text>
                            <Text style={[s.emptyHint, { color: theme.subtitle }]}>{nextToken ? 'Load more to search additional items.' : search.trim() || filter !== 'all' ? 'Try a different search or filter.' : 'Pull down to refresh.'}</Text>
                        </View>
                }
                ListFooterComponent={nextToken ? <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !!busy, busy: busy === 'more' }}
                    disabled={!!busy}
                    style={[s.more, { borderColor: theme.border, backgroundColor: theme.card }]}
                    onPress={() => void load('more', nextToken)}
                >
                    {busy === 'more' ? <ActivityIndicator color={theme.accent} /> : <Text style={{ color: theme.accent, fontWeight: '700' }}>Load more</Text>}
                </Pressable> : null}
                renderItem={({ item }) => {
                    const isFolder = item.kind === 'folder';
                    const color = isFolder ? theme.warning : item.kind === 'video' || item.kind === 'audio' ? theme.accent : theme.info;
                    const background = isFolder ? theme.warningBackground : item.kind === 'video' || item.kind === 'audio' ? theme.iconBackground : theme.infoBackground;
                    const detail = [LABELS[item.kind], sizeLabel(item.size)].filter(Boolean).join(' · ');
                    return (
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${isFolder ? 'Open folder' : 'Open in Google Drive'}: ${item.name}`}
                            disabled={!isFolder && !!openingId}
                            onPress={() => isFolder ? openFolder(item) : void openFile(item)}
                            style={({ pressed }) => [s.card, { backgroundColor: theme.card, borderColor: theme.border, opacity: pressed ? 0.75 : 1 }]}
                        >
                            <View style={[s.itemIcon, { backgroundColor: background }]}><Ionicons name={iconFor(item)} color={color} size={28} /></View>
                            <View style={s.itemText}>
                                <Text style={[s.itemName, { color: theme.title }]}>{item.name.trim()}</Text>
                                <Text style={[s.itemDetail, { color: theme.subtitle }]}>{detail}</Text>
                            </View>
                            {openingId === item.id ? <ActivityIndicator color={theme.accent} /> : <Ionicons name={isFolder ? 'chevron-forward' : 'open-outline'} size={21} color={theme.subtitle} />}
                        </Pressable>
                    );
                }}
            />
        </View>
    );
}

const s = StyleSheet.create({
    screen: { flex: 1 },
    header: { borderBottomLeftRadius: 30, borderBottomRightRadius: 30, paddingHorizontal: 20, paddingBottom: 26 },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    back: { width: 52, height: 52, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
    headerText: { flex: 1, minWidth: 0 },
    title: { fontSize: rf(24), fontWeight: '800', color: '#FFFFFF' },
    subtitle: { fontSize: rf(14), color: '#E6E1FF', marginTop: 5 },
    controls: { paddingHorizontal: 20, paddingTop: 20, gap: 12 },
    breadcrumb: { fontSize: rf(12) },
    searchBox: { borderWidth: 1, borderRadius: 18, minHeight: 52, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    searchInput: { fontSize: rf(15), paddingVertical: 13, flex: 1, minWidth: 0 },
    filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    filter: { paddingHorizontal: 16, minHeight: 42, justifyContent: 'center', borderRadius: 22, borderWidth: 1 },
    list: { paddingHorizontal: 20, paddingTop: 18 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 22, padding: 13, marginBottom: 12, minHeight: 78 },
    itemIcon: { width: 54, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    itemText: { flex: 1, minWidth: 0, gap: 4 },
    itemName: { fontSize: rf(16), fontWeight: '700' },
    itemDetail: { fontSize: rf(12) },
    more: { borderWidth: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 8 },
    notice: { padding: 14, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    empty: { alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 45 },
    emptyText: { fontSize: rf(17), textAlign: 'center', fontWeight: '700' },
    emptyHint: { fontSize: rf(13), textAlign: 'center' },
});
