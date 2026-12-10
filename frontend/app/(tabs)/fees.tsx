
import { useAuth } from '../../contexts/AuthContext';

import React, {
  useState,
  useCallback,
  useMemo,
} from 'react';

import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Image,
  Linking,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import NotificationBell from '../../components/common/NotificationBell';

import {
  feeService,
  AnnualFeeRecord,
  MyAnnualFeesResponse,
  FeeSettings,
  formatFeeAmount,
  getFeeMonthName,
  getCurrentFeeYear,
  getFeeErrorMessage,
} from '../../services/FeeService';


export default function FeesScreen() {

  const { user } = useAuth();
  const router = useRouter();

  const canManageFees =
    user?.role === 'admin' ||
    user?.permissions?.fees === true;

  const [year, setYear] = useState(
    getCurrentFeeYear
  );

  const [annualData, setAnnualData] =
    useState<MyAnnualFeesResponse | null>(null);

  const [settings, setSettings] =
    useState<FeeSettings | null>(null);

  const [selectedMonths, setSelectedMonths] =
    useState<string[]>([]);

  const [loading, setLoading] = useState(true);

  const [refreshing, setRefreshing] =
    useState(false);

  const [error, setError] = useState('');

  const [refreshKey, setRefreshKey] = useState(0);


  // ========================================
  // LOAD ANNUAL FEES AND PAYMENT SETTINGS
  // ========================================

  useFocusEffect(
    useCallback(() => {

      let active = true;

      const loadData = async () => {

        if (!user?.user_id) {
          setAnnualData(null);
          setSettings(null);
          setSelectedMonths([]);
          setLoading(false);
          setRefreshing(false);
          return;
        }

        setLoading(true);
        setError('');
        setAnnualData(null);
        setSettings(null);
        setSelectedMonths([]);

        try {

          const [feesResponse, settingsResponse] =
            await Promise.all([
              feeService.getMyAnnualFees(year),
              feeService.getFeeSettings(),
            ]);

          if (!active) return;

          setAnnualData(feesResponse);
          setSettings(settingsResponse);

        } catch (err) {

          if (!active) return;

          setError(getFeeErrorMessage(err));

        } finally {

          if (active) {
            setLoading(false);
            setRefreshing(false);
          }
        }
      };

      void loadData();

      return () => {
        active = false;
      };

    }, [year, refreshKey, user?.user_id])
  );


  // ========================================
  // REFRESH AND YEAR SELECTION
  // ========================================

  const onRefresh = () => {

    setRefreshing(true);
    setRefreshKey(previous => previous + 1);
  };

  const changeYear = (direction: number) => {

    setSelectedMonths([]);
    setAnnualData(null);
    setSettings(null);
    setLoading(true);

    setYear(previous =>
      Math.min(
        9998,
        Math.max(1900, previous + direction)
      )
    );
  };


  // ========================================
  // ANNUAL SUMMARY
  // ========================================

  const currentData =
    annualData?.year === year
      ? annualData
      : null;

  const records = currentData?.fees ?? [];

  const summary = currentData?.summary;

  const pendingRecords = useMemo(
    () => records.filter(record =>
      record.status === 'due' &&
      record.selectable &&
      record.amount !== null
    ),
    [records]
  );

  const selectedRecords = useMemo(
    () => pendingRecords.filter(record =>
      selectedMonths.includes(record.month)
    ),
    [pendingRecords, selectedMonths]
  );

  const selectedTotal = useMemo(
    () => selectedRecords.reduce(
      (sum, record) =>
        sum + Math.round((record.amount ?? 0) * 100),
      0
    ) / 100,
    [selectedRecords]
  );


  // ========================================
  // PAYMENT CALCULATOR
  // ========================================

  const toggleMonth = (record: AnnualFeeRecord) => {

    if (
      record.status !== 'due' ||
      !record.selectable
    ) {
      return;
    }

    setSelectedMonths(previous =>
      previous.includes(record.month)
        ? previous.filter(
          month => month !== record.month
        )
        : [...previous, record.month]
    );
  };

  const selectAllPending = () => {

    setSelectedMonths(
      pendingRecords.map(record => record.month)
    );
  };

  const clearSelection = () => {
    setSelectedMonths([]);
  };


  // ========================================
  // PAYMENT DETAILS AND WHATSAPP
  // ========================================

  const whatsappNumber =
    (settings?.admin_whatsapp ?? '')
      .replace(/\D/g, '');

  const normalizedWhatsapp =
    whatsappNumber.length === 10
      ? `91${whatsappNumber}`
      : whatsappNumber;

  const validWhatsapp =
    /^[1-9]\d{9,14}$/.test(normalizedWhatsapp);

  const hasPaymentDetails = Boolean(
    settings?.upi_id ||
    settings?.qr_image_url ||
    (
      settings?.account_number &&
      settings?.ifsc_code
    )
  );

  const sendPaymentMessage = async () => {

    if (selectedRecords.length === 0) {
      setError(
        'Please select at least one pending month before sending payment details.'
      );
      return;
    }

    if (!validWhatsapp) {

      setError(
        'Admin WhatsApp number is not configured correctly.'
      );

      return;
    }

    const monthsText = selectedRecords
      .map(record =>
        `${getFeeMonthName(record.month)} ${year}`
      )
      .join(', ');

    const message = [
      'Salaam,',
      '',
      'Vajihi Scout Mumbra - Fee Payment',
      '',
      `Member: ${user?.name ?? 'Member'}`,
      `Fee Year: ${year}`,
      `Selected Months: ${monthsText || 'Not selected'}`,
      `Calculated Amount: ${formatFeeAmount(selectedTotal)}`,
      '',
      'Please verify my payment after I share the payment screenshot.',
      '',
      'Thank you.',
    ].join('\n');

    const url =
      `https://wa.me/${normalizedWhatsapp}` +
      `?text=${encodeURIComponent(message)}`;

    try {

      await Linking.openURL(url);

    } catch {

      setError(
        'Unable to open WhatsApp. Please contact the Admin manually.'
      );
    }
  };


  // ========================================
  // STATUS HELPERS
  // ========================================

  const getStatusLabel = (
    record: AnnualFeeRecord
  ) => {

    switch (record.status) {

      case 'paid':
        return 'Paid';

      case 'due':
        return 'Pending';

      case 'deleted':
        return 'Deleted';

      default:
        return 'N/A';
    }
  };

  const getStatusColors = (
    record: AnnualFeeRecord
  ) => {

    switch (record.status) {

      case 'paid':
        return {
          backgroundColor: '#DCFCE7',
          color: '#047857',
        };

      case 'due':
        return {
          backgroundColor: '#FEE2E2',
          color: '#B91C1C',
        };

      case 'deleted':
        return {
          backgroundColor: '#FEF3C7',
          color: '#92400E',
        };

      default:
        return {
          backgroundColor: '#E5E7EB',
          color: '#6B7280',
        };
    }
  };


  // ========================================
  // SCREEN
  // ========================================

  return (

    <View style={styles.container}>

      <ScrollView

        showsVerticalScrollIndicator={false}

        contentContainerStyle={
          styles.scrollContent
        }

        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#5B3DF5']}
            tintColor="#5B3DF5"
          />
        }
      >

        {/* HEADER */}

        <LinearGradient
          colors={['#2B145A', '#5B3DF5']}
          style={styles.header}
        >

          <View style={styles.headerTop}>

            <View style={{ flex: 1 }}>

              <Text style={styles.headerTitle}>
                {user?.role === 'admin' ? 'Fee Record' : 'My Fee Record'}
              </Text>

              <Text style={styles.headerSubtitle}>
                Vajihi Scout Mumbra
              </Text>

            </View>

            <NotificationBell size={34} />

          </View>


          {/* YEAR SELECTOR */}

          <View style={styles.yearSelector}>

            <TouchableOpacity
              style={styles.yearButton}
              disabled={year <= 1900}
              accessibilityLabel="Previous year"
              onPress={() => changeYear(-1)}
            >

              <Ionicons
                name="chevron-back"
                size={26}
                color="#FFFFFF"
              />

            </TouchableOpacity>

            <View style={{ alignItems: 'center' }}>

              <Text style={styles.yearLabel}>
                Fee Year
              </Text>

              <Text style={styles.yearText}>
                {year}
              </Text>

            </View>

            <TouchableOpacity
              style={styles.yearButton}
              disabled={year >= 9998}
              accessibilityLabel="Next year"
              onPress={() => changeYear(1)}
            >

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#FFFFFF"
              />

            </TouchableOpacity>

          </View>

        </LinearGradient>


        {/* ADMIN / FEE MANAGER ACCESS */}

        {canManageFees && (

          <TouchableOpacity
            style={styles.manageButton}
            onPress={() =>
              router.push('../admin/manage-fees')
            }
          >

            <View style={styles.manageIcon}>

              <Ionicons
                name="people-outline"
                size={24}
                color="#FFFFFF"
              />

            </View>

            <View style={{ flex: 1 }}>

              <Text style={styles.manageTitle}>
                Manage Fees
              </Text>

              <Text style={styles.manageSubtitle}>
                View and manage organization fees
              </Text>

            </View>

            <Ionicons
              name="chevron-forward"
              size={22}
              color="#5B3DF5"
            />

          </TouchableOpacity>

        )}


        {/* ERROR MESSAGE */}

        {!!error && (

          <View style={styles.errorCard}>

            <Text style={styles.errorText}>
              {error}
            </Text>

            <TouchableOpacity
              onPress={onRefresh}
            >

              <Text style={styles.retryText}>
                Refresh
              </Text>

            </TouchableOpacity>

          </View>

        )}


        {/* LOADING STATE */}

        {loading ? (

          <View style={styles.loadingContainer}>

            <ActivityIndicator
              size="large"
              color="#5B3DF5"
            />

            <Text style={styles.loadingText}>
              Loading annual fee records...
            </Text>

          </View>

        ) : currentData && summary ? (

          <>

            {/* UNCONFIGURED FEES */}

            {!currentData.configured && (

              <View style={styles.noticeCard}>

                <Ionicons
                  name="information-circle-outline"
                  size={24}
                  color="#92400E"
                />

                <Text style={styles.noticeText}>
                  Fee settings have not been configured
                  by the Admin yet.
                </Text>

              </View>

            )}


            {/* ANNUAL SUMMARY */}

            <View style={styles.summaryContainer}>

              <LinearGradient
                colors={['#059669', '#10B981']}
                style={styles.summaryCard}
              >

                <Ionicons
                  name="wallet-outline"
                  size={28}
                  color="#FFFFFF"
                />

                <Text style={styles.summaryLabel}>
                  Paid this year
                </Text>

                <Text
                  style={styles.summaryAmount}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatFeeAmount(summary.total_paid)}
                </Text>

                <Text style={styles.summarySubtitle}>
                  {summary.paid_months} months paid
                </Text>

              </LinearGradient>

              <LinearGradient
                colors={['#DC2626', '#F87171']}
                style={styles.summaryCard}
              >

                <Ionicons
                  name="time-outline"
                  size={28}
                  color="#FFFFFF"
                />

                <Text style={styles.summaryLabel}>
                  Pending this year
                </Text>

                <Text
                  style={styles.summaryAmount}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatFeeAmount(summary.total_pending)}
                </Text>

                <Text style={styles.summarySubtitle}>
                  {summary.pending_months} months pending
                </Text>

              </LinearGradient>

            </View>


            {/* TOTAL ANNUAL FEES */}

            <View style={styles.card}>

              <View style={styles.totalRow}>

                <Text style={styles.secondaryText}>
                  Total annual fees
                </Text>

                <Text style={styles.totalAmount}>
                  {formatFeeAmount(summary.total_amount)}
                </Text>

              </View>

              <View style={styles.separator} />

              <View style={styles.totalRow}>

                <Text style={styles.secondaryText}>
                  Outstanding through current month
                </Text>

                <Text style={styles.outstandingAmount}>
                  {formatFeeAmount(summary.total_outstanding)}
                </Text>

              </View>

            </View>


            {/* MONTHLY RECORDS */}

            <View style={styles.card}>

              <Text style={styles.sectionTitle}>
                Monthly Fee Records
              </Text>

              <Text style={styles.sectionSubtitle}>
                January - December {year}
              </Text>

              <View style={styles.tableHeader}>

                <Text style={[
                  styles.tableHeaderText,
                  { flex: 1 },
                ]}>
                  Month
                </Text>

                <Text style={[
                  styles.tableHeaderText,
                  styles.amountColumn,
                ]}>
                  Amount
                </Text>

                <Text style={[
                  styles.tableHeaderText,
                  styles.statusColumn,
                ]}>
                  Status
                </Text>

              </View>

              {records.map(record => {

                const statusColors =
                  getStatusColors(record);

                return (

                  <View
                    key={record.month}
                    style={styles.tableRow}
                  >

                    <View style={{ flex: 1 }}>

                      <Text style={styles.monthText}>
                        {getFeeMonthName(record.month)}
                      </Text>

                      {record.status === 'paid' &&
                        !!record.paid_date && (

                          <Text style={styles.recordNote}>
                            Paid: {record.paid_date}
                          </Text>

                        )}

                      {record.status === 'due' &&
                        !record.generated && (

                          <Text style={styles.recordNote}>
                            Projected fee
                          </Text>

                        )}

                    </View>

                    <Text style={[
                      styles.monthAmount,
                      styles.amountColumn,
                    ]}>

                      {record.status === 'deleted' ||
                        record.status === 'not_applicable'
                        ? '—'
                        : formatFeeAmount(record.amount)}

                    </Text>

                    <View style={styles.statusColumn}>

                      <View style={[
                        styles.statusBadge,
                        {
                          backgroundColor:
                            statusColors.backgroundColor,
                        },
                      ]}>

                        <Text style={[
                          styles.statusText,
                          { color: statusColors.color },
                        ]}>

                          {getStatusLabel(record)}

                        </Text>

                      </View>

                    </View>

                  </View>

                );
              })}

              <Text style={styles.helperText}>
                Projected fees are calculated from the
                configured fee rates and may change
                for future unpaid months.
              </Text>

            </View>


            {/* PAYMENT CALCULATOR */}

            {currentData.configured && (

              <View style={styles.card}>

                <Text style={styles.sectionTitle}>
                  Payment Calculator
                </Text>

                <Text style={styles.sectionSubtitle}>
                  Select any pending months you wish
                  to pay for.
                </Text>

                {pendingRecords.length === 0 ? (

                  <View style={styles.emptyState}>

                    <Ionicons
                      name="checkmark-circle-outline"
                      size={44}
                      color="#059669"
                    />

                    <Text style={styles.emptyTitle}>
                      No pending fees
                    </Text>

                    <Text style={styles.helperText}>
                      There are no selectable pending
                      months for this year.
                    </Text>

                  </View>

                ) : (

                  <>

                    <View style={styles.selectionActions}>

                      <TouchableOpacity
                        onPress={selectAllPending}
                      >

                        <Text style={styles.actionText}>
                          Select all pending
                        </Text>

                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={clearSelection}
                      >

                        <Text style={styles.clearText}>
                          Clear
                        </Text>

                      </TouchableOpacity>

                    </View>

                    <View style={styles.monthGrid}>

                      {pendingRecords.map(record => {

                        const isSelected =
                          selectedMonths.includes(
                            record.month
                          );

                        return (

                          <TouchableOpacity

                            key={record.month}

                            accessibilityRole="checkbox"

                            accessibilityState={{
                              checked: isSelected,
                            }}

                            onPress={() =>
                              toggleMonth(record)
                            }

                            style={[
                              styles.monthOption,
                              isSelected &&
                              styles.monthOptionSelected,
                            ]}
                          >

                            <View style={styles.monthOptionTop}>

                              <Ionicons
                                name={
                                  isSelected
                                    ? 'checkbox'
                                    : 'square-outline'
                                }
                                size={21}
                                color={
                                  isSelected
                                    ? '#5B3DF5'
                                    : '#9CA3AF'
                                }
                              />

                              <Text style={styles.optionMonth}>
                                {getFeeMonthName(
                                  record.month
                                ).slice(0, 3)}
                              </Text>

                            </View>

                            <Text style={styles.optionAmount}>
                              {formatFeeAmount(record.amount)}
                            </Text>

                          </TouchableOpacity>

                        );
                      })}

                    </View>

                    <View style={styles.calculatorTotal}>

                      <Text style={styles.calculatorLabel}>
                        {selectedRecords.length} months selected
                      </Text>

                      <Text style={styles.calculatorAmount}>
                        {formatFeeAmount(selectedTotal)}
                      </Text>

                      <Text style={styles.helperText}>
                        This is a calculation only.
                        Selecting months does not mark
                        them as paid.
                      </Text>

                    </View>

                  </>

                )}

              </View>

            )}


            {/* PAYMENT DETAILS */}

            {currentData.configured && settings && (

              <View style={styles.card}>

                <Text style={styles.sectionTitle}>
                  Payment Details
                </Text>

                <Text style={styles.sectionSubtitle}>
                  Use the official payment details
                  provided by the Admin.
                </Text>

                {!hasPaymentDetails && (

                  <View style={styles.noticeCard}>

                    <Text style={styles.noticeText}>
                      Payment details have not been
                      configured. Please contact the Admin.
                    </Text>

                  </View>

                )}


                {/* BANK DETAILS */}

                {!!settings.account_number &&
                  !!settings.ifsc_code && (

                    <View style={styles.paymentSection}>

                      <View style={styles.paymentHeading}>

                        <Ionicons
                          name="business-outline"
                          size={23}
                          color="#5B3DF5"
                        />

                        <Text style={styles.paymentTitle}>
                          Bank Transfer
                        </Text>

                      </View>

                      <Text style={styles.detailLabel}>
                        Bank Name
                      </Text>

                      <Text
                        selectable
                        style={styles.detailValue}
                      >
                        {settings.bank_name || 'Not provided'}
                      </Text>

                      <Text style={styles.detailLabel}>
                        Account Name
                      </Text>

                      <Text
                        selectable
                        style={styles.detailValue}
                      >
                        {settings.account_name || 'Not provided'}
                      </Text>

                      <Text style={styles.detailLabel}>
                        Account Number
                      </Text>

                      <Text
                        selectable
                        style={styles.detailValue}
                      >
                        {settings.account_number}
                      </Text>

                      <Text style={styles.detailLabel}>
                        IFSC Code
                      </Text>

                      <Text
                        selectable
                        style={styles.detailValue}
                      >
                        {settings.ifsc_code}
                      </Text>

                    </View>

                  )}


                {/* UPI DETAILS */}

                {(!!settings.upi_id ||
                  !!settings.qr_image_url) && (

                    <View style={styles.paymentSection}>

                      <View style={styles.paymentHeading}>

                        <Ionicons
                          name="qr-code-outline"
                          size={23}
                          color="#5B3DF5"
                        />

                        <Text style={styles.paymentTitle}>
                          UPI Payment
                        </Text>

                      </View>

                      {!!settings.upi_id && (

                        <>

                          <Text style={styles.detailLabel}>
                            UPI ID
                          </Text>

                          <Text
                            selectable
                            style={styles.detailValue}
                          >
                            {settings.upi_id}
                          </Text>

                        </>

                      )}

                      {!!settings.qr_image_url && (

                        <View style={styles.qrContainer}>

                          <Image
                            source={{
                              uri: settings.qr_image_url,
                            }}
                            style={styles.qrImage}
                            resizeMode="contain"
                            accessibilityLabel="Official payment QR code"
                          />

                          <Text style={styles.helperText}>
                            Scan using your UPI application.
                            Verify the recipient before paying.
                          </Text>

                        </View>

                      )}

                    </View>

                  )}


                {/* PAYMENT INSTRUCTIONS */}

                <View style={styles.instructions}>

                  <Text style={styles.instructionsTitle}>
                    How to complete your payment
                  </Text>

                  <Text style={styles.instructionText}>
                    1. Select your pending months.
                  </Text>

                  <Text style={styles.instructionText}>
                    2. Check the calculated amount.
                  </Text>

                  <Text style={styles.instructionText}>
                    3. Pay using the official bank or UPI details.
                  </Text>

                  <Text style={styles.instructionText}>
                    4. Share your payment screenshot with
                    the Admin on WhatsApp.
                  </Text>

                  <Text style={styles.instructionText}>
                    5. Wait for payment verification.
                  </Text>

                </View>


                {/* WHATSAPP CONTACT */}

                {validWhatsapp ? (

                  <>

                    <Text style={styles.detailLabel}>
                      Admin WhatsApp
                    </Text>

                    <Text
                      selectable
                      style={styles.detailValue}
                    >
                      +{normalizedWhatsapp}
                    </Text>

                    <TouchableOpacity
                      style={styles.whatsappButton}
                      onPress={sendPaymentMessage}
                    >

                      <Ionicons
                        name="logo-whatsapp"
                        size={24}
                        color="#FFFFFF"
                      />

                      <Text style={styles.whatsappText}>
                        Send Payment Screenshot
                      </Text>

                    </TouchableOpacity>

                    <Text style={styles.helperText}>
                      WhatsApp opens with your selected
                      months and calculated amount.
                      Attach your screenshot manually.
                    </Text>

                  </>

                ) : (

                  <Text style={styles.helperText}>
                    Admin WhatsApp contact is not
                    configured. Please contact the
                    organization directly.
                  </Text>

                )}

              </View>

            )}

          </>

        ) : !error ? (

          <View style={styles.card}>

            <Text style={styles.secondaryText}>
              No annual fee records available.
            </Text>

          </View>

        ) : null}

      </ScrollView>

    </View>

  );
}


