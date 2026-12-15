import { useTheme, type AppTheme } from '../contexts/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../services/api';
import { wp, hp } from '../utils/responsive';
import { rf } from '../utils/fonts';
import React, { useCallback, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TouchableOpacity,
    TextInput,
    Image,
    ActivityIndicator,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { useRouter, useFocusEffect } from 'expo-router';

import PermissionModal from '../components/PermissionModal';

interface PositionTag {
    tag_id: string;
    name: string;
    value: string;
    color: string;
    active: boolean;
}

interface Member {

    user_id: string;

    name: string;

    role: string;

    tag?: string;

    instrument?: string;

    picture?: string;

    permissions?: {

        attendance?: boolean;

        inventory?: boolean;

        fees?: boolean;

        uniforms?: boolean;

        members?: boolean;
    };
}

export default function ManageMembersScreen() {
    const { user } = useAuth();
    const { theme, darkMode } = useTheme();
    const styles = makeStyles(theme, darkMode);
    const insets = useSafeAreaInsets();

    const isAdmin =
        user?.role === 'admin';
    const router = useRouter();

    const [members, setMembers] =
        useState<Member[]>([]);

    const [positionTags, setPositionTags] =
        useState<PositionTag[]>([]);



    const [loading, setLoading] = useState(true);

    const [search, setSearch] = useState('');

    const [selectedMember, setSelectedMember] =
        useState<Member | null>(null);

    const [permissionVisible, setPermissionVisible] = useState(false);

    const [error, setError] = useState('');
    const [refreshing, setRefreshing] = useState(false);
    const loadMembers = useCallback(async (signal?: AbortSignal) => {
        if (!user?.user_id) return;
        setError('');
        try {
            const [membersRes, tagsRes] = await Promise.all([
                api.get('/attendance/members', { signal }), api.get('/tags', { signal }),
            ]);
            if (signal?.aborted) return;
            if (!Array.isArray(membersRes.data) || !Array.isArray(tagsRes.data)) throw new Error('Invalid response');
            setMembers(membersRes.data.filter((m: Member) => m.role !== 'admin').sort((a: Member, b: Member) => a.name.localeCompare(b.name)));
            setPositionTags(tagsRes.data);
        } catch { if (!signal?.aborted) setError('Unable to load members. Pull down to retry.'); }
        finally { if (!signal?.aborted) { setLoading(false); setRefreshing(false); } }
    }, [user?.user_id]);
    useFocusEffect(useCallback(() => {
        const controller = new AbortController();
        void loadMembers(controller.signal);
        return () => controller.abort();
    }, [loadMembers]));
    const filteredMembers = members.filter(m => m.name.toLowerCase().includes(search.trim().toLowerCase()));
    const handleSearch = setSearch;

    const openPermissions = (
        member: Member
    ) => {
        if (!isAdmin) return;
        setSelectedMember(member);

        setPermissionVisible(true);
    };

    const getPosition = (tag?: string) => {
        if (!tag) return null;

        return positionTags.find(
            (position) => position.value === tag
        );
    };

    const renderMember = ({
        item,
    }: {
        item: Member;
    }) => (
        <View style={styles.memberCard}>
            <View style={styles.leftSection}>
                {item.picture ? (
                    <Image
                        source={{ uri: item.picture }}
                        style={styles.avatar}
                    />
                ) : (
                    <View style={styles.avatarPlaceholder}>
                        <Ionicons
                            name="person"
                            size={26}
                            color="#6C4EFF"
                        />
                    </View>
                )}

                <View style={styles.memberInfo}>

                    <Text
                        style={styles.memberName}
                        numberOfLines={2}
                    >
                        {item.name}
                    </Text>

                    {getPosition(item.tag) && (
                        <View
                            style={[
                                styles.positionBadge,
                                {
                                    backgroundColor:
                                        getPosition(item.tag)?.color || '#999',
                                },
                            ]}
                        >
                            <Text style={styles.positionBadgeText}>
                                {getPosition(item.tag)?.name}
                            </Text>
                        </View>
                    )}

                    <Text
                        style={styles.memberDetails}
                        numberOfLines={2}
                    >
                        {`${item.role?.charAt(0).toUpperCase()}${item.role?.slice(1) || ''} • ${item.instrument || 'None'}`}
                    </Text>

                </View>
            </View>

            <View style={styles.actions}>

                {isAdmin && (
                    <TouchableOpacity
                        style={styles.settingsButton}
                        onPress={() => openPermissions(item)}
                    >
                        <Ionicons
                            name="settings-outline"
                            size={22}
                            color="#fff"
                        />
                    </TouchableOpacity>
                )}

                <TouchableOpacity
                    style={styles.profileButton}
                    onPress={() =>
                        router.push({
                            pathname: '/member-profile',
                            params: {
                                user_id: item.user_id,
                            },
                        })
                    }
                >
                    <Ionicons
                        name="eye-outline"
                        size={22}
                        color="#fff"
                    />
                </TouchableOpacity>
            </View>
        </View>
    );

    if (loading) {
        return (
            <View style={styles.loaderContainer}>
                <ActivityIndicator
                    size="large"
                    color="#6C4EFF"
                />
            </View>
        );
    }

    return (
        <View style={[
            styles.container,
            { backgroundColor: theme.background, paddingBottom: insets.bottom },
        ]}>

            <LinearGradient
                colors={['#2D1B69', '#6C4EFF']}
                style={[styles.header, { paddingTop: insets.top + 16 }]}
            >
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => router.back()}
                >
                    <Ionicons
                        name="arrow-back"
                        size={26}
                        color="#fff"
                    />
                </TouchableOpacity>

                <View style={{ flex: 1 }}>
                    <Text style={styles.headerTitle}>
                        Manage Members
                    </Text>

                    <Text style={styles.headerSubtitle}>
                        View & manage scout members
                    </Text>
                </View>
            </LinearGradient>

            <View style={styles.searchContainer}>
                <Ionicons
                    name="search"
                    size={24}
                    color={theme.subtitle}
                />

                <TextInput
                    placeholder="Search members..."
                    placeholderTextColor={theme.placeholder}
                    style={styles.searchInput}
                    value={search}
                    onChangeText={handleSearch}
                />
            </View>

            {error && members.length > 0 && <Text style={{ color: theme.danger, textAlign: "center" }}>{error}</Text>}
            <FlatList
                data={filteredMembers}
                keyExtractor={(item) => item.user_id}
                renderItem={renderMember}
                showsVerticalScrollIndicator={false}
                initialNumToRender={10}
                refreshing={refreshing}
                onRefresh={() => { setRefreshing(true); void loadMembers(); }}
                ListEmptyComponent={<Text style={{ color: theme.subtitle, textAlign: "center" }}>{error || "No members found"}</Text>}
                contentContainerStyle={{
                    paddingBottom: Math.max(24, insets.bottom + 16),
                }}
            />

            <PermissionModal
                visible={permissionVisible && isAdmin}
                user={selectedMember}
                onClose={() => setPermissionVisible(false)}
                onSave={() => { void loadMembers(); }}
            />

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
        paddingTop: hp(7),
        paddingBottom: hp(4),
        paddingHorizontal: wp(6),
        borderBottomLeftRadius: 40,
        borderBottomRightRadius: 40,
        flexDirection: 'row',
        alignItems: 'center',
    },

    backButton: {
        width: wp(14),
        height: wp(14),
        borderRadius: wp(4),
        backgroundColor: 'rgba(255,255,255,0.15)',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 18,
    },

    headerTitle: {
        color: '#fff',
        fontSize: rf(26),
        fontWeight: 'bold',
    },

    headerSubtitle: {
        color: 'rgba(255,255,255,0.8)',
        fontSize: rf(14),
        marginTop: 4,
    },

    searchContainer: {
        height: hp(7),
        margin: wp(6),
        paddingHorizontal: wp(5),
        backgroundColor: theme.card,
        borderRadius: 24,
        flexDirection: 'row',
        alignItems: 'center',
    },

    searchInput: {
        flex: 1,
        marginLeft: 14,
        fontSize: 16,
        color: theme.title,
    },

    memberCard: {
        backgroundColor: theme.card,
        marginHorizontal: wp(5),
        padding: 12,
        borderRadius: wp(7),
        marginBottom: 18,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',

        shadowColor: '#000',
        shadowOpacity: darkMode ? 0 : 0.05,
        shadowRadius: 6,
        shadowOffset: {
            width: 0,
            height: 3,
        },
        elevation: darkMode ? 0 : 2,
    },

    leftSection: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },

    avatar: {
        width: 52,
        height: 52,
        borderRadius: 26,
        borderWidth: 2,
        borderColor: theme.border,
    },

    avatarPlaceholder: {
        width: 52,
        height: 52,
        borderRadius: 26,
        backgroundColor: theme.iconBackground,
        justifyContent: 'center',
        alignItems: 'center',
    },

    memberInfo: {
        marginLeft: 10,
        flex: 1,
        minWidth: 0,
    },

    memberName: {
        fontSize: rf(15),
        fontWeight: '700',
        color: theme.title,
    },

    memberDetails: {
        marginTop: 4,
        fontSize: rf(12),
        color: theme.subtitle,
    },

    positionBadge: {
        alignSelf: 'flex-start',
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
    actions: {
        flexDirection: 'row',
        marginLeft: 6,
    },

    profileButton: {
        width: 44,
        height: 44,
        borderRadius: wp(3.5),
        backgroundColor: '#4CAF50',
        justifyContent: 'center',
        alignItems: 'center',
    },

    settingsButton: {
        width: 44,
        height: 44,
        borderRadius: wp(3.5),
        marginRight: 6,
        backgroundColor: '#6C4EFF',
        justifyContent: 'center',
        alignItems: 'center',
    },
});