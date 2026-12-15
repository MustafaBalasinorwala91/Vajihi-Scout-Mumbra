import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import BadgeCard from '../../components/BadgeCard';
import FavouriteItem from '../../components/FavouriteItem';
import { rf } from '../../utils/fonts';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../contexts/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { useRouter, useFocusEffect } from 'expo-router';
import api from '../../services/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isAxiosError } from 'axios';
import * as ImagePicker from 'expo-image-picker';
const InfoField = ({
  icon,
  label,
  value,
  keyName,
  keyboard = 'default',
  placeholder,
  editing,
  saving,
  formData,
  setFormData,
}: any) => {
  const { theme } = useTheme();

  return (
    <View style={styles.infoItem}>
      <View style={[styles.infoIconWrap, { backgroundColor: theme.iconBackground }]}>
        <Ionicons name={icon} size={20} color={theme.accent} />
      </View>

      <View style={{ flex: 1 }}>
        <Text style={[styles.infoLabel, { color: theme.subtitle }]}>
          {label}
        </Text>

        {editing ? (
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: theme.input,
                borderColor: theme.inputBorder,
                color: theme.title,
              },
            ]}
            value={value}
            editable={!saving}
            keyboardType={keyboard}
            placeholder={placeholder}
            placeholderTextColor={theme.placeholder}
            onChangeText={(text) => {

              let updatedText = text;

              // AUTO FORMAT DATE
              if (keyName === 'birth_date') {

                updatedText =
                  text
                    .replace(/\D/g, '')
                    .slice(0, 8);

                if (updatedText.length > 4) {

                  updatedText =
                    `${updatedText.slice(0, 2)}/${updatedText.slice(2, 4)}/${updatedText.slice(4)}`;

                } else if (updatedText.length > 2) {

                  updatedText =
                    `${updatedText.slice(0, 2)}/${updatedText.slice(2)}`;
                }
              }

              // NUMBERS ONLY
              if (
                keyName === 'phone' ||
                keyName === 'parent_contact' ||
                keyName === 'its_no' ||
                keyName === 'age' ||
                keyName === 'joining_year'
              ) {

                updatedText = text.replace(/\D/g, '');
              }

              setFormData((previous: typeof formData) => ({ ...previous, [keyName]: updatedText }));
            }}
          />
        ) : (
          <Text
            style={[
              styles.infoValue,
              { color: theme.title },
            ]}
            numberOfLines={1}>{value || 'Not provided'}</Text>
        )}
      </View>
    </View>
  );
};

