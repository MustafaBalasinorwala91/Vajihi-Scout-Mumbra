import { useTheme } from '../../../contexts/ThemeContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    TextInput,
    ActivityIndicator,
    Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { LinearGradient } from 'expo-linear-gradient';
import api from '../../../services/api';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import NotificationBell from '../../../components/common/NotificationBell';
import { useAuth } from '../../../contexts/AuthContext';


interface InventoryItem {
    item_id: string;
    name: string;
    category: 'instrument' | 'other';
    available_quantity: number;
    total_quantity: number;
}

interface Member {
    user_id: string;
    name?: string;
    role?: string;
    picture?: string;
}

export default function AssignInventoryItemScreen() {
    const { darkMode } = useTheme();
    const styles = makeStyles(darkMode);

    const router = useRouter();
    const focused = useIsFocused();
    const insets = useSafeAreaInsets();
    const mutationLock = useRef(false);
    const request = useRef(0);

    const { user, hasPermission, loading: authLoading } = useAuth();

    const isAdmin = user?.role === 'admin';

    const canManageInventory =
        !!user && (isAdmin || hasPermission('inventory'));

    const { id } = useLocalSearchParams<{
        id: string;
    }>();

    const [item, setItem] = useState<InventoryItem | null>(null);
    const [members, setMembers] = useState<Member[]>([]);

    const [selectedMember, setSelectedMember] =
        useState<Member | null>(null);

    const [quantity, setQuantity] = useState('1');
    const [remarks, setRemarks] = useState('');

    const [search, setSearch] = useState('');

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const loadData = useCallback(async () => {
        if (!canManageInventory || !focused || !user?.user_id) return;
        const sequence = ++request.current;
        setError('');
        try {
            if (typeof id !== 'string' || !id) throw new Error('Inventory item ID is missing.');
            const [itemResponse, listResponse] = await Promise.all([
                api.get(`/inventory/${encodeURIComponent(id)}`),
                api.get('/attendance/members?include_picture=false'),
            ]);
            if (sequence !== request.current) return;
            if (itemResponse.data?.item_id !== id || !Array.isArray(listResponse.data)) throw new Error('Invalid inventory response.');
            setItem(itemResponse.data);
            setMembers(listResponse.data.filter((entry: Member) => entry.role !== 'admin'));
            setSelectedMember(null);
        } catch (err: unknown) {
            if (sequence !== request.current) return;
            setItem(null);
            setError(err instanceof Error ? err.message : 'Unable to load inventory data.');
        } finally {
            if (sequence === request.current) {
                setLoading(false);

            }
        }
    }, [id, canManageInventory, focused, user?.user_id]);

    useEffect(() => {
        if (focused && canManageInventory) {
            setLoading(true);
            void loadData();
        }
        return () => { request.current += 1; };
    }, [focused, canManageInventory, loadData]);

    const filteredMembers = useMemo(() => {
        const text = search
            .trim()
            .toLowerCase();

        if (!text) {
            return members;
        }

        return members.filter((member) =>
            (member.name || '')
                .toLowerCase()
                .includes(text)
        );
    }, [members, search]);

    const numericQuantity = /^\d+$/.test(quantity.trim()) && Number.isSafeInteger(Number(quantity)) ? Number(quantity) : 0;

    const handleAssign = async () => {
        if (!canManageInventory) {
            Alert.alert(
                'Permission Required',
                'You do not have permission to assign inventory items.'
            );
            return;
        }

        if (!item) {
            return;
        }

        if (!selectedMember || !members.some(member => member.user_id === selectedMember.user_id)) {
            Alert.alert(
                'Select Member',
                'Please select a member before assigning this item.'
            );
            return;
        }

        if (!Number.isSafeInteger(numericQuantity) || numericQuantity < 1) {
            Alert.alert(
                'Invalid Quantity',
                'Enter a positive whole-number quantity.'
            );
            return;
        }

        if (
            numericQuantity >
            item.available_quantity
        ) {
            Alert.alert(
                'Insufficient Stock',
                `Only ${item.available_quantity} item${item.available_quantity !== 1
                    ? 's'
                    : ''
                } available.`
            );
            return;
        }

        if (mutationLock.current || !focused) return;
        mutationLock.current = true;
        let succeeded = false;
        try {
            setSubmitting(true);
            await api.post(`/inventory/${encodeURIComponent(item.item_id)}/assign`, {
                user_id: selectedMember.user_id,
                quantity: numericQuantity,
                assigned_date: new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10),
                remarks: remarks.trim() || null,
            });
            succeeded = true;

            Alert.alert(
                'Assignment Successful',
                `${item.name} has been assigned to ${selectedMember.name ||
                'the selected member'
                }.`,
                [
                    {
                        text: 'OK',
                        onPress: () =>
                            router.back(),
                    },
                ]
            );
        } catch (err: any) {
            console.error(
                'Assign inventory error:',
                err
            );

            Alert.alert(
                'Unable to Assign',
                err?.message ||
                'Failed to assign inventory item. Verify assignment history before retrying.'
            );
        } finally {
            if (!succeeded) {
                await loadData();
                mutationLock.current = false;
                setSubmitting(false);
            }
        }
    };

    if (!authLoading && !canManageInventory) {
        return (
            <View style={styles.centerContainer}>
                {focused && <StatusBar style={darkMode ? 'light' : 'dark'} />}
                <MaterialCommunityIcons
                    name="lock-outline"
                    size={54}
                    color={(darkMode ? '#B5A8FF' : "#6C4DFF")}
                />

                <Text style={styles.errorTitle}>
                    Permission Required
                </Text>

                <Text style={styles.errorText}>
                    You do not have permission to assign inventory items.
                </Text>

                <TouchableOpacity
                    style={styles.retryButton}
                    onPress={() => router.back()}
                >
                    <Text style={styles.retryButtonText}>
                        Go Back
                    </Text>
                </TouchableOpacity>
            </View>
        );
    }

    if (authLoading || loading) {
        return (
            <View style={styles.centerContainer}>
                {focused && <StatusBar style={darkMode ? 'light' : 'dark'} />}
                <ActivityIndicator
                    size="large"
                    color={(darkMode ? '#B5A8FF' : "#6C4DFF")}
                />

                <Text style={styles.loadingText}>
                    Loading assignment...
                </Text>
            </View>
        );
    }

    if (error || !item) {
        return (
            <View style={styles.centerContainer}>
                {focused && <StatusBar style={darkMode ? 'light' : 'dark'} />}
                <MaterialCommunityIcons
                    name="alert-circle-outline"
                    size={52}
                    color="#E05A5A"
                />

                <Text style={styles.errorTitle}>
                    Unable to load
                </Text>

                <Text style={styles.errorText}>
                    {error ||
                        'Inventory item not found.'}
                </Text>

                <TouchableOpacity
                    style={styles.retryButton}
                    onPress={loadData}
                >
                    <Text style={styles.retryButtonText}>
                        Retry
                    </Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {focused && <StatusBar style="light" />}
            {/* Header */}
            <LinearGradient
                colors={[
                    '#6C4DFF',
                    '#8B6FFF',
                ]}
                style={[styles.header, { paddingTop: insets.top + 12 }]}
            >
                <View style={styles.headerRow}>
                    <TouchableOpacity
                        style={styles.backButton}
                        onPress={() =>
                            router.back()
                        }
                    >
                        <Ionicons
                            name="arrow-back"
                            size={23}
                            color="#fff"
                        />
                    </TouchableOpacity>

                    <View
                        style={
                            styles.headerTitleContainer
                        }
                    >
                        <Text
                            style={
                                styles.headerTitle
                            }
                        >
                            Assign Item
                        </Text>

                        <Text
                            style={
                                styles.headerSubtitle
                            }
                        >
                            Assign inventory to a member
                        </Text>
                    </View>

                    <NotificationBell />
                </View>
            </LinearGradient>

            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={
                    styles.content
                }
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                {/* Item */}
                <View style={styles.itemCard}>
                    <View
                        style={
                            styles.itemIconContainer
                        }
                    >
                        <MaterialCommunityIcons
                            name={
                                item.category ===
                                    'instrument'
                                    ? 'music-box-multiple'
                                    : 'package-variant-closed'
                            }
                            size={30}
                            color={(darkMode ? '#B5A8FF' : "#6C4DFF")}
                        />
                    </View>

                    <View
                        style={
                            styles.itemInfo
                        }
                    >
                        <Text
                            style={
                                styles.itemName
                            }
                            numberOfLines={2}
                        >
                            {item.name}
                        </Text>

                        <Text
                            style={
                                styles.itemCategory
                            }
                        >
                            {item.category ===
                                'instrument'
                                ? 'Instrument'
                                : 'Other'}
                        </Text>
                    </View>
                </View>

                {/* Stock */}
                <View
                    style={
                        styles.stockCard
                    }
                >
                    <View>
                        <Text
                            style={
                                styles.stockLabel
                            }
                        >
                            Available Stock
                        </Text>

                        <Text
                            style={
                                styles.stockValue
                            }
                        >
                            {
                                item.available_quantity
                            }
                        </Text>
                    </View>

                    <View
                        style={
                            styles.stockIcon
                        }
                    >
                        <Ionicons
                            name="cube-outline"
                            size={24}
                            color="#22A06B"
                        />
                    </View>
                </View>

                {/* Member */}
                <View
                    style={
                        styles.section
                    }
                >
                    <Text
                        style={
                            styles.sectionTitle
                        }
                    >
                        Select Member
                    </Text>

                    <View
                        style={
                            styles.searchContainer
                        }
                    >
                        <Ionicons
                            name="search-outline"
                            size={20}
                            color={(darkMode ? '#B8B8C7' : "#888")}
                        />

                        <TextInput
                            value={search}
                            onChangeText={
                                setSearch
                            }
                            placeholder="Search member..."
                            placeholderTextColor={(darkMode ? '#A5A5B8' : "#999")}
                            style={
                                styles.searchInput
                            }
                        />

                        {search.length >
                            0 && (
                                <TouchableOpacity
                                    onPress={() =>
                                        setSearch('')
                                    }
                                >
                                    <Ionicons
                                        name="close-circle"
                                        size={19}
                                        color={(darkMode ? '#B8B8C7' : "#aaa")}
                                    />
                                </TouchableOpacity>
                            )}
                    </View>

                    <View
                        style={
                            styles.membersCard
                        }
                    >
                        {filteredMembers.length ===
                            0 ? (
                            <View
                                style={
                                    styles.emptyMembers
                                }
                            >
                                <Ionicons
                                    name="people-outline"
                                    size={34}
                                    color={(darkMode ? '#B8B8C7' : "#aaa")}
                                />

                                <Text
                                    style={
                                        styles.emptyText
                                    }
                                >
                                    No members found
                                </Text>
                            </View>
                        ) : (
                            filteredMembers.map(
                                (member) => {
                                    const selected =
                                        selectedMember?.user_id ===
                                        member.user_id;

                                    return (
                                        <TouchableOpacity
                                            key={
                                                member.user_id
                                            }
                                            activeOpacity={
                                                0.8
                                            }
                                            style={[
                                                styles.memberRow,
                                                selected &&
                                                styles.memberRowSelected,
                                            ]}
                                            onPress={() =>
                                                setSelectedMember(
                                                    member
                                                )
                                            }
                                        >
                                            <View
                                                style={
                                                    styles.memberAvatar
                                                }
                                            >
                                                <Text
                                                    style={
                                                        styles.memberAvatarText
                                                    }
                                                >
                                                    {(
                                                        member.name ||
                                                        '?'
                                                    )
                                                        .trim()
                                                        .charAt(
                                                            0
                                                        )
                                                        .toUpperCase()}
                                                </Text>
                                            </View>

                                            <View
                                                style={
                                                    styles.memberInfo
                                                }
                                            >
                                                <Text
                                                    style={
                                                        styles.memberName
                                                    }
                                                >
                                                    {member.name ||
                                                        'Unnamed Member'}
                                                </Text>

                                                <Text
                                                    style={
                                                        styles.memberRole
                                                    }
                                                >
                                                    {member.role ||
                                                        'Member'}
                                                </Text>
                                            </View>

                                            <View
                                                style={[
                                                    styles.radio,
                                                    selected &&
                                                    styles.radioSelected,
                                                ]}
                                            >
                                                {selected && (
                                                    <View
                                                        style={
                                                            styles.radioInner
                                                        }
                                                    />
                                                )}
                                            </View>
                                        </TouchableOpacity>
                                    );
                                }
                            )
                        )}
                    </View>
                </View>

                {/* Quantity */}
                <View
                    style={
                        styles.section
                    }
                >
                    <Text
                        style={
                            styles.sectionTitle
                        }
                    >
                        Quantity
                    </Text>

                    <View
                        style={
                            styles.quantityCard
                        }
                    >
                        <TouchableOpacity
                            style={
                                styles.quantityButton
                            }
                            onPress={() =>
                                setQuantity(
                                    String(
                                        Math.max(
                                            1,
                                            numericQuantity -
                                            1
                                        )
                                    )
                                )
                            }
                        >
                            <Ionicons
                                name="remove"
                                size={22}
                                color={(darkMode ? '#B5A8FF' : "#6C4DFF")}
                            />
                        </TouchableOpacity>

                        <TextInput
                            value={quantity}
                            onChangeText={(value) =>
                                setQuantity(value)
                            }
                            keyboardType="number-pad"
                            style={
                                styles.quantityInput
                            }
                            textAlign="center"
                        />

                        <TouchableOpacity
                            style={
                                styles.quantityButton
                            }
                            onPress={() =>
                                setQuantity(
                                    String(
                                        Math.min(
                                            item.available_quantity,
                                            numericQuantity +
                                            1
                                        )
                                    )
                                )
                            }
                        >
                            <Ionicons
                                name="add"
                                size={22}
                                color={(darkMode ? '#B5A8FF' : "#6C4DFF")}
                            />
                        </TouchableOpacity>
                    </View>

                    <Text
                        style={
                            styles.helperText
                        }
                    >
                        Maximum available:{' '}
                        {
                            item.available_quantity
                        }
                    </Text>
                </View>

                {/* Remarks */}
                <View
                    style={
                        styles.section
                    }
                >
                    <Text
                        style={
                            styles.sectionTitle
                        }
                    >
                        Remarks
                        <Text
                            style={
                                styles.optionalText
                            }
                        >
                            {' '}
                            (Optional)
                        </Text>
                    </Text>

                    <TextInput
                        value={remarks}
                        onChangeText={
                            setRemarks
                        }
                        placeholder="Add any notes about this assignment..."
                        placeholderTextColor={(darkMode ? '#A5A5B8' : "#999")}
                        multiline
                        numberOfLines={4}
                        textAlignVertical="top"
                        style={
                            styles.remarksInput
                        }
                    />
                </View>

                {/* Summary */}
                {selectedMember && (
                    <View
                        style={
                            styles.summaryCard
                        }
                    >
                        <View
                            style={
                                styles.summaryIcon
                            }
                        >
                            <Ionicons
                                name="checkmark-circle"
                                size={24}
                                color="#22A06B"
                            />
                        </View>

                        <View
                            style={
                                styles.summaryContent
                            }
                        >
                            <Text
                                style={
                                    styles.summaryTitle
                                }
                            >
                                Ready to Assign
                            </Text>

                            <Text
                                style={
                                    styles.summaryText
                                }
                            >
                                {numericQuantity}{' '}
                                {item.name}{' '}
                                to{' '}
                                {
                                    selectedMember.name
                                }
                            </Text>
                        </View>
                    </View>
                )}

                {/* Submit */}
                <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={submitting}
                    style={[
                        styles.assignButton,
                        submitting &&
                        styles.assignButtonDisabled,
                    ]}
                    onPress={
                        handleAssign
                    }
                >
                    {submitting ? (
                        <ActivityIndicator
                            size="small"
                            color="#fff"
                        />
                    ) : (
                        <>
                            <Ionicons
                                name="person-add-outline"
                                size={21}
                                color="#fff"
                            />

                            <Text
                                style={
                                    styles.assignButtonText
                                }
                            >
                                Assign Item
                            </Text>
                        </>
                    )}
                </TouchableOpacity>

                <View
                    style={
                        styles.bottomSpacing
                    }
                />
            </ScrollView>
        </View>
    );
}