// ========================================
// STYLES
// ========================================

const styles = StyleSheet.create({

  container: {
    flex: 1,
    backgroundColor: '#F5F6FA',
  },

  scrollContent: {
    paddingBottom: 120,
  },

  header: {
    paddingTop: 70,
    paddingHorizontal: 22,
    paddingBottom: 28,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },

  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  headerTitle: {
    color: '#FFFFFF',
    fontSize: 29,
    fontWeight: '800',
  },

  headerSubtitle: {
    color: '#E5D9FF',
    fontSize: 14,
    marginTop: 7,
  },

  yearSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 20,
    padding: 12,
    marginTop: 24,
  },

  yearButton: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 14,
  },

  yearLabel: {
    color: '#DDD6FE',
    fontSize: 12,
  },

  yearText: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
  },

  manageButton: {
    marginHorizontal: 18,
    marginTop: 18,
    padding: 16,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    elevation: 3,
  },

  manageIcon: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: '#5B3DF5',
    alignItems: 'center',
    justifyContent: 'center',
  },

  manageTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#312E81',
  },

  manageSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 4,
  },

  summaryContainer: {
    flexDirection: 'row',
    marginHorizontal: 18,
    marginTop: 18,
    gap: 12,
  },

  summaryCard: {
    flex: 1,
    borderRadius: 22,
    padding: 16,
    minWidth: 0,
    elevation: 4,
  },

  summaryLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    marginTop: 12,
  },

  summaryAmount: {
    color: '#FFFFFF',
    fontSize: 27,
    fontWeight: '800',
    marginTop: 5,
  },

  summarySubtitle: {
    color: '#FFFFFF',
    fontSize: 11,
    marginTop: 6,
  },

  card: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 18,
    marginTop: 18,
    padding: 18,
    borderRadius: 22,
    shadowColor: '#000000',
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },

  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },

  secondaryText: {
    flex: 1,
    fontSize: 13,
    color: '#6B7280',
  },

  totalAmount: {
    fontSize: 18,
    fontWeight: '800',
    color: '#312E81',
  },

  outstandingAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: '#DC2626',
  },

  separator: {
    height: 1,
    backgroundColor: '#F0F0F5',
    marginVertical: 14,
  },

  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#16162E',
  },

  sectionSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 6,
    lineHeight: 20,
  },

  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F0FF',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 13,
    marginTop: 18,
  },

  tableHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B3DF5',
  },

  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F5',
  },

  monthText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1F2937',
  },

  monthAmount: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },

  amountColumn: {
    width: 80,
    textAlign: 'right',
    marginRight: 10,
  },

  statusColumn: {
    width: 72,
    textAlign: 'center',
  },

  statusBadge: {
    borderRadius: 20,
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: 'center',
  },

  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },

  recordNote: {
    fontSize: 10,
    color: '#6B7280',
    marginTop: 5,
  },

  selectionActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 15,
  },

  actionText: {
    color: '#5B3DF5',
    fontSize: 13,
    fontWeight: '700',
  },

  clearText: {
    color: '#6B7280',
    fontSize: 13,
    fontWeight: '600',
  },

  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },

  monthOption: {
    width: '31.5%',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    padding: 11,
    marginBottom: 10,
    backgroundColor: '#FAFAFC',
  },

  monthOptionSelected: {
    borderColor: '#7C3AED',
    backgroundColor: '#F3EDFF',
  },

  monthOptionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },

  optionMonth: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
  },

  optionAmount: {
    color: '#5B3DF5',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 10,
  },

  calculatorTotal: {
    backgroundColor: '#F3EDFF',
    padding: 18,
    borderRadius: 18,
    marginTop: 10,
  },

  calculatorLabel: {
    fontSize: 13,
    color: '#6D28D9',
    fontWeight: '600',
  },

  calculatorAmount: {
    fontSize: 32,
    fontWeight: '800',
    color: '#5B3DF5',
    marginTop: 6,
  },

  helperText: {
    color: '#6B7280',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 10,
  },

  paymentSection: {
    backgroundColor: '#F8F7FF',
    borderRadius: 16,
    padding: 16,
    marginTop: 18,
  },

  paymentHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },

  paymentTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#312E81',
  },

  detailLabel: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 13,
  },

  detailValue: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F2937',
    marginTop: 4,
  },

  qrContainer: {
    alignItems: 'center',
    marginTop: 16,
  },

  qrImage: {
    width: 200,
    height: 200,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
  },

  instructions: {
    backgroundColor: '#F9FAFB',
    padding: 15,
    borderRadius: 14,
    marginTop: 18,
  },

  instructionsTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 8,
  },

  instructionText: {
    fontSize: 13,
    lineHeight: 21,
    color: '#6B7280',
    marginTop: 5,
  },

  whatsappButton: {
    backgroundColor: '#16A34A',
    borderRadius: 15,
    padding: 16,
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },

  whatsappText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1,
  },

  loadingContainer: {
    paddingVertical: 65,
    alignItems: 'center',
  },

  loadingText: {
    color: '#6B7280',
    fontSize: 14,
    marginTop: 14,
  },

  errorCard: {
    backgroundColor: '#FEE2E2',
    marginHorizontal: 18,
    marginTop: 18,
    padding: 16,
    borderRadius: 14,
  },

  errorText: {
    color: '#B91C1C',
    fontSize: 13,
    lineHeight: 20,
  },

  retryText: {
    color: '#B91C1C',
    fontWeight: '700',
    marginTop: 12,
  },

  noticeCard: {
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    padding: 14,
    margin: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  noticeText: {
    flex: 1,
    color: '#92400E',
    fontSize: 13,
    lineHeight: 20,
  },

  emptyState: {
    alignItems: 'center',
    paddingVertical: 25,
  },

  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#047857',
    marginTop: 12,
  },

});
