import { wp, hp } from '../../utils/responsive';
import { rf } from '../../utils/fonts';
import api from '../../services/api';
import { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { useAuth } from '../../contexts/AuthContext';
import NotificationBell from '../../components/common/NotificationBell';
import AttendanceTab from '../../components/attendance/AttendanceTab';
import AttendanceCard from '../../components/attendance/AttendanceCard';
import CalendarDay from '../../components/attendance/CalendarDay';
const EVENT_OPTIONS = {
  practice: [
    'Normal Practice',
    'Full-Day Practice',
    'Composing Practice',
    'Specific Instrument Practice',
  ],

  khidmat: [
    'Jaman Khidmat',
    'Salwat Takseem',
    'Flow Management',
  ],

  duties: [
    'Local Duty',
    'Milad Duty',
    'Ziyafat Duty',
    '15th August',
    '26th January',
  ],
};
export default function AttendanceScreen() {

  const router = useRouter();
  const focused = useIsFocused();
  const { user } = useAuth();
  const { theme } = useTheme();
  const [attendanceType, setAttendanceType] = useState<keyof typeof EVENT_OPTIONS>('practice');
  const [eventName, setEventName] = useState('Normal Practice');
  const selectType = (type: keyof typeof EVENT_OPTIONS) => {
    setAttendanceType(type);
    setEventName(EVENT_OPTIONS[type][0]);
  };
  const [selectedDate, setSelectedDate] = useState(() => new Date(Date.now() + 19800000).toISOString().slice(0, 10));
  const [currentDate, setCurrentDate] = useState(() => new Date(Number(selectedDate.slice(0, 4)), Number(selectedDate.slice(5, 7)) - 1, 1));
  const [calendarWidth, setCalendarWidth] = useState(0);
  const CELL_SIZE = Math.min(48, Math.max(0, Math.floor(calendarWidth / 7) - 4));
  const canManageAttendance = user?.role === 'admin' || !!user?.permissions?.attendance;
  // Preserve existing backend calendar scope until its permission contract is updated.
  const overall = user?.role === 'admin';
  type Mark = { date: string; presentCount?: number; absentCount?: number; present?: boolean; absent?: boolean };
  type Stats = { total: number; present: number; absent: number; percentage: number };
  const scope = `${user?.user_id ?? ''}:${attendanceType}:${overall}`;
  const [data, setData] = useState<{ scope: string; dates: Mark[]; stats: Stats | null; failed: boolean }>({ scope: '', dates: [], stats: null, failed: false });
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef<AbortController | null>(null);
  const markedDates = data.scope === scope ? data.dates : [];
  const stats = data.scope === scope ? data.stats : null;
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!user?.user_id) { setRefreshing(false); return; }
    setRefreshing(true);
    const options = { signal: controller.signal };
    const [dates, totals] = await Promise.allSettled([
      api.get(`/attendance/dates/${attendanceType}`, options),
      api.get(`/attendance/${overall ? 'overall-stats' : 'my-stats'}/${attendanceType}`, options),
    ]);
    if (controller.signal.aborted) return;
    const raw = totals.status === 'fulfilled' ? totals.value.data : null;
    const values = raw ? { total: overall ? raw.sessions : raw.total, present: raw.present, absent: raw.absent, percentage: raw.percentage } : null;
    const valid = values && Object.values(values).every(v => typeof v === 'number' && Number.isFinite(v));
    const validDates = dates.status === 'fulfilled' && Array.isArray(dates.value.data);
    setData({ scope, dates: validDates && dates.status === 'fulfilled' ? dates.value.data : [], stats: valid ? values : null, failed: !valid || !validDates });
    setRefreshing(false);
  }, [user?.user_id, attendanceType, overall, scope]);
  useFocusEffect(useCallback(() => { void load(); return () => request.current?.abort(); }, [load]));
  const currentMonth = currentDate.getMonth();
  const currentYear = currentDate.getFullYear();
  const goToPreviousMonth = () => setCurrentDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  const goToNextMonth = () => setCurrentDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1));

  const monthName =
    currentDate.toLocaleString(
      'default',
      {
        month: 'long',
      }
    );

  const totalDays = new Date(
    currentYear,
    currentMonth + 1,
    0
  ).getDate();

  const firstDayOfMonth = new Date(
    currentYear,
    currentMonth,
    1
  ).getDay();

  const calendarDays = [

    ...Array(firstDayOfMonth).fill(null),

    ...Array.from(
      { length: totalDays },
      (_, i) => i + 1
    ),

  ];

  const handleSelectDay = (day: number) => {

    const formattedDate =
      `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    setSelectedDate(formattedDate);

  };

  return (

    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: '#2B145A' }}>
      {focused && <StatusBar style="light" />}
      <View style={[styles.container, { backgroundColor: theme.background }]}>

        <ScrollView

          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load()}
              colors={['#5B3DF5']}
              tintColor="#5B3DF5"
            />
          }

          showsVerticalScrollIndicator={false}

          contentContainerStyle={{
            paddingBottom: 24,
            width: '100%', maxWidth: 760, alignSelf: 'center',
          }}
        >

          {/* HEADER */}
          <LinearGradient
            colors={['#2B145A', '#5B3DF5']}
            style={styles.header}
          >

            <View style={styles.headerTop}>

              <View style={{ flex: 1, paddingRight: 8 }}>

                <Text style={styles.title}>
                  Attendance
                </Text>

                <Text style={styles.subtitle}>
                  Track, manage and analyze attendance
                </Text>

              </View>

              <NotificationBell />

            </View>

            {/* TABS */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabsWrapper}
            >

              <AttendanceTab
                label="Practice"
                icon="people"
                active={attendanceType === 'practice'}
                onPress={() =>
                  selectType('practice')
                }
              />

              <AttendanceTab
                label="Khidmat"
                icon="heart"
                active={attendanceType === 'khidmat'}
                onPress={() =>
                  selectType('khidmat')
                }
              />

              <AttendanceTab
                label="Duties"
                icon="clipboard"
                active={attendanceType === 'duties'}
                onPress={() =>
                  selectType('duties')
                }
              />

            </ScrollView>

          </LinearGradient>

          {/* MONTH */}
          {/* MONTH */}
          <View style={styles.monthWrapper}>

            <View
              style={[
                styles.monthSelector,
                {
                  backgroundColor: theme.card,
                  borderColor: theme.border,
                },
              ]}
            >

              <TouchableOpacity
                onPress={goToPreviousMonth}
                style={styles.monthArrow}
              >

                <Ionicons
                  name="chevron-back"
                  size={22}
                  color="#fff"
                />

              </TouchableOpacity>

              <View style={styles.monthCenter}>

                <Ionicons
                  name="calendar-outline"
                  size={24}
                  color="#5B3DF5"
                />

                <Text style={[styles.monthText, { color: theme.title }]}>
                  {monthName} {currentYear}
                </Text>

              </View>

              <TouchableOpacity
                onPress={goToNextMonth}
                style={styles.monthArrow}
              >

                <Ionicons
                  name="chevron-forward"
                  size={22}
                  color="#fff"
                />

              </TouchableOpacity>

            </View>

          </View>
          {/* SUMMARY */}
          {/* SUMMARY */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.summaryRow}
          >

            <AttendanceCard
              icon="calendar"
              value={stats ? String(stats.total) : "—"}
              label={
                user?.role === 'admin'
                  ? "Sessions"
                  : "Total"
              }
              color="#7B61FF"
            />

            <AttendanceCard
              icon="checkmark-circle"
              value={stats ? String(stats.present) : "—"}
              label="Present"
              color="#37C978"
            />

            <AttendanceCard
              icon="close-circle"
              value={stats ? String(stats.absent) : "—"}
              label="Absent"
              color="#FF5B5B"
            />

            <AttendanceCard
              icon="pie-chart"
              value={stats ? `${stats.percentage}%` : "—"}
              label="Percentage"
              color="#7B61FF"
            />

          </ScrollView>

          {data.scope === scope && data.failed && <TouchableOpacity onPress={() => void load()} accessibilityRole="button"><Text style={{ color: theme.danger, margin: 18 }}>Some attendance data could not load. Tap to retry.</Text></TouchableOpacity>}
          {/* CALENDAR */}
          <View
            style={[
              styles.calendarContainer,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
              },
            ]}
          >

            <View style={styles.weekRow}>
              {[
                'Sun',
                'Mon',
                'Tue',
                'Wed',
                'Thu',
                'Fri',
                'Sat',
              ].map((day) => (
                <Text
                  style={[styles.weekText, { color: theme.subtitle }]}
                  key={day}
                >
                  {day}
                </Text>
              ))}
            </View>

            <View style={styles.calendarGrid} onLayout={e => setCalendarWidth(e.nativeEvent.layout.width)}>
              {calendarWidth > 0 && calendarDays.map((day, index) => {

                if (day === null) {
                  return (
                    <View
                      key={`empty-${index}`}
                      style={{
                        width: '14.2857%',
                        height: CELL_SIZE + 12,
                      }}
                    />
                  );
                }

                const formattedDate =
                  `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const attendance =
                  markedDates.find(
                    (item) => item.date === formattedDate
                  );

                return (
                  <View key={day} style={{ width: '14.2857%', alignItems: 'center' }}>
                    <CalendarDay
                      day={day}
                      size={CELL_SIZE}
                      selected={
                        selectedDate === formattedDate
                      }
                      presentCount={
                        attendance?.presentCount ||
                        (attendance?.present ? 1 : 0)
                      }
                      absentCount={
                        attendance?.absentCount ||
                        (attendance?.absent ? 1 : 0)
                      }
                      onPress={() => handleSelectDay(day)}
                    />
                  </View>
                );

              })}
            </View>

          </View>

          {/* LEGEND */}
          <View
            style={[
              styles.legendContainer,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
              },
            ]}
          >

            <View style={styles.legendItem}>
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor: '#166534',
                  },
                ]}
              />

              <Text style={[styles.legendText, { color: theme.title }]}>
                Present
              </Text>
            </View>

            <View style={styles.legendItem}>
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor: '#B91C1C',
                  },
                ]}
              />

              <Text style={[styles.legendText, { color: theme.title }]}>
                Absent
              </Text>
            </View>

          </View>
          {canManageAttendance && (
            <View
              style={[
                styles.eventCard,
                {
                  backgroundColor: theme.card,
                  borderColor: theme.border,
                },
              ]}
            >

              <Text style={[styles.eventTitle, { color: theme.title }]}>
                Select Event
              </Text>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
              >
                {EVENT_OPTIONS[
                  attendanceType as keyof typeof EVENT_OPTIONS
                ].map((item) => (

                  <TouchableOpacity
                    key={item}
                    style={[
                      styles.eventChip,
                      {
                        backgroundColor:
                          eventName === item
                            ? '#5B3DF5'
                            : theme.input,
                        borderColor:
                          eventName === item
                            ? '#5B3DF5'
                            : theme.inputBorder,
                      },
                    ]}
                    onPress={() => setEventName(item)}
                  >

                    <Text
                      style={[
                        styles.eventChipText,
                        {
                          color:
                            eventName === item
                              ? '#fff'
                              : theme.title,
                        },
                      ]}
                    >
                      {item}
                    </Text>

                  </TouchableOpacity>

                ))}
              </ScrollView>

            </View>
          )
          }

          {/* VIEW MEMBERS BUTTON */}
          {
            canManageAttendance && (

              <TouchableOpacity

                style={[styles.viewButton, { opacity: selectedDate.startsWith(`${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-`) ? 1 : 0.5 }]}
                disabled={!selectedDate.startsWith(`${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-`)}

                onPress={() => {

                  router.push({
                    pathname: '/attendance-members',
                    params: {
                      attendanceType,
                      selectedDate,
                      eventName,
                    },
                  });

                }}
              >

                <LinearGradient
                  colors={['#6C4DFF', '#5B3DF5']}
                  style={styles.viewGradient}
                >

                  <Ionicons
                    name="people-outline"
                    size={22}
                    color="#fff"
                  />

                  <Text style={styles.viewText}>
                    View Members
                  </Text>

                </LinearGradient>

              </TouchableOpacity>
            )
          }

          <View style={styles.historyButtonsContainer}>

            <TouchableOpacity
              style={styles.historyButton}
              onPress={() =>
                router.push(
                  `/attendance-history?type=${attendanceType}`
                )
              }
            >
              <Ionicons
                name="time-outline"
                size={22}
                color="#fff"
              />

              <Text style={styles.historyButtonText}>
                View {attendanceType} History
              </Text>
            </TouchableOpacity>

          </View>

        </ScrollView >

      </View >
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({

  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },

  header: {
    paddingTop: 24,
    paddingHorizontal: 24,
    paddingBottom: 36,
    borderBottomLeftRadius: 42,
    borderBottomRightRadius: 42,
  },

  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },

  title: {
    fontSize: 32,
    fontWeight: '800',
    color: '#fff',
  },

  subtitle: {
    marginTop: 8,
    fontSize: 16,
    color: 'rgba(255,255,255,0.82)',
  },

  tabsWrapper: {
    marginTop: 28,
    paddingBottom: 4,
  },

  monthWrapper: {
    marginTop: -22,
    paddingHorizontal: 18,
    zIndex: 20,
  },

  monthSelector: {

    backgroundColor: '#fff',

    minHeight: 72,

    borderRadius: 24,

    borderWidth: 1,

    flexDirection: 'row',

    alignItems: 'center',

    justifyContent: 'space-between',

    paddingHorizontal: 18,

    shadowColor: '#000',

    shadowOpacity: 0.05,

    shadowRadius: 10,

    elevation: 4,
  },
  monthCenter: {

    flexDirection: 'row',

    alignItems: 'center',

    gap: 10,

    flex: 1,

    justifyContent: 'center',
  },

  monthArrow: {

    width: 44,

    height: 44,

    borderRadius: 16,

    backgroundColor: '#5B3DF5',

    justifyContent: 'center',

    alignItems: 'center',
  },

  monthText: {

    fontSize: rf(18),
    flexShrink: 1,
    textAlign: 'center',
    fontWeight: '800',

    color: '#16162E',
  },

  summaryRow: {
    paddingHorizontal: 18,
    marginTop: 20,
    paddingBottom: 4,
  },
  calendarContainer: {
    backgroundColor: '#fff',
    marginTop: 24,
    marginHorizontal: 18,
    borderRadius: 34,
    borderWidth: 1,
    paddingVertical: 24,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },

  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 24,
  },

  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  weekText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: '#555',
  },

  legendContainer: {
    backgroundColor: '#fff',
    marginHorizontal: 18,
    marginTop: 20,
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    flexDirection: 'row',
    justifyContent: 'space-around',
  },

  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  dot: {
    width: 12,
    height: 12,
    borderRadius: 10,
    marginRight: 8,
  },

  legendText: {
    fontSize: 15,
    color: '#444',
  },

  viewButton: {
    marginTop: 30,
    marginHorizontal: 18,
  },

  viewGradient: {
    minHeight: 60,
    borderRadius: 20,

    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',

    gap: 10,
  },

  viewText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '800',
  },
  historyButtonsContainer: {
    marginTop: 20,
    paddingHorizontal: 20,
  },

  historyButton: {
    minHeight: 62,
    borderRadius: 24,

    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',

    backgroundColor: '#5B3DF5',

    shadowColor: '#5B3DF5',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 6,
  },

  historyButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    marginLeft: 10,
  },
  eventCard: {
    backgroundColor: '#fff',
    marginHorizontal: wp(4.5),
    marginTop: hp(2.2),
    borderRadius: wp(6),
    borderWidth: 1,
    padding: wp(4.5),

    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },

  eventTitle: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#16162E',
    marginBottom: hp(1.5),
  },

  eventChip: {
    paddingHorizontal: wp(4),
    paddingVertical: hp(1.2),
    borderRadius: wp(5),
    backgroundColor: '#F3F0FF',
    marginRight: wp(2.5),
    minHeight: hp(5),
    justifyContent: 'center',
    alignItems: 'center',
  },

  eventChipActive: {
    backgroundColor: '#5B3DF5',
  },

  eventChipText: {
    color: '#5B3DF5',
    fontWeight: '600',
    fontSize: rf(13),
  },

  eventChipTextActive: {
    color: '#fff',
  },

});