import React, {
    useEffect,
    useState,
    useRef,
} from 'react';
import { wp, hp } from '../utils/responsive';
import { rf } from '../utils/fonts';
import api from '../services/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    TextInput,
    Platform,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../contexts/ThemeContext';
import {
    Ionicons,
} from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import {
    useLocalSearchParams,
    useRouter,
} from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import AttendanceQRScanner, { type ScanFeedback } from '../components/identity/AttendanceQRScanner';

type Member = { user_id: string; name: string; role?: string; tag?: string; instrument?: string; picture?: string | null };
type Entry = { attendance_id?: string; status: 'present' | 'absent' };
type Tag = { value: string; name: string; color?: string };
const validStatus = (v: unknown): v is Entry['status'] => v === 'present' || v === 'absent';
export default function AttendanceMembersScreen() {
    const router = useRouter();
    const isFocused = useIsFocused();
    const { user } = useAuth();
    const { theme, darkMode } = useTheme();
    const insets = useSafeAreaInsets();
    const canManageAttendance = user?.role === 'admin' || !!user?.permissions?.attendance;
    const { attendanceType, selectedDate, editMode, eventName, session_id } = useLocalSearchParams<{ attendanceType: string; selectedDate: string; editMode?: string; eventName: string; session_id?: string }>();
    const isEditMode = editMode === 'true';
    const [members, setMembers] = useState<Member[]>([]);
    const [positionTags, setPositionTags] = useState<Tag[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    const [search, setSearch] = useState('');
    const [attendanceMap, setAttendanceMap] = useState<Record<string, Entry>>({});
    const [scannerOpen, setScannerOpen] = useState(false);
    const mapRef = useRef(attendanceMap);
    mapRef.current = attendanceMap;
    const lock = useRef(false);
    const submissionId = useRef(Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2));
    const original = useRef<Record<string, Entry>>({});
    const filteredMembers = members.filter(m => m.name.toLowerCase().includes(search.toLowerCase()));
    const hasAttendance = Object.keys(attendanceMap).length > 0;
    const getPosition = (tag?: string) => positionTags.find(p => p.value === tag);
    const validDate = typeof selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && !Number.isNaN(Date.parse(selectedDate)) && new Date(selectedDate).toISOString().slice(0, 10) === selectedDate;
    const validParams = ['practice', 'khidmat', 'duties'].includes(attendanceType) && validDate && (isEditMode ? typeof session_id === 'string' && !!session_id : typeof eventName === 'string' && !!eventName.trim());
    useEffect(() => {
        const controller = new AbortController();
        setLoading(true); setError(''); setMembers([]); setAttendanceMap({}); original.current = {};
        if (!canManageAttendance || !validParams) { setError('Access restricted or invalid attendance details.'); setLoading(false); return; }
        const load = async () => {
            try {
                const response = await api.get(isEditMode ? `/attendance/history-details/${encodeURIComponent(session_id!)}` : '/attendance/members?include_picture=false', { signal: controller.signal });
                const rows = response.data;
                if (!Array.isArray(rows) || !rows.length || rows.some(r => typeof r.user_id !== 'string' || !r.user_id || typeof r.name !== 'string') || new Set(rows.map(r => r.user_id)).size !== rows.length) throw new Error('Invalid member records');
                const map: Record<string, Entry> = {};
                if (isEditMode) {
                    if (rows.length >= 1000 || new Set(rows.map(r => r.attendance_id)).size !== rows.length) throw new Error('Incomplete or duplicate session');
                    for (const r of rows) {
                        if (!r.attendance_id || !validStatus(r.status) || r.session_id !== session_id || r.date !== selectedDate || r.attendance_type !== attendanceType) throw new Error('Invalid session records');
                        map[r.user_id] = { attendance_id: r.attendance_id, status: r.status };
                    }
                }
                if (controller.signal.aborted) return;
                original.current = map; setAttendanceMap(map); setMembers([...rows].sort((a, b) => a.name.localeCompare(b.name)));
                // Optional current metadata never determines the historical roster.
                void Promise.allSettled([api.get('/tags', { signal: controller.signal }), ...(isEditMode ? [api.get('/attendance/members?include_picture=false', { signal: controller.signal })] : [])]).then(results => {
                    if (controller.signal.aborted) return;
                    const tags = results[0]; if (tags.status === 'fulfilled' && Array.isArray(tags.value.data)) setPositionTags(tags.value.data);
                    const roster = results[1]; if (roster?.status === 'fulfilled' && Array.isArray(roster.value.data)) {
                        const current = new Map<string, Member>(roster.value.data.map((m: Member) => [m.user_id, m]));
                        setMembers(old => old.map(m => ({ ...m, tag: current.get(m.user_id)?.tag, instrument: current.get(m.user_id)?.instrument })));
                    }
                });
            } catch { if (!controller.signal.aborted) setError('Could not load complete attendance records. Go back and reopen this page.'); }
            finally { if (!controller.signal.aborted) setLoading(false); }
        };
        void load(); return () => controller.abort();
    }, [canManageAttendance, validParams, isEditMode, session_id, selectedDate, attendanceType, user?.user_id]);
    const canScan = !isEditMode && isFocused && canManageAttendance && validParams && !loading && !saving && !error && !uncertain && members.length > 0;
    useEffect(() => {
        setScannerOpen(false);
    }, [isFocused, selectedDate, attendanceType, eventName, session_id, user?.user_id, canScan]);
    const onVerified = (userId: string, picture?: string | null): ScanFeedback => {
        const member = members.find(m => m.user_id === userId);
        if (!canScan || lock.current || !member) return { name: 'Member unavailable', status: 'not-in-roster' };
        const previous = mapRef.current[userId]?.status;
        if (previous === 'present') return { name: member.name, picture: picture === undefined ? member.picture : picture, status: 'already' };
        // Update the same attendance draft used by the manual buttons.
        const next: Record<string, Entry> = {
            ...mapRef.current,
            [userId]: { ...mapRef.current[userId], status: 'present' },
        };
        mapRef.current = next;
        setAttendanceMap(next);
        return { name: member.name, picture: picture === undefined ? member.picture : picture, status: previous === 'absent' ? 'changed' : 'present' };
    };
    const updateAttendance = (userId: string, status: Entry['status']) => {
        if (lock.current || loading || error || uncertain || !canManageAttendance) return;
        const next: Record<string, Entry> = { ...mapRef.current, [userId]: { ...mapRef.current[userId], status } };
        mapRef.current = next;
        setAttendanceMap(next);
    };
    const saveAttendance = () => {
        if (lock.current || loading || error || uncertain || !canManageAttendance || !validParams || !hasAttendance) return;
        const records = isEditMode ? members.filter(m => attendanceMap[m.user_id]?.status !== original.current[m.user_id]?.status).map(m => ({ attendance_id: original.current[m.user_id].attendance_id, status: attendanceMap[m.user_id].status })) : members.map(m => ({ user_id: m.user_id, status: attendanceMap[m.user_id]?.status || 'absent' }));
        if (!records.length) { Alert.alert('No changes', 'No attendance statuses have changed.'); return; }
        const unmarked = members.filter(m => !attendanceMap[m.user_id]).length;
        const message = isEditMode ? `Update ${records.length} existing records?` : `Save ${members.length} records for ${selectedDate}? ${unmarked} unmarked members will be absent. Check that this event has not already been saved.`;
        const submit = async () => {
            if (lock.current) return;
            lock.current = true; setSaving(true);
            try {
                const response = isEditMode ? await api.put(`/attendance/session/${encodeURIComponent(session_id!)}`, { records }) : await api.post('/attendance/bulk', { attendance_type: attendanceType, event_name: eventName, date: selectedDate, records, submission_id: submissionId.current });
                if ((isEditMode ? response.data?.updated_count : response.data?.saved_count) !== records.length || (!isEditMode && !response.data?.session_id)) throw new Error('Incomplete response');
                Alert.alert('Success', isEditMode ? 'Attendance updated successfully' : 'Attendance saved successfully');
                if (isEditMode) router.replace({ pathname: '/attendance-details', params: { session_id: session_id!, type: attendanceType, date: selectedDate, event_name: eventName || '' } });
                else router.replace('/(tabs)/attendance');
            } catch {
                setUncertain(true);
                Alert.alert('Save not confirmed', 'Some records may already have been saved. Check Attendance History before attempting another submission.');
            } finally { setSaving(false); lock.current = false; }
        };
        if (Platform.OS === 'web') { if (globalThis.confirm(message)) void submit(); }
        else Alert.alert('Confirm attendance', message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Save', onPress: () => void submit() }]);
    };

    return (

        <View
            style={[
                styles.container,
                { backgroundColor: theme.background },
            ]}
        >
            {isFocused && <StatusBar style="light" />}

            {/* HEADER */}
            <LinearGradient
                colors={['#2B145A', '#5B3DF5']}
                style={[styles.header, { paddingTop: insets.top + 16 }]}
            >

                <View style={styles.headerTop}>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={styles.backButton}
                        disabled={saving}
                        onPress={() => router.back()}
                    >

                        <Ionicons
                            name="arrow-back"
                            size={22}
                            color="#fff"
                        />

                    </TouchableOpacity>

                    <View style={styles.headerTextWrapper}>

                        <Text style={styles.title}>
                            Members Attendance
                        </Text>

                        <Text style={styles.subtitle}>
                            {eventName ||
                                (String(attendanceType)
                                    .charAt(0)
                                    .toUpperCase() +
                                    String(attendanceType).slice(1))}
                        </Text>

                    </View>

                </View>
            </LinearGradient>

            {/* SEARCH */}
            <View
                style={[
                    styles.searchWrapper,
                    {
                        backgroundColor: theme.input,
                        borderColor: theme.inputBorder,
                    },
                ]}
            >

                <Ionicons
                    name="search"
                    size={20}
                    color="#777"
                />

                <TextInput
                    placeholder="Search members..."
                    placeholderTextColor={theme.placeholder}
                    value={search}
                    onChangeText={setSearch}
                    style={[
                        styles.searchInput,
                        { color: theme.title },
                    ]}
                />

            </View>
            <View
                style={[
                    styles.eventInfoCard,
                    {
                        backgroundColor: theme.card,
                        borderColor: theme.border,
                    },
                ]}
            >

                <Ionicons
                    name="bookmark-outline"
                    size={22}
                    color={theme.accent}
                />

                <View style={{ marginLeft: 12, flex: 1 }}>

                    <Text
                        style={[
                            styles.eventInfoLabel,
                            { color: theme.subtitle },
                        ]}
                    >
                        Selected Event
                    </Text>

                    <Text
                        style={[
                            styles.eventInfoValue,
                            { color: theme.title },
                        ]}
                    >
                        {eventName}
                    </Text>

                    <Text
                        style={[
                            styles.eventInfoDate,
                            { color: theme.accent },
                        ]}
                    >
                        {selectedDate}
                    </Text>

                </View>

            </View>

            {!isEditMode && !loading && !error && (
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Scan member QR code"
                    disabled={!canScan || Platform.OS === 'web'}
                    onPress={() => setScannerOpen(true)}
                    style={{
                        marginHorizontal: 18, marginTop: 16, marginBottom: 12, minHeight: 48, padding: 12,
                        borderRadius: 15, backgroundColor: '#5B3DF5', flexDirection: 'row',
                        alignItems: 'center', justifyContent: 'center', gap: 10, opacity: canScan && Platform.OS !== 'web' ? 1 : 0.5
                    }}
                >
                    <Ionicons name="scan-outline" size={23} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: rf(14), fontWeight: '800' }}>Scan Member QR Code</Text>
                </TouchableOpacity>
            )}
            {scannerOpen && canScan && Platform.OS !== 'web' && (
                <AttendanceQRScanner
                    eventName={eventName || attendanceType}
                    date={selectedDate}
                    present={members.filter(m => attendanceMap[m.user_id]?.status === 'present').length}
                    total={members.length}
                    onVerified={onVerified}
                    onClose={() => setScannerOpen(false)}
                />
            )}
            {/* MEMBERS */}
            <ScrollView
                contentContainerStyle={{
                    paddingBottom: 30 + insets.bottom,
                }}
            >
                {loading ? (

                    <ActivityIndicator
                        size="large"
                        color="#5B3DF5"
                        style={{
                            marginTop: 40,
                        }}
                    />

                ) : error ? (
                    <Text style={{ color: theme.danger, padding: 18 }}>{error}</Text>
                ) : (

                    <>

                        {filteredMembers.map(
                            (member: any) => (

                                <View
                                    key={member.user_id}
                                    style={[
                                        styles.memberCard,
                                        {
                                            backgroundColor: theme.card,
                                            elevation: darkMode ? 0 : 4,
                                            borderColor: theme.border,
                                        },
                                    ]}
                                >

                                    <View style={styles.memberInfo}>

                                        <Text
                                            style={[
                                                styles.memberName,
                                                { color: theme.title },
                                            ]}
                                            numberOfLines={2}
                                        >
                                            {member.name}
                                        </Text>

                                        {getPosition(member.tag) && (
                                            <View
                                                style={[
                                                    styles.positionBadge,
                                                    {
                                                        backgroundColor:
                                                            getPosition(member.tag)?.color || '#999',
                                                    },
                                                ]}
                                            >
                                                <Text style={styles.positionBadgeText}>
                                                    {getPosition(member.tag)?.name}
                                                </Text>
                                            </View>
                                        )}

                                        <Text style={[
                                            styles.memberRole,
                                            { color: theme.subtitle },
                                        ]}>
                                            {`${(member.role || 'Member')
                                                .charAt(0)
                                                .toUpperCase() +
                                                (member.role || 'Member')
                                                    .slice(1)} • ${member.instrument || 'No Instrument'}`}
                                        </Text>

                                    </View>

                                    <View style={styles.actionsRow}>

                                        <TouchableOpacity

                                            disabled={!canManageAttendance || saving || uncertain}

                                            style={[
                                                styles.statusButton,
                                                attendanceMap[member.user_id]?.status === 'present'
                                                    ? styles.presentBtn
                                                    : [styles.inactiveBtn, { backgroundColor: theme.iconBackground }],

                                                !canManageAttendance && {
                                                    opacity: 0.55,
                                                },
                                            ]}

                                            onPress={() => {

                                                if (!canManageAttendance) {
                                                    return;
                                                }

                                                updateAttendance(
                                                    member.user_id,
                                                    'present'
                                                );

                                            }}
                                        >

                                            <Ionicons
                                                name="checkmark-circle"
                                                size={18}
                                                color={
                                                    attendanceMap[member.user_id]?.status === 'present'
                                                        ? '#FFFFFF'
                                                        : '#37C978'
                                                }
                                            />

                                            <Text
                                                style={[
                                                    styles.statusText, { color: theme.subtitle },
                                                    attendanceMap[member.user_id]?.status === 'present' && {
                                                        color: '#fff',
                                                    },
                                                ]}
                                            >
                                                Present
                                            </Text>

                                        </TouchableOpacity>

                                        <TouchableOpacity

                                            disabled={!canManageAttendance || saving || uncertain}

                                            style={[
                                                styles.statusButton,
                                                attendanceMap[member.user_id]?.status === 'absent'
                                                    ? styles.absentBtn
                                                    : [styles.inactiveBtn, { backgroundColor: theme.iconBackground }],

                                                !canManageAttendance && {
                                                    opacity: 0.55,
                                                },
                                            ]}

                                            onPress={() => {

                                                if (!canManageAttendance) {
                                                    return;
                                                }

                                                updateAttendance(
                                                    member.user_id,
                                                    'absent'
                                                );

                                            }}
                                        >

                                            <Ionicons
                                                name="close-circle"
                                                size={18}
                                                color={
                                                    attendanceMap[member.user_id]?.status === 'absent'
                                                        ? '#FFFFFF'
                                                        : '#FF5B5B'
                                                }
                                            />

                                            <Text
                                                style={[
                                                    styles.statusText, { color: theme.subtitle },
                                                    attendanceMap[member.user_id]?.status === 'absent' && {
                                                        color: '#fff',
                                                    },
                                                ]}
                                            >
                                                Absent
                                            </Text>

                                        </TouchableOpacity>

                                    </View>

                                </View>

                            )
                        )}

                        {filteredMembers.length === 0 && (

                            <View
                                style={{
                                    alignItems: 'center',
                                    marginTop: 60,
                                }}
                            >

                                <Ionicons
                                    name="people-outline"
                                    size={70}
                                    color="#C7C7C7"
                                />

                                <Text
                                    style={{
                                        fontSize: 20,
                                        fontWeight: '700',
                                        color: theme.title,
                                        marginTop: 12,
                                    }}
                                >
                                    No Members Found
                                </Text>

                                <Text
                                    style={{
                                        color: theme.subtitle,
                                        marginTop: 6,
                                    }}
                                >
                                    Try another search keyword.
                                </Text>

                            </View>

                        )}

                    </>

                )}

                <View
                    style={{
                        marginHorizontal: 18,
                        marginTop: 20,
                        backgroundColor: theme.card,
                        borderRadius: 18,
                        padding: 16,
                        gap: 4,
                    }}
                >
                    <Text style={{ color: theme.title }}>
                        Present: {
                            Object.values(attendanceMap)
                                .filter(v => v.status === 'present')
                                .length
                        }
                    </Text>

                    <Text style={{ color: theme.title }}>
                        Absent: {
                            Object.values(attendanceMap)
                                .filter(v => v.status === 'absent')
                                .length
                        }
                    </Text>

                    <Text style={{ color: theme.accent }}>
                        Unmarked: {
                            members.filter(
                                member => !attendanceMap[member.user_id]
                            ).length
                        }
                    </Text>
                </View>
                {uncertain && <Text style={{ color: theme.danger, padding: 18 }}>Save not confirmed. Check Attendance History before retrying.</Text>}
                <TouchableOpacity

                    disabled={
                        !canManageAttendance ||
                        saving || loading || !!error || uncertain ||
                        !hasAttendance
                    }

                    style={[
                        styles.saveButton,
                        (
                            !canManageAttendance ||
                            saving || loading || !!error || uncertain ||
                            !hasAttendance
                        ) && {
                            opacity: 0.55,
                        },
                    ]}

                    onPress={() => {

                        if (!canManageAttendance) {

                            Alert.alert(
                                'Access Restricted',
                                'You only have view access for attendance.'
                            );

                            return;
                        }

                        saveAttendance();

                    }}
                >

                    <LinearGradient
                        colors={
                            (!canManageAttendance || !hasAttendance)
                                ? ['#A8A8A8', '#8E8E8E']
                                : ['#6C4DFF', '#5B3DF5']
                        }
                        style={styles.saveGradient}
                    >

                        <Text style={styles.saveText}>

                            {saving
                                ? 'Saving Attendance...'
                                : canManageAttendance
                                    ? 'Save Attendance'
                                    : 'View Only Access'}

                        </Text>

                    </LinearGradient>

                </TouchableOpacity>

            </ScrollView >

            {/* SAVE BUTTON */}
        </View >
    );
}

