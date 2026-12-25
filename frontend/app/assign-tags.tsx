import React, { useState, useCallback, useMemo, useRef } from 'react';

import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  Platform,
} from 'react-native';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import api from '../services/api';
import { isAxiosError } from 'axios';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';

interface User {
  user_id: string;
  email_id?: string;
  name: string;
  role: string;
  tag?: string;
}

interface Tag {
  tag_id: string;
  name: string;
  value: string;
  color: string;
  active: boolean;
}

export default function AssignTagsScreen() {
  const [users, setUsers] = useState<User[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const router = useRouter();

  const [loading, setLoading] = useState(true);

  const [modalVisible, setModalVisible] = useState(false);

  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  const [selectedTag, setSelectedTag] = useState<string>('');

  const [saving, setSaving] = useState(false);

  const { theme, darkMode } = useTheme();
  const { user: currentUser, loading: authLoading } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const styles = useMemo(() => createStyles(theme, darkMode), [theme, darkMode]);
  const request = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    request.current?.abort();
    if (!isAdmin || !currentUser?.user_id) return;
    const controller = new AbortController();
    request.current = controller;
    setRefreshing(true);
    setError('');
    try {
      const [members, positions] = await Promise.all([
        api.get<User[]>('/users', { signal: controller.signal }),
        api.get<Tag[]>('/tags', { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      if (!Array.isArray(members.data) || !Array.isArray(positions.data)) throw new Error('Invalid response');
      setUsers(members.data.filter(u => u.role !== 'admin'));
      setTags(positions.data);
    } catch {
      if (!controller.signal.aborted) setError('Unable to load members and positions. Please retry.');
    } finally {
      if (!controller.signal.aborted) { setLoading(false); setRefreshing(false); }
    }
  }, [isAdmin, currentUser?.user_id]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => request.current?.abort();
  }, [load]));

  const notify = (title: string, message: string) => {
    if (Platform.OS === 'web') window.alert(`${title}: ${message}`);
    else Alert.alert(title, message);
  };
  const handleAssignTag = async () => {
    if (!isAdmin || !selectedUser || lock.current || error || refreshing) return;
    if (selectedTag === (selectedUser.tag || '')) { setModalVisible(false); return; }
    if (selectedTag && !tags.some(t => t.value === selectedTag && t.active)) {
      notify('Unavailable', 'Select an active position.'); return;
    }
    lock.current = true;
    setSaving(true);
    try {
      if (selectedTag) await api.post('/admin/assign-tag', { user_id: selectedUser.user_id, tag: selectedTag });
      else await api.delete(`/admin/users/${encodeURIComponent(selectedUser.user_id)}/tag`);
      setModalVisible(false);
      setSelectedUser(null);
      setSelectedTag('');
      await load();
      notify('Success', selectedTag ? 'Position assigned successfully' : 'Position removed successfully');
    } catch (err) {
      setModalVisible(false);
      await load();
      const detail = isAxiosError(err) ? err.response?.data?.detail : undefined;
      notify('Unable to confirm update', typeof detail === 'string' ? detail : 'Check the refreshed member position before trying again.');
    } finally { lock.current = false; setSaving(false); }
  };

  const openTagModal = (user: User) => {
    if (!isAdmin || saving || refreshing || error) return;
    setSelectedUser(user);

    setSelectedTag(user.tag || '');

    setModalVisible(true);
  };

  // ==========================================
  // GET POSITION COLOR
  // ==========================================

  const getTagColor = (tag?: string) => {
    const tagObj = tags.find(
      (t) => t.value === tag
    );

    return tagObj?.color || '#94A3B8';
  };

  // ==========================================
  // GET POSITION NAME
  // ==========================================

  const getTagLabel = (tag?: string) => {
    const tagObj = tags.find(
      (t) => t.value === tag
    );

    return tagObj?.name || tag || 'No Position';
  };

  // ==========================================
  // LOADING
  // ==========================================

  if (!authLoading && !isAdmin) {
    return <View style={styles.loadingContainer}><Text style={styles.userName}>Administrator access required.</Text><TouchableOpacity onPress={() => router.back()}><Text style={{ color: theme.accent, padding: 16 }}>Go back</Text></TouchableOpacity></View>;
  }
  if (authLoading || loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator
          size="large"
          color={theme.accent}
        />
      </View>
    );
  }

  // ==========================================
  // MAIN SCREEN
  // ==========================================

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      {focused && <StatusBar style="light" />}
      <LinearGradient
        colors={['#32166F', '#5B3FE8']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 20 }]}
      >
        <View style={styles.headerTop}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.8}
          >
            <Ionicons
              name="arrow-back"
              size={28}
              color="#fff"
            />
          </TouchableOpacity>

          <View style={styles.headerTextContainer}>
            <Text style={styles.headerTitle}>
              Assign Positions
            </Text>

            <Text style={styles.headerSubtitle}>
              Manage member positions and responsibilities
            </Text>
          </View>
        </View>
      </LinearGradient>

      {/* Information Card */}

      <View style={styles.infoCard}>

        <Ionicons
          name="information-circle"
          size={24}
          color={theme.accent}
        />

        <Text style={styles.infoText}>
          Assign positions to members based on
          their responsibilities
        </Text>

      </View>


      {/* Members List */}

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={theme.accent} colors={[theme.primary]} />}
        showsVerticalScrollIndicator={false}
      >

        {error ? <TouchableOpacity style={styles.infoCard} onPress={load}><Text style={styles.infoText}>{error} Tap to retry.</Text></TouchableOpacity> : null}
        {!error && !refreshing && users.length === 0 ? <Text style={[styles.infoText, { padding: 16 }]}>No members found.</Text> : null}
        {!error && users.map((user) => (

          <TouchableOpacity
            key={user.user_id}
            style={styles.userCard}
            onPress={() =>
              openTagModal(user)
            }
            activeOpacity={0.75}
          >

            {/* Member Information */}

            <View style={styles.userInfo}>

              <Text style={styles.userName}>
                {user.name}
              </Text>

              <Text style={styles.userEmail}>
                {user.email_id}
              </Text>

            </View>


            {/* Current Position */}

            <View style={styles.tagContainer}>

              {user.tag ? (

                <View
                  style={[
                    styles.tagBadge,
                    {
                      backgroundColor:
                        getTagColor(user.tag),
                    },
                  ]}
                >

                  <Text style={styles.tagText}>
                    {getTagLabel(user.tag)}
                  </Text>

                </View>

              ) : (

                <Text style={styles.noTag}>
                  No Position
                </Text>

              )}

              <Ionicons
                name="chevron-forward"
                size={20}
                color={theme.subtitle}
              />

            </View>

          </TouchableOpacity>

        ))}

      </ScrollView>


      {/* Position Management Modal */}

      <Modal
        visible={modalVisible && isAdmin}
        animationType="slide"
        transparent
        onRequestClose={() =>
          !saving && setModalVisible(false)
        }
      >

        <View style={styles.modalOverlay}>

          <View style={styles.modalContent}>

            {/* Modal Header */}

            <View style={styles.modalHeader}>

              <Text style={styles.modalTitle}>
                Manage Position
              </Text>

              <TouchableOpacity
                onPress={() =>
                  !saving && setModalVisible(false)
                }
              >

                <Ionicons
                  name="close"
                  size={28}
                  color={theme.subtitle}
                />

              </TouchableOpacity>

            </View>


            {/* Modal Body */}

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={
                styles.modalScrollContent
              }
              showsVerticalScrollIndicator={false}
            >

              {/* Selected Member */}

              <Text style={styles.memberName}>
                {selectedUser?.name}
              </Text>

              <Text style={styles.memberEmail}>
                {selectedUser?.email_id}
              </Text>


              {/* Position List */}

              <View style={styles.tagsContainer}>

                {tags.filter(tag => tag.active).map((tag) => (

                  <TouchableOpacity
                    key={tag.value}
                    style={[
                      styles.tagOption,

                      selectedTag === tag.value &&
                      styles.tagOptionSelected,

                      {
                        borderColor:
                          tag.color,
                      },
                    ]}
                    onPress={() =>
                      setSelectedTag(
                        tag.value
                      )
                    }
                    activeOpacity={0.75}
                  >

                    {/* Color Indicator */}

                    <View
                      style={[
                        styles.tagColorIndicator,
                        {
                          backgroundColor:
                            tag.color,
                        },
                      ]}
                    />


                    {/* Position Name */}

                    <Text
                      style={[
                        styles.tagOptionText,

                        selectedTag ===
                        tag.value &&
                        styles.tagOptionTextSelected,
                      ]}
                    >
                      {tag.name}
                    </Text>


                    {/* Selected Icon */}

                    {selectedTag ===
                      tag.value && (

                        <Ionicons
                          name="checkmark-circle"
                          size={24}
                          color={tag.color}
                        />

                      )}

                  </TouchableOpacity>

                ))}


                {/* Remove Position */}

                <TouchableOpacity
                  style={[
                    styles.tagOption,

                    selectedTag === '' &&
                    styles.tagOptionSelected,

                    {
                      borderColor: '#999',
                    },
                  ]}
                  onPress={() =>
                    setSelectedTag('')
                  }
                  activeOpacity={0.75}
                >

                  <View
                    style={[
                      styles.tagColorIndicator,
                      {
                        backgroundColor:
                          '#999',
                      },
                    ]}
                  />

                  <Text
                    style={[
                      styles.tagOptionText,

                      selectedTag === '' &&
                      styles.tagOptionTextSelected,
                    ]}
                  >
                    Remove Position
                  </Text>

                  {selectedTag === '' && (

                    <Ionicons
                      name="checkmark-circle"
                      size={24}
                      color="#999"
                    />

                  )}

                </TouchableOpacity>

              </View>


              {/* Save Button */}

              <TouchableOpacity
                style={[
                  styles.saveButton,
                  (saving || refreshing || !!error || selectedTag === (selectedUser?.tag || '')) &&
                  styles.saveButtonDisabled,
                ]}
                onPress={handleAssignTag}
                disabled={saving || refreshing || !!error || !isAdmin || selectedTag === (selectedUser?.tag || '')}
                activeOpacity={0.8}
              >

                {saving ? (

                  <ActivityIndicator
                    color="#fff"
                  />

                ) : (

                  <Text
                    style={styles.saveButtonText}
                  >
                    {selectedTag
                      ? 'Assign Position'
                      : 'Remove Position'}
                  </Text>

                )}

              </TouchableOpacity>

            </ScrollView>

          </View>

        </View>

      </Modal>

    </View>
  );
}