export default function ProfileScreen() {
  const { user, logout, checkAuth } = useAuth();
  const router = useRouter();
  const { theme, darkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const saveLock = useRef(false);
  const request = useRef<AbortController | null>(null);
  const [positionTags, setPositionTags] = useState<any[]>([]);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] =
    useState(false);

  const [practiceStats, setPracticeStats] =
    useState<any>(null);

  const [khidmatStats, setKhidmatStats] =
    useState<any>(null);

  const [dutiesStats, setDutiesStats] =
    useState<any>(null);


  const [formData, setFormData] = useState({
    its_no: user?.its_no || '',
    name: user?.name || '',
    phone: user?.phone || '',
    email_id: user?.email_id || '',
    picture: user?.picture || '',
    age: user?.age || '',
    birth_date: user?.birth_date || '',
    parent_contact: user?.parent_contact || '',
    instrument: user?.instrument || '',
    joining_year: user?.joining_year || '',
  });
  useEffect(() => {

    if (!user || editing) return;


    setFormData({
      its_no: user?.its_no || '',
      name: user?.name || '',
      phone: user?.phone || '',
      email_id: user?.email_id || '',
      picture: user?.picture || '',
      age: user?.age || '',
      birth_date: user?.birth_date || '',
      parent_contact: user?.parent_contact || '',
      instrument: user?.instrument || '',
      joining_year: user?.joining_year || '',
    });

  }, [user, editing]);
  const profileImage =
    formData.picture || user?.picture || null;
  const bio =
    `${user?.instrument || 'No Instrument Assigned'
    }`;

  const getPosition = (tag?: string) => {
    if (!tag) return null;

    return positionTags.find(
      (position) => position.value === tag
    );
  };

  const handlePickImage = async () => {
    if (!editing || saveLock.current) return;
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') { Alert.alert('Permission needed', 'Please grant gallery permission'); return; }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5, base64: true });
      const asset = !result.canceled ? result.assets[0] : undefined;
      if (asset?.base64 && !saveLock.current) {
        if (asset.base64.length > 4000000) { Alert.alert('Image too large', 'Please choose a smaller image.'); return; }
        setFormData(previous => ({ ...previous, picture: `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}` }));
      }
    } catch { Alert.alert('Error', 'Unable to open the photo library.'); }
  };

  const handleSaveProfile = async () => {
    if (saveLock.current || !user || !editing) return;
    if (!formData.name.trim()) {
      Alert.alert(
        'Validation Error',
        'Name cannot be empty'
      );
      return;
    }

    if (
      formData.phone &&
      !/^\d{10}$/.test(formData.phone)
    ) {
      Alert.alert(
        'Validation Error',
        'Phone number must be 10 digits'
      );
      return;
    }

    if (
      formData.parent_contact &&
      !/^\d{10}$/.test(formData.parent_contact)
    ) {
      Alert.alert(
        'Validation Error',
        'Parent contact must be 10 digits'
      );
      return;
    }

    if (
      formData.email_id &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email_id)
    ) {
      Alert.alert(
        'Validation Error',
        'Enter valid email address'
      );
      return;
    }

    if (
      formData.joining_year &&
      !/^\d{4}$/.test(formData.joining_year)
    ) {
      Alert.alert(
        'Validation Error',
        'Joining year must be 4 digits'
      );
      return;
    }
    if (!/^\d{8}$/.test(formData.its_no)) { Alert.alert('Validation Error', 'ITS Number must be 8 digits'); return; }
    if (formData.age && (!/^\d{1,3}$/.test(formData.age) || Number(formData.age) > 120)) { Alert.alert('Validation Error', 'Enter a valid age'); return; }
    if (formData.birth_date) {
      const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(formData.birth_date);
      const date = match ? new Date(`${match[3]}-${match[2]}-${match[1]}T00:00:00Z`) : null;
      if (!match || !date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== `${match[3]}-${match[2]}-${match[1]}` || date.getTime() > Date.now()) { Alert.alert('Validation Error', 'Enter a valid birth date (DD/MM/YYYY)'); return; }
    }
    saveLock.current = true;
    setLoading(true);
    try {
      await api.put('/profile', { ...formData, name: formData.name.trim(), email_id: formData.email_id.trim() });
      await checkAuth();
      setEditing(false);
      Alert.alert('Success', 'Profile updated successfully');
    } catch (error) {
      const detail = isAxiosError(error) ? error.response?.data?.detail : undefined;
      Alert.alert('Unable to save', typeof detail === 'string' ? detail : 'Refresh your profile before retrying.');
    } finally { saveLock.current = false; setLoading(false); }
  };

  const handleLogout = async () => {
    Alert.alert('Logout', 'Are you sure you want to logout?', [
      {
        text: 'Cancel',
        style: 'cancel',
      },
      {
        text: 'Logout',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/login');
        },
      },
    ]);
  };
  const userId = user?.user_id;
  const loadProfileData = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!userId) return;
    const options = { signal: controller.signal };
    const results = await Promise.allSettled([
      api.get('/attendance/my-stats/practice', options),
      api.get('/attendance/my-stats/khidmat', options),
      api.get('/attendance/my-stats/duties', options),
      api.get('/tags', options),
    ]);
    if (controller.signal.aborted) return;
    const stats = (index: number) => {
      const result = results[index];
      const data = result.status === 'fulfilled' ? result.value.data : null;
      return data && ['percentage', 'present', 'total'].every(key => typeof data[key] === 'number' && Number.isFinite(data[key])) ? data : null;
    };
    setPracticeStats(stats(0)); setKhidmatStats(stats(1)); setDutiesStats(stats(2));
    const tags = results[3];
    setPositionTags(tags.status === 'fulfilled' && Array.isArray(tags.value.data) ? tags.value.data : []);
  }, [userId]);
  useFocusEffect(useCallback(() => {
    setPracticeStats(null); setKhidmatStats(null); setDutiesStats(null); setPositionTags([]);
    void loadProfileData();
    return () => request.current?.abort();
  }, [loadProfileData]));
  const onRefresh = async () => {
    if (editing || saveLock.current || refreshing) return;
    setRefreshing(true);
    try { await checkAuth(); await loadProfileData(); }
    finally { setRefreshing(false); }
  };

  const badges = [
    {
      id: '1',
      title: user?.role || 'Member',
      icon: 'shield-checkmark',
      type: 'ionicons',
      color: '#6C4DFF',
      locked: false,
    },

    {
      id: '2',
      title: (user?.role === 'admin' || user?.permissions?.attendance)
        ? 'Attendance Access'
        : 'Attendance View',
      icon: 'calendar',
      type: 'ionicons',
      color: '#31C7B7',
      locked: false,
    },

    {
      id: '3',
      title: (user?.role === 'admin' || user?.permissions?.members)
        ? 'Member Manager'
        : 'Member Access',
      icon: 'people',
      type: 'ionicons',
      color: '#FF6B6B',
      locked: false,
    },
  ];
  const favourites = [
    {
      id: '1',
      title: user?.instrument || 'Instrument',
      icon: 'musical-notes',
      type: 'ionicons',
      color: '#6C4DFF',
    },

    {
      id: '2',
      title: user?.role || 'Member',
      icon: 'person',
      type: 'ionicons',
      color: '#31C7B7',
    },

    {
      id: '3',
      title: user?.joining_year || 'Year',
      icon: 'calendar',
      type: 'ionicons',
      color: '#FF5DA2',
    },

    {
      id: '4',
      title: user?.its_no || 'ITS',
      icon: 'card',
      type: 'ionicons',
      color: '#FFA726',
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      {focused && <StatusBar style="light" />}
      <View style={{ height: insets.top, backgroundColor: '#2B145A' }} />
      <ScrollView

        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.accent]}
            tintColor={theme.accent}
          />
        }

        style={[styles.container, { backgroundColor: theme.background }]}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Math.max(24, insets.bottom + 16),
        }}
      >
        <LinearGradient
          colors={['#2B145A', '#5B3DF5']}
          style={[styles.header, { paddingTop: 16 }]}
        >
          <View style={styles.headerTop}>
            <Text style={styles.headerTitle}
              allowFontScaling={false}>Profile</Text>

            <TouchableOpacity
              style={styles.settingsButton}
              onPress={() => router.push('/settings')}
            >
              <Ionicons name="settings-outline" size={28} color="#fff" />
            </TouchableOpacity>
          </View>

          <View style={styles.profileSection}>
            <TouchableOpacity
              onPress={editing && !loading ? handlePickImage : undefined}
              style={styles.imageContainer}
            >
              {profileImage ? (
                <Image
                  source={{ uri: profileImage }}
                  style={styles.profileImage}
                />
              ) : (
                <View style={styles.placeholderImage}>
                  <Ionicons name="person" size={70} color="#bbb" />
                </View>
              )}

              {editing && (
                <View style={styles.cameraButton}>
                  <Ionicons name="camera" size={20} color="#fff" />
                </View>
              )}
            </TouchableOpacity>

            <View style={styles.userInfoWrap}>
              <Text style={styles.userName}
                numberOfLines={2}
                allowFontScaling={false}
              >{user?.name || 'Member'}</Text>

              {getPosition(user?.tag) && (
                <View
                  style={[
                    styles.memberBadge,
                    {
                      backgroundColor:
                        getPosition(user?.tag)?.color || '#999',
                    },
                  ]}
                >
                  <Text style={styles.memberBadgeText}>
                    {getPosition(user?.tag)?.name}
                  </Text>
                </View>
              )}

              <View
                style={[
                  styles.positionBadge,
                  user?.role === 'admin' && styles.adminRoleBadge,
                ]}
              >
                <Text
                  style={[
                    styles.positionBadgeText,
                    user?.role === 'admin' && styles.adminRoleText,
                  ]}
                >
                  {user?.role?.toUpperCase() || 'MEMBER'}
                </Text>
              </View>
              <Text style={styles.bioText}>
                {bio}
              </Text>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.statsContainer}
          >
            <View style={styles.statCard}>
              <Ionicons name="shield-checkmark-outline" size={24} color="#fff" />
              <Text style={styles.statLabel}>Role</Text>
              <Text style={styles.statValue}>
                {user?.role || 'Member'}
              </Text>
            </View>

            <View style={styles.statCard}>
              <Ionicons name="calendar-outline" size={24} color="#fff" />
              <Text style={styles.statLabel}>Member Since</Text>
              <Text style={styles.statValue}>{user?.joining_year || '--'}</Text>
            </View>

            <View style={styles.statCard}>
              <Ionicons name="person-outline" size={24} color="#fff" />
              <Text style={styles.statLabel}>Instrument</Text>
              <Text
                style={styles.statValue}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {user?.instrument || 'Not Set'}
              </Text>
            </View>

            <View style={styles.statCard}>
              <Ionicons name="happy-outline" size={24} color="#fff" />
              <Text style={styles.statLabel}>Age</Text>
              <Text style={styles.statValue}>{user?.age || '--'}</Text>
            </View>
          </ScrollView>
        </LinearGradient>

        <View style={styles.mainContent}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                ...(darkMode ? { elevation: 0, shadowOpacity: 0 } : {}),
              },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: theme.title }]}>
                Personal Information
              </Text>

              {!editing && (
                <TouchableOpacity onPress={() => setEditing(true)}>
                  <Ionicons name="create-outline" size={24} color={theme.accent} />
                </TouchableOpacity>
              )}
            </View>

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="card-outline"
              label="ITS Number"
              value={formData.its_no}
              keyName="its_no"
              keyboard="numeric"
              placeholder="Enter ITS Number"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="person-outline"
              label="Name"
              value={formData.name}
              keyName="name"
              placeholder="Enter Name"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="mail-outline"
              label="Email"
              value={formData.email_id}
              keyName="email_id"
              keyboard="email-address"
              placeholder="Enter Email"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="call-outline"
              label="Phone"
              value={formData.phone}
              keyName="phone"
              keyboard="phone-pad"
              placeholder="Enter Phone"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="calendar-outline"
              label="Age"
              value={formData.age}
              keyName="age"
              keyboard="numeric"
              placeholder="Enter Age"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="gift-outline"
              label="Birth Date"
              value={formData.birth_date}
              keyName="birth_date"
              placeholder="DD/MM/YYYY"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="people-outline"
              label="Parent Contact"
              value={formData.parent_contact}
              keyName="parent_contact"
              keyboard="phone-pad"
              placeholder="Enter Parent Contact"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="musical-notes-outline"
              label="Instrument"
              value={formData.instrument}
              keyName="instrument"
              placeholder="Enter Instrument"
            />

            <InfoField
              editing={editing}
              saving={loading}
              formData={formData}
              setFormData={setFormData}
              icon="time-outline"
              label="Joining Year"
              value={formData.joining_year}
              keyName="joining_year"
              keyboard="numeric"
              placeholder="Enter Joining Year"
            />
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                ...(darkMode ? { elevation: 0, shadowOpacity: 0 } : {}),
              },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: theme.title }]}>Attendance</Text>
              <Text style={[styles.monthText, { color: theme.subtitle }]}>
                My Attendance
              </Text>
            </View>

            <View style={styles.attendanceRow}>
              <View style={styles.attendanceCircleGreen}>
                <Text
                  style={[
                    styles.attendancePercent,
                    { color: theme.title },
                  ]}
                  numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
                  {practiceStats ? `${practiceStats.percentage}%` : '—'}
                </Text>
              </View>

              <View>
                <Text style={[styles.attendanceTitle, { color: theme.title }]}>
                  Practices
                </Text>

                <Text style={[styles.attendanceSub, { color: theme.subtitle }]}>
                  Present: {practiceStats?.present ?? '—'} / {practiceStats?.total ?? '—'}
                </Text>
              </View>
            </View>

            <View style={styles.attendanceRow}>
              <View style={styles.attendanceCircleOrange}>
                <Text
                  style={[
                    styles.attendancePercent,
                    { color: theme.title },
                  ]}
                  numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
                  {khidmatStats ? `${khidmatStats.percentage}%` : '—'}
                </Text>
              </View>

              <View>
                <Text style={[styles.attendanceTitle, { color: theme.title }]}>
                  Khidmat
                </Text>

                <Text style={[styles.attendanceSub, { color: theme.subtitle }]}>
                  Present: {khidmatStats?.present ?? '—'} / {khidmatStats?.total ?? '—'}
                </Text>
              </View>
            </View>
            <View style={styles.attendanceRow}>
              <View style={styles.attendanceCirclePurple}>
                <Text
                  style={[
                    styles.attendancePercent,
                    { color: theme.title },
                  ]}
                  numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
                  {dutiesStats ? `${dutiesStats.percentage}%` : '—'}
                </Text>
              </View>

              <View>
                <Text style={[styles.attendanceTitle, { color: theme.title }]}>
                  Duties
                </Text>

                <Text style={[styles.attendanceSub, { color: theme.subtitle }]}>
                  Present: {dutiesStats?.present ?? '—'} / {dutiesStats?.total ?? '—'}
                </Text>
              </View>
            </View>
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                ...(darkMode ? { elevation: 0, shadowOpacity: 0 } : {}),
              },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: theme.title }]}>Badges</Text>
            </View>

            <ScrollView
              horizontal
              contentContainerStyle={{ paddingVertical: 4, paddingHorizontal: 2 }}
              showsHorizontalScrollIndicator={false}
            >
              {badges.map((badge) => (
                <BadgeCard
                  key={badge.id}
                  title={badge.title}
                  icon={badge.icon}
                  type={badge.type}
                  color={badge.color}
                  locked={badge.locked}
                />
              ))}
            </ScrollView>
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                ...(darkMode ? { elevation: 0, shadowOpacity: 0 } : {}),
              },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: theme.title }]}>Favorites</Text>
            </View>

            <ScrollView
              horizontal
              contentContainerStyle={{ paddingVertical: 4, paddingHorizontal: 2 }}
              showsHorizontalScrollIndicator={false}
            >
              {favourites.map((item) => (
                <FavouriteItem
                  key={item.id}
                  title={item.title}
                  icon={item.icon}
                  type={item.type}
                  color={item.color}
                />
              ))}
            </ScrollView>
          </View>

          {editing && (
            <View style={styles.buttonContainer}>
              <TouchableOpacity
                style={[
                  styles.cancelButton,
                  {
                    backgroundColor: theme.input,
                    borderColor: theme.border,
                  },
                ]}
                disabled={loading}
                onPress={() => {

                  setFormData({
                    its_no: user?.its_no || '',
                    name: user?.name || '',
                    phone: user?.phone || '',
                    email_id: user?.email_id || '',
                    picture: user?.picture || '',
                    age: user?.age || '',
                    birth_date: user?.birth_date || '',
                    parent_contact: user?.parent_contact || '',
                    instrument: user?.instrument || '',
                    joining_year: user?.joining_year || '',
                  });

                  setEditing(false);

                }}
              >
                <Text style={[styles.cancelText, { color: theme.title }]}>
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.saveButton,
                  loading && { opacity: 0.6 }
                ]}
                onPress={handleSaveProfile}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveText}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          <TouchableOpacity
            style={[
              styles.logoutButton,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                ...(darkMode ? { elevation: 0, shadowOpacity: 0 } : {}),
              },
            ]}
            onPress={handleLogout}
            disabled={loading}
          >
            <Ionicons name="log-out-outline" size={24} color="#ff4d67" />
            <Text style={styles.logoutText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f4f4f4',
  },

  header: {
    paddingTop: 70,
    paddingBottom: 40,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },

  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 25,
  },

  headerTitle: {
    color: '#fff',
    fontSize: 30,
    fontWeight: '800',
  },

  profileSection: {
    alignItems: 'center',
  },

  settingsButton: {
    position: 'absolute',
    top: 10,
    right: 20,
    zIndex: 10,
  },

  imageContainer: {
    position: 'relative',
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
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },

  cameraButton: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#5B4FCE',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#fff',
  },

  userInfoWrap: {
    alignItems: 'center',
    marginTop: 18,
  },

  userName: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 30,
    paddingHorizontal: 20,
  },

  positionBadge: {
    alignSelf: 'center',
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },

  adminRoleBadge: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
  },

  adminRoleText: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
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
    backgroundColor: '#fff',
    borderRadius: 28,
    padding: 18,
    marginBottom: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 4,
  },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },

  sectionTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1a1a2e',
  },

  infoItem: {
    flexDirection: 'row',
    marginBottom: 20,
  },

  infoIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#f1edff',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },

  infoLabel: {
    color: '#777',
    fontSize: 13,
    marginBottom: 5,
  },

  infoValue: {
    color: '#1a1a2e',
    fontSize: 17,
    fontWeight: '600',
  },

  input: {
    backgroundColor: '#f7f7f7',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#e6e6e6',
    color: '#1a1a2e',
  },

  monthText: {
    color: '#5B4FCE',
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
    color: '#1a1a2e',
  },

  attendanceTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1a1a2e',
  },

  attendanceSub: {
    color: '#777',
    marginTop: 5,
  },

  badgeCard: {
    width: 110,
    alignItems: 'center',
    marginRight: 16,
  },

  badgeCardText: {
    textAlign: 'center',
    marginTop: 10,
    fontWeight: '600',
    color: '#1a1a2e',
    fontSize: 13,
  },

  favoriteItem: {
    alignItems: 'center',
    marginRight: 20,
  },

  favoriteCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#f1edff',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },

  favoriteText: {
    fontSize: 13,
    color: '#1a1a2e',
    fontWeight: '600',
  },

  buttonContainer: {
    flexDirection: 'row',
    marginBottom: 18,
  },

  cancelButton: {
    flex: 1,
    backgroundColor: '#eee',
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: 'center',
    marginRight: 10,
  },

  saveButton: {
    flex: 1,
    backgroundColor: '#5B4FCE',
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: 'center',
  },

  cancelText: {
    color: '#666',
    fontWeight: '700',
    fontSize: 16,
  },

  saveText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },

  logoutButton: {
    backgroundColor: '#fff',
    borderRadius: 24,
    borderWidth: 1,
    paddingVertical: 18,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 50,
  },

  logoutText: {
    color: '#ff4d67',
    fontWeight: '700',
    fontSize: 17,
    marginLeft: 8,
  },
});