const styles = StyleSheet.create({

    container: {
        flex: 1,
        backgroundColor: '#F5F5F5',
    },

    header: {
        paddingTop: 80,
        paddingBottom: 30,
        paddingHorizontal: 24,
        borderBottomLeftRadius: 34,
        borderBottomRightRadius: 34,
    },
    headerTextWrapper: {
        flex: 1,
    },

    title: {
        fontSize: rf(26),
        fontWeight: '800',
        color: '#fff',
    },

    subtitle: {
        marginTop: 9,
        fontSize: 15,
        color: 'rgba(255,255,255,0.8)',
        textTransform: 'capitalize',
    },

    searchWrapper: {
        marginHorizontal: 18,
        marginTop: 20,
        backgroundColor: '#fff',
        borderRadius: 18,
        borderWidth: 1,
        paddingHorizontal: 16,
        minHeight: 58,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },

    searchInput: {
        flex: 1,
        fontSize: 16,
    },

    memberCard: {
        backgroundColor: '#fff',

        marginHorizontal: 18,
        marginTop: 16,

        borderRadius: 22,

        padding: 18,

        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 10,

        elevation: 4,
    },

    memberName: {
        fontSize: 17,
        fontWeight: '700',
        color: '#222',
    },
    memberInfo: {
        marginBottom: 14,
    },
    positionBadge: {
        alignSelf: 'flex-start',
        marginTop: 5,
        marginBottom: 3,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 10,
    },

    positionBadgeText: {
        color: '#fff',
        fontSize: rf(10),
        fontWeight: '700',
    },

    memberRole: {
        marginTop: 4,
        fontSize: 14,
        color: '#777',
    },

    actionsRow: {
        flexDirection: 'row',
        gap: 10,
        justifyContent: 'space-between',
    },
    manageBtn: {
        width: 42,
        height: 42,
        borderRadius: 14,

        backgroundColor: '#7B61FF',

        justifyContent: 'center',
        alignItems: 'center',
    },

    statusButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 46,
        paddingVertical: 10,
        paddingHorizontal: 6,
        gap: 6,
        borderRadius: 14,
    },

    inactiveBtn: {
        backgroundColor: '#F1ECFF',
    },

    presentBtn: {
        backgroundColor: '#16803D',
    },

    absentBtn: {
        backgroundColor: '#DC2626',
    },

    statusText: {
        fontSize: rf(14),
        fontWeight: '600',
        textAlign: 'center',
        includeFontPadding: false,
        flexShrink: 1,
    },

    saveButton: {
        marginHorizontal: 18,
        marginBottom: 30,
        marginTop: 10,
    },

    saveGradient: {
        minHeight: 58,
        borderRadius: 18,

        justifyContent: 'center',
        alignItems: 'center',
    },

    saveText: {
        color: '#fff',
        fontSize: 18,
        fontWeight: '800',
    },
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
    },

    backButton: {
        width: 44,
        height: 44,

        borderRadius: 14,

        backgroundColor: 'rgba(255,255,255,0.18)',

        justifyContent: 'center',
        alignItems: 'center',

        marginTop: 2,
    },
    eventInfoCard: {
        marginHorizontal: wp(4.5),
        marginTop: hp(2),

        backgroundColor: '#FFFFFF',

        borderRadius: wp(5),

        paddingVertical: hp(2),
        paddingHorizontal: wp(4.5),

        flexDirection: 'row',
        alignItems: 'center',

        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 10,

        elevation: 4,
    },

    eventInfoLabel: {
        fontSize: rf(12),
        color: '#777',
    },

    eventInfoValue: {
        fontSize: rf(16),
        fontWeight: '700',
        color: '#16162E',
        marginTop: hp(0.2),
    },

    eventInfoDate: {
        fontSize: rf(12),
        color: '#5B3DF5',
        marginTop: hp(0.3),
    },

});