// ==========================================
// STYLES
// ==========================================

const createStyles = (theme: ReturnType<typeof useTheme>['theme'], darkMode: boolean) => StyleSheet.create({

  container: {
    flex: 1,
    backgroundColor: darkMode ? theme.background : '#f5f5f5',
  },
  header: {
    paddingTop: 70,
    paddingBottom: 35,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },

  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  backButton: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },

  headerTextContainer: {
    flex: 1,
  },

  headerTitle: {
    color: '#fff',
    fontSize: 30,
    fontWeight: '800',
  },

  headerSubtitle: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 15,
    marginTop: 5,
  },

  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: darkMode ? theme.background : '#f5f5f5',
  },


  // ========================================
  // INFORMATION CARD
  // ========================================

  infoCard: {
    flexDirection: 'row',
    backgroundColor: darkMode ? theme.infoBackground : '#E3F2FD',
    margin: 16,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },

  infoText: {
    fontSize: 14,
    color: darkMode ? theme.info : '#1565C0',
    marginLeft: 12,
    flex: 1,
  },


  // ========================================
  // MEMBERS LIST
  // ========================================

  scrollView: {
    flex: 1,
  },

  userCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',

    backgroundColor: theme.card,

    marginHorizontal: 16,
    marginBottom: 8,

    padding: 16,

    borderRadius: 12,

    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 1,
    },
    shadowOpacity: darkMode ? 0 : 0.05,
    shadowRadius: 2,

    elevation: darkMode ? 0 : 1,
  },

  userInfo: {
    flex: 1,
  },

  userName: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.title,
  },

  userEmail: {
    fontSize: 12,
    color: theme.subtitle,
    marginTop: 2,
  },

  tagContainer: {
    maxWidth: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  tagBadge: {
    flexShrink: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },

  tagText: {
    color: '#111827',
    fontSize: 11,
    fontWeight: '700',
  },

  noTag: {
    fontSize: 12,
    color: theme.subtitle,
    fontStyle: 'italic',
  },


  // ========================================
  // MODAL
  // ========================================

  modalOverlay: {
    flex: 1,
    backgroundColor: theme.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },

  modalContent: {
    backgroundColor: theme.card,
    borderRadius: 16,
    width: '90%',
    maxWidth: 560,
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

  modalScroll: {
    flexGrow: 0,
  },

  modalScrollContent: {
    padding: 16,
    paddingBottom: 24,
  },

  memberName: {
    fontSize: 18,
    fontWeight: '600',
    color: theme.title,
  },

  memberEmail: {
    fontSize: 14,
    color: theme.subtitle,
    marginBottom: 24,
  },


  // ========================================
  // POSITION OPTIONS
  // ========================================

  tagsContainer: {
    gap: 12,
  },

  tagOption: {
    flexDirection: 'row',
    alignItems: 'center',

    padding: 16,

    borderRadius: 12,

    borderWidth: 2,

    backgroundColor: theme.card,
  },

  tagOptionSelected: {
    backgroundColor: darkMode ? theme.iconBackground : '#f5f5f5',
  },

  tagColorIndicator: {
    width: 20,
    height: 20,
    borderRadius: 10,
    marginRight: 12,
  },

  tagOptionText: {
    fontSize: 16,
    color: theme.title,
    flex: 1,
  },

  tagOptionTextSelected: {
    fontWeight: '600',
  },


  // ========================================
  // SAVE BUTTON
  // ========================================

  saveButton: {
    backgroundColor: '#5B4FCE',

    padding: 16,

    borderRadius: 8,

    alignItems: 'center',

    marginTop: 24,
  },

  saveButtonDisabled: {
    opacity: 0.7,
  },

  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },

});