const makeStyles = (darkMode: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: (darkMode ? '#101018' : '#F7F7FB'),
    },

    header: {
        paddingTop: 52,
        paddingBottom: 18,
        paddingHorizontal: 18,
    },

    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },

    backButton: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor:
            'rgba(255,255,255,0.18)',
        alignItems: 'center',
        justifyContent: 'center',
    },

    headerTitleContainer: {
        flex: 1,
        marginHorizontal: 12,
    },

    headerTitle: {
        color: '#fff',
        fontSize: 20,
        fontWeight: '800',
    },

    headerSubtitle: {
        color: 'rgba(255,255,255,0.78)',
        fontSize: 12,
        marginTop: 2,
    },

    scrollView: {
        flex: 1,
    },

    content: {
        padding: 16,
    },

    itemCard: {
        backgroundColor: (darkMode ? '#1B1B27' : '#fff'),
        borderRadius: 17,
        padding: 15,
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
        elevation: darkMode ? 0 : 2,
    },

    itemIconContainer: {
        width: 55,
        height: 55,
        borderRadius: 15,
        backgroundColor: (darkMode ? '#292440' : '#F0EDFF'),
        alignItems: 'center',
        justifyContent: 'center',
    },

    itemInfo: {
        flex: 1,
        marginLeft: 12,
    },

    itemName: {
        fontSize: 17,
        fontWeight: '800',
        color: (darkMode ? '#FFFFFF' : '#222'),
    },

    itemCategory: {
        fontSize: 12,
        color: (darkMode ? '#B8B8C7' : '#777'),
        marginTop: 4,
    },

    stockCard: {
        backgroundColor: (darkMode ? '#16382B' : '#EAF9F0'),
        borderRadius: 16,
        padding: 16,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 22,
    },

    stockLabel: {
        fontSize: 12,
        color: (darkMode ? '#86EFAC' : '#4D7861'),
        fontWeight: '600',
    },

    stockValue: {
        fontSize: 27,
        color: (darkMode ? '#86EFAC' : '#18864B'),
        fontWeight: '900',
        marginTop: 2,
    },

    stockIcon: {
        width: 48,
        height: 48,
        borderRadius: 14,
        backgroundColor: (darkMode ? '#1B1B27' : '#fff'),
        alignItems: 'center',
        justifyContent: 'center',
    },

    section: {
        marginBottom: 21,
    },

    sectionTitle: {
        fontSize: 16,
        fontWeight: '800',
        color: (darkMode ? '#FFFFFF' : '#222'),
        marginBottom: 10,
    },

    optionalText: {
        color: (darkMode ? '#B8B8C7' : '#999'),
        fontSize: 12,
        fontWeight: '500',
    },

    searchContainer: {
        height: 50,
        backgroundColor: (darkMode ? '#1B1B27' : '#fff'),
        borderRadius: 14,
        paddingHorizontal: 14,
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 10,
    },

    searchInput: {
        flex: 1,
        marginHorizontal: 9,
        fontSize: 14,
        color: (darkMode ? '#FFFFFF' : '#222'),
    },

    membersCard: {
        backgroundColor: (darkMode ? '#1B1B27' : '#fff'),
        borderRadius: 16,
        overflow: 'hidden',
    },

    memberRow: {
        minHeight: 68,
        paddingHorizontal: 13,
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: (darkMode ? '#3A3A4A' : '#F0F0F3'),
    },

    memberRowSelected: {
        backgroundColor: (darkMode ? '#292440' : '#F5F2FF'),
    },

    memberAvatar: {
        width: 43,
        height: 43,
        borderRadius: 22,
        backgroundColor: (darkMode ? '#292440' : '#EAE5FF'),
        alignItems: 'center',
        justifyContent: 'center',
    },

    memberAvatarText: {
        color: (darkMode ? '#B5A8FF' : '#6C4DFF'),
        fontSize: 16,
        fontWeight: '800',
    },

    memberInfo: {
        flex: 1,
        marginLeft: 11,
    },

    memberName: {
        fontSize: 14,
        color: (darkMode ? '#FFFFFF' : '#222'),
        fontWeight: '700',
    },

    memberRole: {
        fontSize: 11,
        color: (darkMode ? '#B8B8C7' : '#888'),
        marginTop: 3,
    },

    radio: {
        width: 23,
        height: 23,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#C8C8D0',
        alignItems: 'center',
        justifyContent: 'center',
    },

    radioSelected: {
        borderColor: '#6C4DFF',
    },

    radioInner: {
        width: 11,
        height: 11,
        borderRadius: 6,
        backgroundColor: '#6C4DFF',
    },

    emptyMembers: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 35,
    },

    emptyText: {
        color: (darkMode ? '#B8B8C7' : '#888'),
        fontSize: 13,
        marginTop: 8,
    },

    quantityCard: {
        height: 62,
        backgroundColor: (darkMode ? '#1B1B27' : '#fff'),
        borderRadius: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },

    quantityButton: {
        width: 44,
        height: 44,
        borderRadius: 13,
        backgroundColor: (darkMode ? '#292440' : '#F0EDFF'),
        alignItems: 'center',
        justifyContent: 'center',
    },

    quantityInput: {
        width: 80,
        fontSize: 21,
        fontWeight: '800',
        color: (darkMode ? '#FFFFFF' : '#222'),
        marginHorizontal: 10,
    },

    helperText: {
        color: (darkMode ? '#B8B8C7' : '#888'),
        fontSize: 11,
        marginTop: 6,
    },

    remarksInput: {
        minHeight: 105,
        backgroundColor: (darkMode ? '#1B1B27' : '#fff'),
        borderRadius: 15,
        padding: 14,
        fontSize: 13,
        color: (darkMode ? '#FFFFFF' : '#333'),
    },

    summaryCard: {
        backgroundColor: (darkMode ? '#16382B' : '#EAF9F0'),
        borderRadius: 16,
        padding: 14,
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 14,
    },

    summaryIcon: {
        width: 43,
        height: 43,
        borderRadius: 13,
        backgroundColor: (darkMode ? '#1B1B27' : '#fff'),
        alignItems: 'center',
        justifyContent: 'center',
    },

    summaryContent: {
        flex: 1,
        marginLeft: 11,
    },

    summaryTitle: {
        color: (darkMode ? '#86EFAC' : '#18864B'),
        fontSize: 13,
        fontWeight: '800',
    },

    summaryText: {
        color: (darkMode ? '#86EFAC' : '#47705A'),
        fontSize: 12,
        marginTop: 3,
    },

    assignButton: {
        height: 54,
        borderRadius: 16,
        backgroundColor: '#6C4DFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },

    assignButtonDisabled: {
        opacity: 0.65,
    },

    assignButtonText: {
        color: '#fff',
        fontSize: 15,
        fontWeight: '800',
    },

    centerContainer: {
        flex: 1,
        backgroundColor: (darkMode ? '#101018' : '#F7F7FB'),
        alignItems: 'center',
        justifyContent: 'center',
        padding: 30,
    },

    loadingText: {
        marginTop: 12,
        color: (darkMode ? '#B8B8C7' : '#777'),
        fontSize: 14,
    },

    errorTitle: {
        fontSize: 18,
        fontWeight: '800',
        color: (darkMode ? '#FFFFFF' : '#222'),
        marginTop: 14,
    },

    errorText: {
        color: (darkMode ? '#B8B8C7' : '#777'),
        textAlign: 'center',
        marginTop: 7,
        lineHeight: 19,
    },

    retryButton: {
        marginTop: 18,
        backgroundColor: '#6C4DFF',
        paddingHorizontal: 24,
        paddingVertical: 11,
        borderRadius: 12,
    },

    retryButtonText: {
        color: '#fff',
        fontWeight: '700',
    },

    bottomSpacing: {
        height: 30,
    },
});