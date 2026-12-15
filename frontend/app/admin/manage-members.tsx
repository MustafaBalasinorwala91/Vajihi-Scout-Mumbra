import { useTheme, type AppTheme } from '../../contexts/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
  Modal,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
interface User {
  user_id: string;
  username: string;
  name: string;
  phone?: string;
  picture?: string;
  role: string;
  tag?: string;
}

export default function ManageMembersScreen() {
  const { user: currentUser } = useAuth();
  const { theme, darkMode } = useTheme();
  const styles = makeStyles(theme, darkMode);
  const insets = useSafeAreaInsets();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileModalVisible, setProfileModalVisible] = useState(false);
  const [profileData, setProfileData] = useState<any>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const [error, setError] = useState('');
  const lock = useRef(false);
  const profileRequest = useRef(0);
  const fetchUsers = useCallback(async (signal?: AbortSignal) => {
    if (currentUser?.role !== 'admin') { setLoading(false); return; }
    setError('');
    try { const { data } = await api.get('/users', { signal }); if (!Array.isArray(data)) throw new Error(); if (!signal?.aborted) setUsers(data.filter((u: User) => u.role !== 'admin')); }
    catch { if (!signal?.aborted) setError('Unable to load members.'); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [currentUser?.role]);
  useFocusEffect(useCallback(() => { const c = new AbortController(); void fetchUsers(c.signal); return () => { c.abort(); profileRequest.current++; }; }, [fetchUsers]));
  const viewProfile = async (user: User) => {
    if (currentUser?.role !== 'admin') return;
    const request = ++profileRequest.current;
    setProfileData(null); setLoadingProfile(true); setProfileModalVisible(true);
    try { const { data } = await api.get(`/admin/user-profile/${encodeURIComponent(user.user_id)}`); if (data?.user?.user_id !== user.user_id) throw new Error(); if (request === profileRequest.current) setProfileData(data); }
    catch { if (request === profileRequest.current) Alert.alert('Error', 'Failed to load profile'); }
    finally { if (request === profileRequest.current) setLoadingProfile(false); }
  };
  const deleteUser = (user: User) => {
    if (currentUser?.role !== 'admin' || user.role === 'admin' || lock.current) return;
    Alert.alert('Delete Member', `Delete ${user.name}? Account, attendance and member uniform records are removed; historical fees are retained.`, [{ text: 'Cancel', style: 'cancel' }, {
      text: 'Delete', style: 'destructive', onPress: async () => {
        if (lock.current) return; lock.current = true;
        try { await api.delete(`/admin/delete-user/${encodeURIComponent(user.user_id)}`); Alert.alert('Success', 'Member deleted successfully'); }
        catch { Alert.alert('Error', 'Deletion could not be confirmed.'); }
        finally { await fetchUsers(); lock.current = false; }
      }
    }]);
  };
  const assignBadge = async (userId: string, badge: string) => {
    if (currentUser?.role !== 'admin' || lock.current) return; lock.current = true;
    try { await api.post('/admin/assign-badge', { user_id: userId, badge }); Alert.alert('Success', 'Badge assigned'); }
    catch { Alert.alert('Error', 'Badge assignment could not be confirmed.'); }
    finally { await fetchUsers(); lock.current = false; }
  };
  const closeProfile = () => { profileRequest.current++; setProfileModalVisible(false); setProfileData(null); };
  if (currentUser?.role !== 'admin') return <View style={styles.loadingContainer}><Text style={{ color: theme.title }}>Administrator access required.</Text></View>;
  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#5B4FCE" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerText}>Total Members: {users.length}</Text>
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}>
        {error && <TouchableOpacity onPress={() => { void fetchUsers(); }}><Text style={{ color: theme.danger, padding: 16 }}>{error} Tap to retry.</Text></TouchableOpacity>}
        {users.map((user) => (
          <View key={user.user_id} style={styles.userCard}>
            <View style={styles.userInfo}>
              {user.picture ? (
                <Image source={{ uri: user.picture }} style={styles.avatar} />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Ionicons name="person" size={24} color="#999" />
                </View>
              )}
              <View style={styles.userDetails}>
                <Text style={styles.userName}>{user.name}</Text>
                <Text style={styles.userUsername}>@{user.username}</Text>
                {user.tag && (
                  <Text style={styles.userTag}>{user.tag.replace('_', ' ').toUpperCase()}</Text>
                )}
              </View>
            </View>
            <View style={styles.actions}>
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => viewProfile(user)}
              >
                <Ionicons name="eye" size={20} color="#5B4FCE" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => {
                  Alert.alert(
                    'Assign Badge',
                    `Choose appreciation badge for ${user.name}`,
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: '🥉 Bronze', onPress: () => assignBadge(user.user_id, 'bronze') },
                      { text: '🥈 Silver', onPress: () => assignBadge(user.user_id, 'silver') },
                      { text: '🥇 Gold', onPress: () => assignBadge(user.user_id, 'gold') },
                    ]
                  );
                }}
              >
                <Ionicons name="medal" size={20} color="#FFD700" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => deleteUser(user)}
              >
                <Ionicons name="trash" size={20} color="#F44336" />
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </ScrollView>

      {/* Profile Modal */}
      <Modal visible={profileModalVisible} animationType="slide" transparent onRequestClose={closeProfile}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Member Profile</Text>
              <TouchableOpacity onPress={closeProfile}>
                <Ionicons name="close" size={28} color="#666" />
              </TouchableOpacity>
            </View>

            {loadingProfile ? (
              <View style={styles.modalLoading}>
                <ActivityIndicator size="large" color="#5B4FCE" />
              </View>
            ) : profileData ? (
              <ScrollView style={styles.modalBody}>
                {/* User Info */}
                <View style={styles.profileSection}>
                  {profileData.user.picture && (
                    <Image source={{ uri: profileData.user.picture }} style={styles.profileImage} />
                  )}
                  <Text style={styles.profileName}>{profileData.user.name}</Text>
                  <Text style={styles.profileUsername}>@{profileData.user.username}</Text>
                  {profileData.user.phone && (
                    <Text style={styles.profilePhone}>{profileData.user.phone}</Text>
                  )}
                </View>

                {/* Attendance Stats */}
                <View style={styles.statsSection}>
                  <Text style={styles.statsTitle}>Attendance</Text>
                  <View style={styles.statsRow}>
                    <View style={styles.statCard}>
                      <Text style={styles.statLabel}>Practice</Text>
                      <Text style={styles.statValue}>
                        {profileData.attendance.practice.percentage.toFixed(1)}%
                      </Text>
                      <Text style={styles.statDetail}>
                        {profileData.attendance.practice.present}/{profileData.attendance.practice.total}
                      </Text>
                    </View>
                    <View style={styles.statCard}>
                      <Text style={styles.statLabel}>Khidmat</Text>
                      <Text style={styles.statValue}>
                        {profileData.attendance.khidmat.percentage.toFixed(1)}%
                      </Text>
                      <Text style={styles.statDetail}>
                        {profileData.attendance.khidmat.present}/{profileData.attendance.khidmat.total}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Fees Stats */}
                <View style={styles.statsSection}>
                  <Text style={styles.statsTitle}>Fees</Text>
                  <View style={styles.statsRow}>
                    <View style={[styles.statCard, { backgroundColor: '#E8F5E9' }]}>
                      <Text style={styles.statLabel}>Paid</Text>
                      <Text style={[styles.statValue, { color: '#4CAF50' }]}>
                        ₹{profileData.fees.total_paid}
                      </Text>
                    </View>
                    <View style={[styles.statCard, { backgroundColor: '#FFEBEE' }]}>
                      <Text style={styles.statLabel}>Due</Text>
                      <Text style={[styles.statValue, { color: '#F44336' }]}>
                        ₹{profileData.fees.total_due}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Uniforms */}
                {profileData.uniforms.length > 0 && (
                  <View style={styles.statsSection}>
                    <Text style={styles.statsTitle}>Assigned Uniforms</Text>
                    {profileData.uniforms.map((item: any) => (
                      <View key={item.user_uniform_id} style={styles.uniformItem}>
                        <Text style={styles.uniformName}>{item.uniform.name}</Text>
                        <Text style={styles.uniformSize}>Size: {item.uniform.size}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const makeStyles = (theme: AppTheme, darkMode: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.background,
  },
  header: {
    backgroundColor: theme.card,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.divider,
  },
  headerText: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.title,
  },
  scrollView: {
    flex: 1,
  },
  userCard: {
    backgroundColor: theme.card,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 16,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: darkMode ? 0 : 0.1,
    shadowRadius: 4,
    elevation: darkMode ? 0 : 3,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },
  avatarPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: theme.iconBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userDetails: {
    marginLeft: 12,
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.title,
  },
  userUsername: {
    fontSize: 12,
    color: theme.subtitle,
    marginTop: 2,
  },
  userTag: {
    fontSize: 10,
    color: '#5B4FCE',
    marginTop: 4,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    padding: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: theme.card,
    borderRadius: 16,
    width: '90%',
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.divider,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: theme.title,
  },
  modalLoading: {
    padding: 40,
    alignItems: 'center',
  },
  modalBody: {
    padding: 16,
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: 24,
  },
  profileImage: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: 12,
  },
  profileName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: theme.title,
  },
  profileUsername: {
    fontSize: 14,
    color: theme.subtitle,
    marginTop: 4,
  },
  profilePhone: {
    fontSize: 14,
    color: theme.subtitle,
    marginTop: 4,
  },
  statsSection: {
    marginBottom: 20,
  },
  statsTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.title,
    marginBottom: 12,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: theme.background,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 12,
    color: theme.subtitle,
  },
  statValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#5B4FCE',
    marginTop: 8,
  },
  statDetail: {
    fontSize: 12,
    color: '#999',
    marginTop: 4,
  },
  uniformItem: {
    backgroundColor: theme.background,
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  uniformName: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.title,
  },
  uniformSize: {
    fontSize: 12,
    color: theme.subtitle,
    marginTop: 4,
  },
});
