import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { useTheme, type AppTheme } from '../contexts/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../services/api';
import { wp } from '../utils/responsive';
import { rf } from '../utils/fonts';
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Image,
    ActivityIndicator,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import BadgeCard from '../components/BadgeCard';
import FavouriteItem from '../components/FavouriteItem';
import AchievementCard from '../components/AchievementCard';
import IdentityCardLink from '../components/identity/IdentityCardLink';

import { useLocalSearchParams, useRouter, type Href } from 'expo-router';



export default function MemberProfileScreen() {
    const router = useRouter();
    const { theme, darkMode } = useTheme();
    const styles = makeStyles(theme, darkMode);
    const insets = useSafeAreaInsets();
    const focused = useIsFocused();
    const { user_id } = useLocalSearchParams();

    const [member, setMember] = useState<any>(null);
    const [positionTags, setPositionTags] = useState<any[]>([]);
    const [attendance, setAttendance] = useState<any>(null);
    const [canViewIts, setCanViewIts] = useState(false);
    const [canViewContacts, setCanViewContacts] = useState(false);
    const [canViewFees, setCanViewFees] = useState(false);
    const [memberFees, setMemberFees] = useState<{
        records: { fee_id: string; month: string; amount: number; status: string; paid_date?: string | null }[];
        total_due: number;
        total_paid: number;
    } | null>(null);
    const [feeLimit, setFeeLimit] = useState(12);
    const [loading, setLoading] = useState(true);
    const { user: currentUser } = useAuth();

    const [error, setError] = useState('');
    const [retry, setRetry] = useState(0);
    const deleting = useRef(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleteBusy, setDeleteBusy] = useState(false);
    const [deleteError, setDeleteError] = useState('');
    const goBack = () => router.canGoBack() ? router.back() : router.replace('/members-directory' as Href);
    useEffect(() => {
        if (!focused) return;
        const controller = new AbortController();
        setLoading(true); setMember(null); setAttendance(null); setCanViewIts(false); setCanViewContacts(false);
        setCanViewFees(false); setMemberFees(null); setFeeLimit(12); setError(''); setConfirmDelete(false); setDeleteError('');
        const load = async () => {
            try {
                if (!currentUser?.user_id || typeof user_id !== 'string' || !user_id) throw new Error('Invalid member');
                const [profile, tags] = await Promise.all([
                    api.get(`/admin/user-profile/${encodeURIComponent(user_id)}`, { signal: controller.signal }),
                    api.get('/tags', { signal: controller.signal }),
                ]);
                if (controller.signal.aborted) return;
                if (profile.data?.user?.user_id !== user_id) throw new Error('Invalid profile');
                setMember(profile.data.user); setAttendance(profile.data.attendance);
                // Backend flags are based on the authenticated user's current permissions.
                setCanViewIts(profile.data.can_view_its === true);
                setCanViewContacts(profile.data.can_view_contacts === true);
                setCanViewFees(profile.data.can_view_fees === true);
                if (profile.data.can_view_fees === true && Array.isArray(profile.data.fees?.records)) {
                    setMemberFees(profile.data.fees);
                }
                setPositionTags(Array.isArray(tags.data) ? tags.data : []);
            } catch { if (!controller.signal.aborted) setError('Unable to load member profile.'); }
            finally { if (!controller.signal.aborted) setLoading(false); }
        };
        void load(); return () => controller.abort();
    }, [focused, user_id, currentUser?.user_id, currentUser?.role, currentUser?.permissions?.members, currentUser?.permissions?.fees, retry]);
    const getPosition = (tag?: string) => {
        if (!tag) return null;

        return positionTags.find(
            (position) => position.value === tag
        );
    };
    const handleDeleteMember = async () => {
        if (currentUser?.role !== 'admin' || !member?.user_id || member.role === 'admin' || member.user_id === currentUser.user_id || deleting.current) return;
        deleting.current = true;
        setDeleteBusy(true); setDeleteError('');
        try {
            await api.delete(`/admin/delete-user/${encodeURIComponent(member.user_id)}`);
            if (router.canGoBack()) router.back(); else router.replace('/manage-members');
        } catch {
            setDeleteError('Deletion could not be confirmed. Return to the member list and refresh before retrying.');
        } finally {
            deleting.current = false;
            setConfirmDelete(false); setDeleteBusy(false);
        }
    };

    const profileImage = member?.picture || null;

    const badges = [
        {
            id: '1',
            title: member?.role || 'Member',
            icon: 'shield-checkmark',
            type: 'ionicons',
            color: '#6C4DFF',
        },

        {
            id: '2',
            title: member?.permissions?.attendance
                ? 'Attendance Access'
                : 'Attendance View',
            icon: 'calendar',
            type: 'ionicons',
            color: '#31C7B7',
        },

        {
            id: '3',
            title: member?.permissions?.members
                ? 'Member Manager'
                : 'Member Access',
            icon: 'people',
            type: 'ionicons',
            color: '#FF6B6B',
        },
    ];
    const favourites = [
        {
            id: '1',
            title: member?.instrument || 'Instrument',
            icon: 'musical-notes',
            type: 'ionicons',
            color: '#6C4DFF',
        },

        {
            id: '2',
            title: member?.role || 'Member',
            icon: 'person',
            type: 'ionicons',
            color: '#31C7B7',
        },

        {
            id: '3',
            title: member?.joining_year || '--',
            icon: 'calendar',
            type: 'ionicons',
            color: '#FF5DA2',
        },

        {
            id: '4',
            title: getPosition(member?.tag)?.name || (member?.tag ? String(member.tag).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Scout'),
            icon: 'card',
            type: 'ionicons',
            color: '#FFA726',
        },
    ];

    const InfoField = ({
        icon,
        label,
        value,
    }: any) => (
        <View style={styles.infoItem}>
            <View style={styles.infoIconWrap}>
                <Ionicons
                    name={icon}
                    size={22}
                    color="#5B4FCE"
                />
            </View>

            <View style={{ flex: 1 }}>
                <Text style={styles.infoLabel}>
                    {label}
                </Text>

                <Text style={styles.infoValue}>
                    {value || 'Not provided'}
                </Text>
            </View>
        </View>
    );

    if (loading) {
        return (
            <View style={[styles.loaderContainer, { backgroundColor: theme.background }]}>
                {focused && <StatusBar style={darkMode ? "light" : "dark"} />}
                <ActivityIndicator
                    size="large"
                    color="#5B4FCE"
                />
            </View>
        );
    }

    if (!member || error) return <View style={[styles.loaderContainer, { backgroundColor: theme.background }]}>
        {focused && <StatusBar style={darkMode ? "light" : "dark"} />}<Text style={{ color: theme.title }}>{error || "Member unavailable"}</Text><TouchableOpacity onPress={() => setRetry(v => v + 1)}><Text style={{ color: theme.accent, padding: 16 }}>Retry</Text></TouchableOpacity><TouchableOpacity onPress={goBack}><Text style={{ color: theme.accent }}>Back</Text></TouchableOpacity></View>;
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            {focused && <StatusBar style="light" />}
            <View style={{ height: insets.top, backgroundColor: '#2B145A' }} />
            <ScrollView
                style={[styles.container, { marginBottom: insets.bottom }]}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                    paddingBottom: Math.max(24, insets.bottom + 16),
                }}
            >
                <LinearGradient
                    colors={['#2B145A', '#5B3DF5']}
                    style={[styles.header, { paddingTop: 16 }]}
                >
                    <TouchableOpacity
                        style={styles.backButton}
                        onPress={goBack}
                    >
                        <Ionicons
                            name="arrow-back"
                            size={28}
                            color="#fff"
                        />
                    </TouchableOpacity>

                    <View style={styles.profileSection}>
                        {profileImage ? (
                            <Image
                                source={{ uri: profileImage }}
                                style={styles.profileImage}
                            />
                        ) : (
                            <View style={styles.placeholderImage}>
                                <Ionicons
                                    name="person"
                                    size={70}
                                    color="#bbb"
                                />
                            </View>
                        )}

                        <Text style={styles.userName}
                            numberOfLines={2}>
                            {member?.name || 'Member'}
                        </Text>

                        {getPosition(member?.tag) && (
                            <View
                                style={[
                                    styles.memberBadge,
                                    {
                                        backgroundColor:
                                            getPosition(member?.tag)?.color || '#999',
                                    },
                                ]}
                            >
                                <Text style={styles.memberBadgeText}>
                                    {getPosition(member?.tag)?.name}
                                </Text>
                            </View>
                        )}

                        <View style={styles.positionBadge}>
                            <Text style={styles.positionBadgeText}>
                                {member?.role?.toUpperCase() || 'MEMBER'}
                            </Text>
                        </View>
                        <Text style={styles.bioText}>
                            {member?.instrument || 'No Instrument Assigned'}
                        </Text>
                    </View>

                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.statsContainer}
                    >
                        <View style={styles.statCard}>
                            <Ionicons
                                name="shield-checkmark-outline"
                                size={24}
                                color="#fff"
                            />

                            <Text style={styles.statLabel}>
                                Role
                            </Text>

                            <Text style={styles.statValue}>
                                {member?.role || 'Member'}
                            </Text>
                        </View>

                        <View style={styles.statCard}>
                            <Ionicons
                                name="calendar-outline"
                                size={24}
                                color="#fff"
                            />

                            <Text style={styles.statLabel}>
                                Member Since
                            </Text>

                            <Text style={styles.statValue}>
                                {member?.joining_year || '--'}
                            </Text>
                        </View>

                        <View style={styles.statCard}>
                            <Ionicons
                                name="musical-notes-outline"
                                size={24}
                                color="#fff"
                            />

                            <Text style={styles.statLabel}>
                                Instrument
                            </Text>

                            <Text style={styles.statValue}>
                                {member?.instrument || 'Not Set'}
                            </Text>
                        </View>

                        <View style={styles.statCard}>
                            <Ionicons
                                name="happy-outline"
                                size={24}
                                color="#fff"
                            />

                            <Text style={styles.statLabel}>
                                Age
                            </Text>

                            <Text style={styles.statValue}>
                                {member?.age || '--'}
                            </Text>
                        </View>
                    </ScrollView>
                </LinearGradient>

                {/* PERSONAL INFO */}
                <View style={styles.mainContent}>
                    {member?.user_id && (currentUser?.user_id === member.user_id || currentUser?.role === 'admin' || currentUser?.permissions?.members) && (
                        <IdentityCardLink own={currentUser?.user_id === member.user_id} onPress={() => router.push({ pathname: '/identity-card', params: { user_id: member.user_id } } as unknown as Href)} />
                    )}
                    {member?.role === "member" && member?.user_id && <AchievementCard memberId={member.user_id} />}
                    <View style={styles.card}>
                        <Text style={styles.sectionTitle}>
                            Personal Information
                        </Text>

                        {canViewIts && (
                            <InfoField icon="card-outline" label="ITS Number" value={member?.its_no} />
                        )}
                        {canViewContacts && (
                            <>
                                <InfoField
                                    icon="mail-outline"
                                    label="Email"
                                    value={member?.email_id}
                                />

                                <InfoField
                                    icon="call-outline"
                                    label="Phone"
                                    value={member?.phone}
                                />

                                <InfoField
                                    icon="people-outline"
                                    label="Parent Contact"
                                    value={member?.parent_contact}
                                />

                                <InfoField
                                    icon="location-outline"
                                    label="Full Address"
                                    value={member?.full_address}
                                />
                            </>
                        )}

                        <InfoField
                            icon="person-outline"
                            label="Name"
                            value={member?.name}
                        />

                        {canViewContacts && (
                            <>
                                <InfoField icon="calendar-outline" label="Age" value={member?.age} />
                                <InfoField icon="gift-outline" label="Birth Date" value={member?.birth_date} />
                            </>
                        )}

                        <InfoField
                            icon="musical-notes-outline"
                            label="Instrument"
                            value={member?.instrument}
                        />

                        <InfoField
                            icon="time-outline"
                            label="Joining Year"
                            value={member?.joining_year}
                        />

                        <InfoField
                            icon="ribbon-outline"
                            label="Badge"
                            value={member?.badge || 'No badge'}
                        />
                    </View>

                    {/* ATTENDANCE */}

                    <View style={styles.card}>
                        <View style={styles.sectionHeader}>
                            <Text style={styles.sectionTitle}>
                                Attendance
                            </Text>

                            <Text style={styles.monthText}>
                                All-time records
                            </Text>
                        </View>

                        <View style={styles.attendanceRow}>
                            <View style={styles.attendanceCircleGreen}>
                                <Text style={styles.attendancePercent} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
                                    {typeof attendance?.practice?.percentage === "number" ? `${attendance.practice.percentage}%` : "—"}
                                </Text>
                            </View>

                            <View>
                                <Text style={styles.attendanceTitle}>
                                    Practices
                                </Text>

                                <Text style={styles.attendanceSub}>
                                    {attendance?.practice?.present ?? '—'} Present / {attendance?.practice?.total ?? '—'} Total
                                </Text>
                            </View>
                        </View>

                        <View style={styles.attendanceRow}>
                            <View style={styles.attendanceCircleOrange}>
                                <Text style={styles.attendancePercent} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
                                    {typeof attendance?.khidmat?.percentage === "number" ? `${attendance.khidmat.percentage}%` : "—"}
                                </Text>
                            </View>

                            <View>
                                <Text style={styles.attendanceTitle}>
                                    Khidmat
                                </Text>

                                <Text style={styles.attendanceSub}>
                                    {attendance?.khidmat?.present ?? '—'} Present / {attendance?.khidmat?.total ?? '—'} Total
                                </Text>
                            </View>
                        </View>
                        <View style={styles.attendanceRow}>
                            <View style={styles.attendanceCirclePurple}>
                                <Text style={styles.attendancePercent} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
                                    {typeof attendance?.duties?.percentage === "number" ? `${attendance.duties.percentage}%` : "—"}
                                </Text>
                            </View>

                            <View>
                                <Text style={styles.attendanceTitle}>
                                    Duties
                                </Text>

                                <Text style={styles.attendanceSub}>
                                    {attendance?.duties?.present ?? '—'} Present / {attendance?.duties?.total ?? '—'} Total
                                </Text>
                            </View>
                        </View>

                    </View>

                    {canViewFees && memberFees && (
                        <View style={styles.card}>
                            <Text style={styles.sectionTitle}>Fee Records</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                                <View style={{ flex: 1, minWidth: 110, padding: 12, borderRadius: 12, backgroundColor: theme.successBackground }}>
                                    <Text style={{ color: theme.success, fontWeight: '700' }}>Paid</Text>
                                    <Text style={{ color: theme.title, fontSize: 18, fontWeight: '800', marginTop: 5 }}>₹{Number(memberFees.total_paid || 0).toLocaleString('en-IN')}</Text>
                                </View>
                                <View style={{ flex: 1, minWidth: 110, padding: 12, borderRadius: 12, backgroundColor: theme.warningBackground }}>
                                    <Text style={{ color: theme.warning, fontWeight: '700' }}>Due</Text>
                                    <Text style={{ color: theme.title, fontSize: 18, fontWeight: '800', marginTop: 5 }}>₹{Number(memberFees.total_due || 0).toLocaleString('en-IN')}</Text>
                                </View>
                            </View>
                            {memberFees.records.length === 0 ? (
                                <Text style={{ color: theme.subtitle }}>No fee records.</Text>
                            ) : memberFees.records.slice(0, feeLimit).map(fee => (
                                <View key={fee.fee_id} style={{ borderTopWidth: 1, borderColor: theme.border, paddingVertical: 12 }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                        <Text style={{ color: theme.title, fontWeight: '700', flex: 1 }}>{fee.month}</Text>
                                        <Text style={{ color: theme.title, fontWeight: '700' }}>₹{Number(fee.amount).toLocaleString('en-IN')}</Text>
                                    </View>
                                    <Text style={{ color: fee.status === 'paid' ? theme.success : theme.warning, marginTop: 4 }}>{fee.status === 'paid' ? 'Paid' : fee.status === 'due' ? 'Due' : fee.status}{fee.paid_date ? ' · ' + fee.paid_date : ''}</Text>
                                </View>
                            ))}
                            {memberFees.records.length > feeLimit && (
                                <TouchableOpacity accessibilityRole="button" onPress={() => setFeeLimit(v => v + 12)} style={{ padding: 14, alignItems: 'center' }}>
                                    <Text style={{ color: theme.accent, fontWeight: '700' }}>Show more fee records</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}

                    {/* PERMISSIONS */}

                    <View style={styles.card}>
                        <Text style={styles.sectionTitle}>
                            Organization Roles
                        </Text>

                        <ScrollView
                            horizontal
                            contentContainerStyle={{ paddingVertical: 4, paddingHorizontal: 2 }}
                            showsHorizontalScrollIndicator={false}
                        >

                            {member?.permissions?.attendance && (
                                <View style={styles.badgeCard}>
                                    <View style={styles.badgeIcon}>
                                        <Ionicons
                                            name="calendar"
                                            size={28}
                                            color="#31C7B7"
                                        />
                                    </View>

                                    <Text style={styles.badgeText}>
                                        Attendance Team
                                    </Text>
                                </View>
                            )}

                            {member?.permissions?.members && (
                                <View style={styles.badgeCard}>
                                    <View style={styles.badgeIcon}>
                                        <Ionicons
                                            name="people"
                                            size={28}
                                            color="#6C4DFF"
                                        />
                                    </View>

                                    <Text style={styles.badgeText}>
                                        Member Manager
                                    </Text>
                                </View>
                            )}

                            {member?.permissions?.fees && (
                                <View style={styles.badgeCard}>
                                    <View style={styles.badgeIcon}>
                                        <Ionicons
                                            name="cash"
                                            size={28}
                                            color="#31C978"
                                        />
                                    </View>

                                    <Text style={styles.badgeText}>
                                        Fees Team
                                    </Text>
                                </View>
                            )}

                            {member?.permissions?.inventory && (
                                <View style={styles.badgeCard}>
                                    <View style={styles.badgeIcon}>
                                        <Ionicons
                                            name="cube"
                                            size={28}
                                            color="#FF8A34"
                                        />
                                    </View>

                                    <Text style={styles.badgeText}>
                                        Inventory Team
                                    </Text>
                                </View>
                            )}

                            {member?.permissions?.uniforms && (
                                <View style={styles.badgeCard}>
                                    <View style={styles.badgeIcon}>
                                        <Ionicons
                                            name="shirt"
                                            size={28}
                                            color="#FF5DA2"
                                        />
                                    </View>

                                    <Text style={styles.badgeText}>
                                        Uniform Team
                                    </Text>
                                </View>
                            )}

                            {!member?.permissions?.attendance &&
                                !member?.permissions?.members &&
                                !member?.permissions?.fees &&
                                !member?.permissions?.inventory &&
                                !member?.permissions?.uniforms && (
                                    <Text
                                        style={{
                                            color: theme.subtitle,
                                            fontSize: 16,
                                            paddingVertical: 10,
                                        }}
                                    >
                                        No organization roles assigned
                                    </Text>
                                )}
                        </ScrollView>
                    </View>
                    {/* BADGES */}

                    <View style={styles.card}>
                        <Text style={styles.sectionTitle}>
                            Badges
                        </Text>

                        <ScrollView horizontal contentContainerStyle={{ paddingVertical: 4, paddingHorizontal: 2 }} showsHorizontalScrollIndicator={false}>
                            {badges.map((badge) => (
                                <BadgeCard key={badge.id} title={String(badge.title)} icon={badge.icon} type={badge.type} color={badge.color} />
                            ))}
                        </ScrollView>
                    </View>

                    {/* FAVORITES */}

                    <View style={styles.card}>
                        <Text style={styles.sectionTitle}>
                            Favorites
                        </Text>

                        <ScrollView horizontal contentContainerStyle={{ paddingVertical: 4, paddingHorizontal: 2 }} showsHorizontalScrollIndicator={false}>
                            {favourites.map((item) => (
                                <FavouriteItem key={item.id} title={String(item.title)} icon={item.icon} type={item.type} color={item.color} />
                            ))}

                        </ScrollView>
                    </View>
                    {currentUser?.role === 'admin' &&
                        member?.role !== 'admin' &&
                        member?.user_id !== currentUser?.user_id && (
                            <View style={styles.card}>
                                {!!deleteError && <Text style={{ color: theme.danger, marginBottom: 12 }}>{deleteError}</Text>}
                                {!confirmDelete ? (
                                    <TouchableOpacity accessibilityRole="button" disabled={deleteBusy} style={styles.deleteButton} onPress={() => { setConfirmDelete(true); setDeleteError(''); }}>
                                        <Ionicons name="warning-outline" size={22} color="#fff" />
                                        <Text style={styles.deleteButtonText}>Delete Member</Text>
                                    </TouchableOpacity>
                                ) : (
                                    <>
                                        <Text style={{ color: theme.danger, fontSize: 16, fontWeight: '700' }}>Permanently delete {member.name}?</Text>
                                        <Text style={{ color: theme.subtitle, marginVertical: 12 }}>This removes the account, attendance and member uniform records. Historical fees are retained.</Text>
                                        <TouchableOpacity accessibilityRole="button" disabled={deleteBusy} onPress={() => setConfirmDelete(false)} style={{ padding: 14, alignItems: 'center' }}>
                                            <Text style={{ color: theme.accent, fontWeight: '700' }}>Cancel</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity accessibilityRole="button" disabled={deleteBusy} style={[styles.deleteButton, { opacity: deleteBusy ? 0.6 : 1 }]} onPress={() => void handleDeleteMember()}>
                                            <Text style={styles.deleteButtonText}>{deleteBusy ? 'Deleting…' : 'Confirm Delete'}</Text>
                                        </TouchableOpacity>
                                    </>
                                )}
                            </View>
                        )}
                </View>
            </ScrollView >
        </View>
    );
}

const makeStyles = (theme: AppTheme, darkMode: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: theme.background,
    },

    loaderContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },

    header: {
        paddingTop: 70,
        paddingBottom: 40,
        paddingHorizontal: 20,
        borderBottomLeftRadius: 30,
        borderBottomRightRadius: 30,
    },

    backButton: {
        width: 56,
        height: 56,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.12)',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 20,
    },

    profileSection: {
        alignItems: 'center',
    },

    profileImage: {
        width: 130,
        height: 130,
        borderRadius: 65,
        borderWidth: 4,
        borderColor: '#fff',
    },

    placeholderImage: {
        width: 130,
        height: 130,
        borderRadius: 65,
        backgroundColor: theme.card,
        justifyContent: 'center',
        alignItems: 'center',
    },

    userName: {
        color: '#fff',
        fontSize: rf(20),
        lineHeight: rf(28),
        fontWeight: '800',
        textAlign: 'center',
        paddingHorizontal: 20,
    },
    positionBadge: {
        alignSelf: 'center',
        marginTop: 6,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
    },

    positionBadgeText: {
        color: '#fff',
        fontSize: rf(11),
        fontWeight: '700',
    },

    memberBadge: {
        marginTop: 10,
        backgroundColor: '#45d0c1',
        paddingHorizontal: 20,
        paddingVertical: 8,
        borderRadius: 30,
    },

    memberBadgeText: {
        color: '#fff',
        fontWeight: '700',
        fontSize: 14,
    },

    bioText: {
        marginTop: 14,
        color: '#eee',
        fontSize: 15,
        textAlign: 'center',
        lineHeight: 22,
        paddingHorizontal: 30,
    },

    statsContainer: {
        marginTop: 28,
        paddingRight: 20,
    },

    statCard: {
        width: 130,
        backgroundColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        borderRadius: 22,
        padding: 18,
        marginRight: 14,
        alignItems: 'center',
    },

    statLabel: {
        color: '#ddd',
        fontSize: 12,
        marginTop: 10,
        textAlign: 'center',
    },

    statValue: {
        color: '#fff',
        fontSize: 16,
        fontWeight: '700',
        marginTop: 8,
        textAlign: 'center',
    },

    mainContent: {
        marginTop: -28,
        paddingHorizontal: 16,
    },

    card: {
        backgroundColor: theme.card,
        borderRadius: 28,
        padding: 18,
        marginBottom: 18,

        borderWidth: 1,
        borderColor: theme.border,

        shadowColor: '#000',
        shadowOffset: {
            width: 0,
            height: 4,
        },
        shadowOpacity: darkMode ? 0 : 0.08,
        shadowRadius: 10,
        elevation: darkMode ? 0 : 4,
    },

    sectionTitle: {
        fontSize: rf(20),
        fontWeight: '700',
        color: theme.title,
        marginBottom: 20,
    },

    infoItem: {
        flexDirection: 'row',
        marginBottom: 20,
    },

    infoIconWrap: {
        width: 42,
        height: 42,
        borderRadius: 14,
        backgroundColor: theme.iconBackground,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 14,
    },

    infoLabel: {
        color: theme.subtitle,
        fontSize: 14,
        marginBottom: 5,
    },

    infoValue: {
        color: theme.title,
        fontSize: 18,
        fontWeight: '600',
    },

    sectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 18,
    },

    monthText: {
        color: theme.subtitle,
        fontWeight: '700',
    },

    attendanceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 22,
    },

    attendanceCirclePurple: {
        width: 74,
        height: 74,
        borderRadius: 37,
        borderWidth: 6,
        borderColor: '#5B4FCE',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 18,
    },

    attendanceCircleGreen: {
        width: 74,
        height: 74,
        borderRadius: 37,
        borderWidth: 6,
        borderColor: '#31c7b7',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 18,
    },

    attendanceCircleOrange: {
        width: 74,
        height: 74,
        borderRadius: 37,
        borderWidth: 6,
        borderColor: '#ff8a34',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 18,
    },

    attendancePercent: {
        fontWeight: '700',
        fontSize: 15,
        width: '100%',
        textAlign: 'center',
        color: theme.title,
    },

    attendanceTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: theme.title,
    },

    attendanceSub: {
        color: theme.subtitle,
        marginTop: 5,
        flexShrink: 1,
    },

    permissionRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 18,
    },

    permissionText: {
        fontSize: 17,
        fontWeight: '600',
        color: theme.title,
    },

    badgeCard: {
        width: 100,
        alignItems: 'center',
        marginRight: 8,
    },

    badgeIcon: {
        width: 60,
        height: 60,
        borderRadius: 18,
        backgroundColor: theme.surface,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 12,
    },

    badgeText: {
        width: '100%',
        textAlign: 'center',
        fontWeight: '600',
        color: theme.title,
        fontSize: rf(11),
    },

    favoriteItem: {
        alignItems: 'center',
        marginRight: 20,
    },

    favoriteCircle: {
        width: 74,
        height: 74,
        borderRadius: 37,
        backgroundColor: theme.iconBackground,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 10,
    },

    favoriteText: {
        fontSize: 14,
        color: theme.title,
        fontWeight: '600',
    },
    deleteButton: {
        backgroundColor: '#E53935',

        marginHorizontal: 16,
        marginTop: 8,
        marginBottom: 30,

        height: 62,

        borderRadius: 20,

        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',

        shadowColor: '#E53935',
        shadowOpacity: darkMode ? 0 : 0.25,
        shadowRadius: 10,
        elevation: darkMode ? 0 : 6,
    },

    deleteButtonText: {
        color: '#fff',
        fontWeight: '700',
        fontSize: rf(16),
        marginLeft: wp(2),
    },
});