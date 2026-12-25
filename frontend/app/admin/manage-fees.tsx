import React, {
  useState,
  useCallback,
  useMemo,
  useRef,
} from 'react';

import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';

import { Stack, useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../../services/api';
import { LinearGradient } from 'expo-linear-gradient';

import { useAuth } from '../../contexts/AuthContext';
import { useTheme, type AppTheme } from '../../contexts/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';

import {
  feeService,
  AnnualFeeRecord,
  DeletedFeeRecord,
  FeeAuditRecord,
  AnnualFeesResponse,
  AnnualMemberSummary,
  MemberAnnualFeesResponse,
  FeeSettings,
  UpdateFeeSettingsRequest,
  formatFeeAmount,
  getFeeMonthName,
  getCurrentFeeYear,
  getTodayIST,
  getFeeErrorMessage,
} from '../../services/FeeService';


type Tab = 'members' | 'generate' | 'settings' | 'records';

type SettingsForm = {
  monthly_amount: string;
  billing_start_month: string;
  bank_name: string;
  account_name: string;
  account_number: string;
  ifsc_code: string;
  upi_id: string;
  qr_image_url: string;
  admin_whatsapp: string;
};

type Confirmation = {
  title: string;
  message: string;
  action: (reason: string, date: string) => Promise<void>;
  reasonRequired?: boolean;
  dateRequired?: boolean;
};

const PURPLE = '#5B3DF5';

const AUDIT_TYPES = {
  restore: { label: 'Record Restored', color: '#047857', bg: '#DCFCE7', icon: 'refresh-circle-outline' },
  reverse_payment: { label: 'Payment Reversed', color: '#B45309', bg: '#FEF3C7', icon: 'arrow-undo-outline' },
  soft_delete: { label: 'Record Deleted', color: '#B91C1C', bg: '#FEE2E2', icon: 'trash-outline' },
  correct_date: { label: 'Payment Date Corrected', color: '#1D4ED8', bg: '#DBEAFE', icon: 'calendar-outline' },
} as const;
type AuditFilter = 'all' | keyof typeof AUDIT_TYPES;
const auditType = (action: string) => AUDIT_TYPES[action as keyof typeof AUDIT_TYPES] || { label: action.replace(/_/g, ' '), color: PURPLE, bg: '#EDE9FE', icon: 'time-outline' as const };
const auditMonth = (month: string) => `${getFeeMonthName(month)} ${month.slice(0, 4)}`;
const auditTime = (value?: string | null) => {
  if (!value) return 'Not recorded';
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : value + 'Z';
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) + ' IST';
};
const auditValue = (key: string, value: unknown): string => {
  if (value == null) return 'Not recorded';
  if (key === 'is_deleted') return value ? 'Deleted' : 'Active';
  if (key === 'status') return value === 'due' ? 'Pending' : value === 'paid' ? 'Paid' : String(value);
  if (key === 'amount' && typeof value === 'number') return formatFeeAmount(value);
  if (key.endsWith('_at') && typeof value === 'string') return auditTime(value);
  if (key === 'paid_date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value.slice(8, 10)} ${getFeeMonthName(value.slice(0, 7))} ${value.slice(0, 4)}`;
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};
const AUDIT_FIELDS: Record<string, string> = { is_deleted: 'Record status', status: 'Payment status', paid_date: 'Payment date', amount: 'Fee amount', verified_by_name: 'Verified by', verified_at: 'Verification time', deletion_reason: 'Deletion reason', deleted_at: 'Deletion time' };


const MONTHS = [
  'January', 'February', 'March',
  'April', 'May', 'June',
  'July', 'August', 'September',
  'October', 'November', 'December',
];

const INITIAL_SETTINGS: SettingsForm = {
  monthly_amount: '300',
  billing_start_month: '2026-01',
  bank_name: '',
  account_name: '',
  account_number: '',
  ifsc_code: '',
  upi_id: '',
  qr_image_url: '',
  admin_whatsapp: '',
};

const validPaymentDate = (value: string) => {

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value <= getTodayIST()
  );
};


export default function ManageFeesScreen() {

  const { user } = useAuth();
  const { theme, darkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const router = useRouter();
  const styles = useMemo(() => createStyles(theme, darkMode), [theme, darkMode]);
  const accent = darkMode ? theme.accent : PURPLE;

  const isAdmin = user?.role === 'admin';

  const canManageFees =
    isAdmin ||
    user?.permissions?.fees === true;


  // ========================================
  // SCREEN STATE
  // ========================================

  const [year, setYear] = useState(
    getCurrentFeeYear
  );

  const [tab, setTab] = useState<Tab>('members');

  const [dashboard, setDashboard] =
    useState<AnnualFeesResponse | null>(null);

  const [settings, setSettings] =
    useState<FeeSettings | null>(null);

  const [settingsForm, setSettingsForm] =
    useState<SettingsForm>(INITIAL_SETTINGS);

  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(true);

  const [refreshing, setRefreshing] =
    useState(false);

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState('');

  const [notice, setNotice] = useState('');


  const [generationMonth, setGenerationMonth] =
    useState(getTodayIST().slice(0, 7));

  const [confirmation, setConfirmation] =
    useState<Confirmation | null>(null);

  const [reason, setReason] = useState('');
  const [correctionDate, setCorrectionDate] = useState('');
  const [reports, setReports] = useState<{ year: number; deleted: DeletedFeeRecord[]; logs: FeeAuditRecord[] } | null>(null);
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedAudit, setExpandedAudit] = useState<string[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const operationLock = useRef(false);

  const screenRequest = useRef(0);

  const memberRequest = useRef(0);


  // ========================================
  // MEMBER PAYMENT STATE
  // ========================================

  const [selectedMember, setSelectedMember] =
    useState<AnnualMemberSummary | null>(null);

  const [memberData, setMemberData] =
    useState<MemberAnnualFeesResponse | null>(null);

  const [memberLoading, setMemberLoading] =
    useState(false);

  const [memberError, setMemberError] =
    useState('');

  const [memberNotice, setMemberNotice] =
    useState('');

  const [selectedMonths, setSelectedMonths] =
    useState<string[]>([]);

  const [paidDate, setPaidDate] = useState('');

  const modalVisible = selectedMember !== null;


  // ========================================
  // LOAD FEE SETTINGS INTO FORM
  // ========================================

  const populateSettingsForm = (
    data: FeeSettings
  ) => {

    setSettingsForm({

      monthly_amount:
        data.monthly_amount !== null &&
          data.monthly_amount !== undefined
          ? String(data.monthly_amount)
          : '300',

      billing_start_month:
        data.billing_start_month || '2026-01',

      bank_name: data.bank_name || '',

      account_name: data.account_name || '',

      account_number: data.account_number || '',

      ifsc_code: data.ifsc_code || '',

      upi_id: data.upi_id || '',

      qr_image_url: data.qr_image_url || '',

      admin_whatsapp: data.admin_whatsapp || '',

    });
  };


  // ========================================
  // LOAD ANNUAL DASHBOARD
  // ========================================

  const loadDashboard = useCallback(
    async (showLoading = true) => {

      if (!canManageFees || !user?.user_id) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const requestId = ++screenRequest.current;

      if (showLoading) {
        setLoading(true);
      }

      setError('');

      try {

        const [annualResponse, settingsResponse] =
          await Promise.all([
            feeService.getAnnualSummary(year),
            feeService.getFeeSettings(),
          ]);

        if (
          requestId !== screenRequest.current
        ) {
          return;
        }

        setDashboard(annualResponse);
        setSettings(settingsResponse);

        populateSettingsForm(settingsResponse);

      } catch (err) {

        if (
          requestId === screenRequest.current
        ) {

          setDashboard(null);
          setSettings(null);
          setError(getFeeErrorMessage(err));

        }

      } finally {

        if (
          requestId === screenRequest.current
        ) {

          setLoading(false);
          setRefreshing(false);

        }
      }

    }, [year, canManageFees, user?.user_id]
  );


  const reloadScreen = useCallback(() => {
    setReports(null);
    setAuditFilter('all');
    setAuditSearch('');
    setExpandedAudit([]);
    setSelectedMember(null);
    setMemberData(null);
    setSelectedMonths([]);
    setConfirmation(null);
    setNotice('');

    void loadDashboard();

  }, [loadDashboard]);

  useFocusEffect(useCallback(() => {
    reloadScreen();
    return () => {
      screenRequest.current += 1;
      memberRequest.current += 1;
    };
  }, [reloadScreen]));

  // ========================================
  // YEAR AND REFRESH
  // ========================================

  const changeYear = (direction: number) => {

    if (busy || modalVisible) return;

    const nextYear = Math.max(
      1900,
      Math.min(9998, year + direction)
    );

    if (nextYear === year) return;

    screenRequest.current += 1;

    setDashboard(null);
    setNotice('');
    setError('');
    setSearch('');
    setLoading(true);

    setGenerationMonth(`${nextYear}-01`);

    setYear(nextYear);
  };


  const onRefresh = () => {

    if (busy) return;

    setRefreshing(true);
    reloadScreen();
  };


  // ========================================
  // MEMBER SEARCH
  // ========================================

  const filteredMembers = useMemo(() => {

    if (dashboard?.year !== year) {
      return [];
    }

    const query = search.trim().toLowerCase();

    return dashboard.members.filter(member => {

      return (
        member.name.toLowerCase().includes(query) ||
        String(member.its_no || '')
          .toLowerCase()
          .includes(query)
      );

    });

  }, [dashboard, search, year]);


  // ========================================
  // LOAD INDIVIDUAL MEMBER RECORDS
  // ========================================

  const loadMember = async (
    member: AnnualMemberSummary
  ) => {

    const requestId = ++memberRequest.current;

    setMemberLoading(true);
    setMemberError('');
    setMemberData(null);
    setSelectedMonths([]);

    try {

      const response =
        await feeService.getMemberAnnualFees(
          member.user_id,
          year
        );

      if (
        requestId !== memberRequest.current
      ) {
        return;
      }

      setMemberData(response);

    } catch (err) {

      if (
        requestId === memberRequest.current
      ) {
        setMemberError(getFeeErrorMessage(err));
      }

    } finally {

      if (
        requestId === memberRequest.current
      ) {
        setMemberLoading(false);
      }

    }
  };


  const openMember = (
    member: AnnualMemberSummary
  ) => {

    if (busy) return;

    setSelectedMember(member);
    setMemberNotice('');
    setPaidDate('');

    void loadMember(member);
  };


  const closeMember = () => {

    if (busy) return;

    memberRequest.current += 1;

    setSelectedMember(null);
    setMemberData(null);
    setSelectedMonths([]);
    setMemberError('');
    setMemberNotice('');
    setConfirmation(null);
  };


  // ========================================
  // PAYMENT SELECTION AND CALCULATOR
  // ========================================

  const pendingRecords = useMemo(() => {

    return (memberData?.fees || []).filter(
      record =>
        record.status === 'due' &&
        record.selectable &&
        record.amount !== null
    );

  }, [memberData]);


  const selectedRecords = useMemo(() => {

    return pendingRecords.filter(
      record => selectedMonths.includes(
        record.month
      )
    );

  }, [pendingRecords, selectedMonths]);


  const selectedTotal = useMemo(() => {

    return selectedRecords.reduce(
      (sum, record) =>
        sum + Math.round(
          (record.amount || 0) * 100
        ),
      0
    ) / 100;

  }, [selectedRecords]);


  const requiresGeneration =
    selectedRecords.some(
      record => !record.generated
    );


  const toggleMonth = (month: string) => {

    if (busy) return;

    setSelectedMonths(previous =>

      previous.includes(month)

        ? previous.filter(
          value => value !== month
        )

        : [...previous, month]

    );
  };


  const selectAllPending = () => {

    if (busy) return;

    setSelectedMonths(
      pendingRecords.map(record => record.month)
    );
  };


  // ========================================
  // CONFIRMATION AND OPERATION LOCK
  // ========================================

  const executeConfirmation = async () => {

    if (
      !confirmation ||
      operationLock.current
    ) {
      return;
    }

    if (confirmation.reasonRequired && (reason.trim().length < 5 || reason.trim().length > 500)) return;
    if (confirmation.dateRequired && !validPaymentDate(correctionDate)) return;
    const action = confirmation.action;

    operationLock.current = true;

    setConfirmation(null);
    setBusy(true);

    try {

      await action(reason.trim(), correctionDate);

    } catch (err) {

      const message = getFeeErrorMessage(err);

      if (modalVisible) {
        setMemberError(message);
      } else {
        setError(message);
      }

    } finally {

      operationLock.current = false;
      setBusy(false);

    }
  };


  // ========================================
  // GENERATE MISSING SELECTED MONTHS
  // ========================================

  const prepareSelectedMonths = () => {

    if (
      !selectedMember ||
      !selectedRecords.length ||
      busy
    ) {
      return;
    }

    const member = selectedMember;

    const missingMonths = selectedRecords
      .filter(record => !record.generated)
      .map(record => record.month);

    if (!missingMonths.length) return;

    setConfirmation({

      title: 'Generate Required Fee Records',

      message:
        `Generate missing records for ` +
        `${missingMonths.length} selected month(s)?\n\n` +
        `This creates records for all eligible ` +
        `members in those months. Existing records ` +
        `will not be overwritten.\n\n` +
        `No payment will be marked as paid.`,

      action: async () => {

        setMemberError('');
        setMemberNotice('');

        try {

          for (const month of missingMonths) {

            await feeService.generateMonthlyFees(
              month
            );

          }

          setMemberNotice(
            'Required records generated. ' +
            'Please select the months again and ' +
            'confirm the refreshed amounts.'
          );

        } finally {

          await loadMember(member);
          await loadDashboard(false);

        }
      },

    });
  };


  // ========================================
  // VERIFY MULTIPLE MONTH PAYMENTS
  // ========================================

  const verifyPayment = () => {

    if (
      !selectedMember ||
      !memberData ||
      busy
    ) {
      return;
    }

    setMemberError('');
    setMemberNotice('');

    if (
      selectedMember.is_former_member ||
      memberData.is_former_member
    ) {

      setMemberError(
        'Payments cannot be verified for ' +
        'former or inactive members here.'
      );

      return;
    }

    if (!selectedRecords.length) {

      setMemberError(
        'Please select at least one pending month.'
      );

      return;
    }

    if (requiresGeneration) {

      setMemberError(
        'Generate the selected missing records ' +
        'before verifying payment.'
      );

      return;
    }

    if (!validPaymentDate(paidDate)) {

      setMemberError(
        'Enter a valid payment date in YYYY-MM-DD ' +
        'format. Future dates are not allowed.'
      );

      return;
    }

    const member = selectedMember;

    const months = selectedRecords
      .map(record => record.month)
      .sort();

    const expectedTotal = selectedTotal;

    const paymentDate = paidDate;

    setConfirmation({

      title: 'Confirm Payment Verification',

      message:
        `Member: ${member.name}\n\n` +
        `Months: ${months.map(getFeeMonthName).join(', ')}\n\n` +
        `Amount: ${formatFeeAmount(expectedTotal)}\n` +
        `Payment date: ${paymentDate}\n\n` +
        `Confirm only after checking the actual ` +
        `payment received by the organization.`,

      action: async () => {

        // Refresh before saving to reduce the risk
        // of verifying stale records or amounts.

        const latest =
          await feeService.getMemberAnnualFees(
            member.user_id,
            year
          );

        const latestRecords = latest.fees.filter(
          record => months.includes(record.month)
        );

        const latestTotal = latestRecords.reduce(
          (sum, record) =>
            sum + Math.round(
              (record.amount || 0) * 100
            ),
          0
        ) / 100;

        const changed =
          latest.is_former_member ||
          latestRecords.length !== months.length ||
          latestRecords.some(
            record =>
              record.status !== 'due' ||
              !record.generated ||
              !record.selectable
          ) ||
          latestTotal !== expectedTotal;

        if (changed) {

          setMemberData(latest);
          setSelectedMonths([]);

          throw new Error(
            'Fee records or amounts have changed. ' +
            'Please review and select the months again.'
          );

        }

        try {

          const result =
            await feeService.markMultipleFeesPaid({

              user_id: member.user_id,

              months,

              paid_date: paymentDate,

            });

          if (result.partial_success) {

            setMemberNotice(
              `${result.paid_count} month(s) verified. ` +
              `Amount: ${formatFeeAmount(result.total_amount)}. ` +
              `Unsuccessful months: ` +
              `${result.failed_months.join(', ')}. ` +
              `Review the updated records before retrying.`
            );

          } else {

            setMemberNotice(
              `Payment verified successfully. ` +
              `${result.paid_count} month(s), ` +
              `${formatFeeAmount(result.total_amount)}.`
            );

          }

          setPaidDate('');

        } catch (err) {

          throw new Error(
            getFeeErrorMessage(err) +
            '\nReview refreshed records before retrying.'
          );

        } finally {

          await loadMember(member);
          await loadDashboard(false);

        }

      },

    });
  };


  // ========================================
  // GENERATE MONTHLY OR ANNUAL FEES
  // ========================================

  const generateFees = (
    mode: 'monthly' | 'annual'
  ) => {

    if (!settings?.configured || busy) {

      setError(
        'Configure fee settings before generating fees.'
      );

      return;
    }

    if (
      mode === 'monthly' &&
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(
        generationMonth
      )
    ) {

      setError('Please select a valid month.');
      return;

    }

    if (
      mode === 'monthly' &&
      settings.billing_start_month &&
      generationMonth < settings.billing_start_month
    ) {

      setError(
        'This month is before the official billing start.'
      );

      return;
    }

    if (
      mode === 'annual' &&
      settings.billing_start_month &&
      `${year}-12` < settings.billing_start_month
    ) {

      setError(
        'This year is before the official billing start.'
      );

      return;
    }

    const period =
      mode === 'annual'
        ? String(year)
        : `${getFeeMonthName(generationMonth)} ` +
        generationMonth.slice(0, 4);

    setConfirmation({

      title: 'Confirm Fee Generation',

      message:
        `Generate missing fee records for ${period}?\n\n` +
        `The backend will use the configured fee ` +
        `rate history. Existing records will not ` +
        `be overwritten.`,

      action: async () => {

        setError('');
        setNotice('');

        try {

          const result =
            mode === 'annual'

              ? await feeService.generateAnnualFees(
                year
              )

              : await feeService.generateMonthlyFees(
                generationMonth
              );

          setNotice(
            result.message ||
            'Fee records generated successfully.'
          );

        } finally {

          await loadDashboard(false);

        }

      },

    });
  };


  // ========================================
  // ADMIN SETTINGS
  // ========================================

  const updateForm = (
    field: keyof SettingsForm,
    value: string
  ) => {

    setSettingsForm(previous => ({
      ...previous,
      [field]: value,
    }));
  };


  const saveSettings = () => {

    if (!isAdmin || busy || !settings) {
      return;
    }

    setError('');
    setNotice('');

    const amountText =
      settingsForm.monthly_amount.trim();

    const amount = Number(amountText);

    if (
      !/^\d+(\.\d{1,2})?$/.test(amountText) ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {

      setError(
        'Enter a valid monthly fee greater than zero.'
      );

      return;
    }

    const billingStart =
      settingsForm.billing_start_month.trim();

    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(
        billingStart
      )
    ) {

      setError(
        'Billing start must use YYYY-MM format.'
      );

      return;
    }

    const accountNumber =
      settingsForm.account_number.trim();

    const ifsc =
      settingsForm.ifsc_code.trim().toUpperCase();

    if (accountNumber || ifsc) {

      if (
        !/^\d{6,30}$/.test(accountNumber) ||
        !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)
      ) {

        setError(
          'Enter a valid account number and IFSC code.'
        );

        return;
      }

      if (
        !settingsForm.bank_name.trim() ||
        !settingsForm.account_name.trim()
      ) {

        setError(
          'Bank name and account holder name are required.'
        );

        return;
      }
    }

    const upiId = settingsForm.upi_id.trim();

    if (
      upiId &&
      !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(
        upiId
      )
    ) {

      setError('Enter a valid UPI ID.');
      return;

    }

    const qrUrl =
      settingsForm.qr_image_url.trim();

    if (
      qrUrl &&
      !/^https?:\/\/[^\s]+$/i.test(qrUrl)
    ) {

      setError(
        'QR image must be a valid HTTP or HTTPS URL.'
      );

      return;
    }

    let whatsapp =
      settingsForm.admin_whatsapp
        .replace(/\D/g, '');

    if (whatsapp.length === 10) {
      whatsapp = `91${whatsapp}`;
    }

    if (
      whatsapp &&
      !/^[1-9]\d{9,14}$/.test(whatsapp)
    ) {

      setError('Enter a valid WhatsApp number.');
      return;

    }

    const data: UpdateFeeSettingsRequest = {

      monthly_amount: amount,

      bank_name:
        settingsForm.bank_name.trim() || null,

      account_name:
        settingsForm.account_name.trim() || null,

      account_number: accountNumber || null,

      ifsc_code: ifsc || null,

      upi_id: upiId || null,

      qr_image_url: qrUrl || null,

      admin_whatsapp: whatsapp || null,

    };

    if (!settings.configured) {

      data.billing_start_month = billingStart;

    }

    const message = !settings.configured

      ? `Initialize the monthly fee at ` +
      `${formatFeeAmount(amount)} from ${billingStart}?\n\n` +
      `The official billing start cannot be ` +
      `changed through normal settings afterward.`

      : `Save the fee settings?\n\n` +
      `Monthly fee: ${formatFeeAmount(amount)}.\n\n` +
      `Any rate change applies to future months ` +
      `according to the backend's rate history. ` +
      `Historical and paid amounts remain unchanged.`;

    setConfirmation({

      title: 'Confirm Fee Settings',

      message,

      action: async () => {

        await feeService.updateFeeSettings(data);

        setNotice(
          'Fee settings saved successfully.'
        );

        await loadDashboard(false);

      },

    });
  };


  // ========================================
  // SEND REMINDERS
  // ========================================

  const sendReminders = () => {

    if (busy) return;

    setConfirmation({

      title: 'Send Fee Reminders',

      message:
        'Send in-app reminders for outstanding ' +
        'generated fees through the current month?\n\n' +
        'Avoid sending repeatedly because members ' +
        'may receive duplicate reminders.',

      action: async () => {

        const result =
          await feeService.sendReminders();

        setNotice(
          result.message ||
          'Fee reminders sent successfully.'
        );

      },

    });
  };


  // ========================================
  // DISPLAY HELPERS
  // ========================================

  const loadReports = async () => {
    if (!isAdmin) return;
    const [deleted, audit] = await Promise.all([
      feeService.getDeletedFees(year), feeService.getAuditHistory(year),
    ]);
    setReports({ year, deleted: deleted.records, logs: audit.logs });
  };

  const refreshReports = async () => {
    if (!isAdmin || operationLock.current) return;
    operationLock.current = true;
    setBusy(true); setReportsLoading(true); setError('');
    try { await loadReports(); }
    catch (err) { setReports(null); setError(getFeeErrorMessage(err)); }
    finally { operationLock.current = false; setBusy(false); setReportsLoading(false); }
  };

  const adminChange = (record: AnnualFeeRecord | DeletedFeeRecord, mode: 'correct_date' | 'reverse_payment' | 'delete' | 'restore') => {
    if (!isAdmin || busy || !record.fee_id) return;
    const id = record.fee_id;
    const member = selectedMember;
    const titles = { correct_date: 'Correct payment date', reverse_payment: 'Reverse payment', delete: 'Delete fee obligation', restore: 'Restore fee record' };
    setReason(''); setCorrectionDate(record.paid_date || getTodayIST());
    setMemberError(''); setMemberNotice(''); setError(''); setNotice('');
    setConfirmation({
      title: titles[mode],
      message: `${member?.name || ('member_name' in record ? record.member_name : '')}\n${record.month} — ${formatFeeAmount(record.amount)}\n\n${mode === 'delete' ? 'This removes the obligation from totals, not just the payment. The record is retained.' : mode === 'reverse_payment' ? 'This marks the fee pending again. It does not refund money.' : mode === 'restore' ? 'This restores the stored fee obligation and status.' : 'Only the payment date will be corrected.'}`,
      reasonRequired: true, dateRequired: mode === 'correct_date',
      action: async (why, date) => {
        try {
          if (mode === 'delete') await feeService.deleteFee(id, why);
          else if (mode === 'restore') await feeService.restoreFee(id, why);
          else await feeService.correctFee(id, { action: mode, reason: why, ...(mode === 'correct_date' ? { paid_date: date } : {}) });
          if (member) setMemberNotice('Fee record updated successfully.');
          else setNotice('Fee record updated successfully.');
        } finally {
          setReports(null);
          if (member) await loadMember(member);
          await loadDashboard(false);
          if (!member) await loadReports();
        }
      },
    });
  };

  const downloadReport = async () => {
    if (!isAdmin || operationLock.current) return;
    operationLock.current = true; setBusy(true); setError(''); setNotice('');
    const filename = `Vajihi_Scout_Fees_${year}.xlsx`;
    const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    try {
      if (Platform.OS === 'web') {
        const response = await api.get(`/fees/export/${year}`, { responseType: 'blob', withCredentials: true });
        const url = URL.createObjectURL(new Blob([response.data], { type: mime }));
        const link = document.createElement('a');
        link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        setNotice('Excel download requested.');
      } else {
        const token = await AsyncStorage.getItem('session_token');
        if (!token || !FileSystem.cacheDirectory || !api.defaults.baseURL) throw new Error('Session or download location unavailable.');
        if (!(await Sharing.isAvailableAsync())) throw new Error('File sharing is unavailable on this device.');
        const path = FileSystem.cacheDirectory + filename;
        try {
          const result = await FileSystem.downloadAsync(`${api.defaults.baseURL}/fees/export/${year}`, path, { headers: { Authorization: `Bearer ${token}` } });
          if (result.status !== 200) throw new Error(`Export failed (HTTP ${result.status}).`);
          await Sharing.shareAsync(result.uri, { mimeType: mime, UTI: 'org.openxmlformats.spreadsheetml.sheet', dialogTitle: filename });
        } finally { await FileSystem.deleteAsync(path, { idempotent: true }); }
      }
    } catch (err) { setError(getFeeErrorMessage(err)); }
    finally { operationLock.current = false; setBusy(false); }
  };

  const renderCorrectionInputs = () => confirmation?.reasonRequired ? (
    <View>
      <Text style={styles.label}>Reason (5–500 characters)</Text>
      <TextInput style={styles.input} value={reason} onChangeText={setReason} multiline maxLength={500} placeholderTextColor={theme.placeholder} placeholder="Explain the correction" />
      {confirmation.dateRequired && <><Text style={styles.label}>Correct payment date</Text><TextInput style={styles.input} value={correctionDate} onChangeText={setCorrectionDate} maxLength={10} placeholderTextColor={theme.placeholder} placeholder="YYYY-MM-DD" /></>}
    </View>
  ) : null;
  const confirmationInvalid = !!confirmation?.reasonRequired && (reason.trim().length < 5 || reason.trim().length > 500 || (!!confirmation.dateRequired && !validPaymentDate(correctionDate)));

  const statusLabel = (status: string) => {

    switch (status) {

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


  const statusColor = (status: string) => {

    switch (status) {

      case 'paid':
        return darkMode ? theme.success : '#059669';

      case 'due':
        return darkMode ? theme.danger : '#DC2626';

      case 'deleted':
        return darkMode ? theme.warning : '#B45309';

      default:
        return darkMode ? theme.subtitle : '#6B7280';

    }
  };


  const renderField = (
    label: string,
    field: keyof SettingsForm,
    placeholder: string,
    keyboardType:
      'default' |
      'decimal-pad' |
      'number-pad' |
      'phone-pad' = 'default',
    editable = true
  ) => (

    <View style={styles.field}>

      <Text style={styles.label}>
        {label}
      </Text>

      <TextInput

        style={[
          styles.input,
          !editable && styles.disabledInput,
        ]}

        value={settingsForm[field]}

        onChangeText={value =>
          updateForm(field, value)
        }

        placeholder={placeholder}

        placeholderTextColor={darkMode ? theme.placeholder : "#9CA3AF"}

        keyboardType={keyboardType}

        autoCapitalize={
          field === 'ifsc_code'
            ? 'characters'
            : 'none'
        }

        editable={editable && !busy}

      />

    </View>

  );


  // ========================================
  // PERMISSION CHECK
  // ========================================

  if (!canManageFees) {

    return (

      <View style={[styles.container, styles.center]}>

        <Ionicons
          name="lock-closed-outline"
          size={50}
          color={darkMode ? theme.danger : "#DC2626"}
        />

        <Text style={styles.sectionTitle}>
          Access Denied
        </Text>

        <Text style={styles.helperText}>
          You do not have permission to manage fees.
        </Text>

      </View>

    );
  }


  const currentDashboard =
    dashboard?.year === year
      ? dashboard
      : null;

  const collectionPercentage = Math.max(
    0,
    Math.min(
      100,
      currentDashboard?.collection_percentage || 0
    )
  );


  // ========================================
  // MAIN SCREEN
  // ========================================

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      {focused && <StatusBar style="light" />}

      <ScrollView

        showsVerticalScrollIndicator={false}

        keyboardShouldPersistTaps="handled"

        contentContainerStyle={
          [styles.scrollContent, { paddingBottom: Math.max(45, insets.bottom + 20) }]
        }

        refreshControl={

          <RefreshControl

            refreshing={refreshing}

            onRefresh={onRefresh}

            colors={[accent]}

            tintColor={accent}

          />

        }

      >

        {/* YEAR SELECTOR */}

        <LinearGradient

          colors={['#2B145A', '#5B3DF5']}

          style={[styles.header, { paddingTop: insets.top + 16 }]}

        >

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
            }}
          >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace('/(tabs)/fees');
                }
              }}
              activeOpacity={0.7}
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                backgroundColor: 'rgba(255,255,255,0.12)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons
                name="arrow-back"
                size={25}
                color="#FFFFFF"
              />
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>
                Manage Fees
              </Text>

              <Text style={styles.headerSubtitle}>
                Vajihi Scout Mumbra
              </Text>
            </View>
          </View>

          <View style={styles.yearSelector}>

            <TouchableOpacity

              style={styles.yearButton}

              disabled={busy || year <= 1900}

              onPress={() => changeYear(-1)}

              accessibilityLabel="Previous year"

            >

              <Ionicons
                name="chevron-back"
                size={25}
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

              disabled={busy || year >= 9998}

              onPress={() => changeYear(1)}

              accessibilityLabel="Next year"

            >

              <Ionicons
                name="chevron-forward"
                size={25}
                color="#FFFFFF"
              />

            </TouchableOpacity>

          </View>

        </LinearGradient>


        {/* GLOBAL MESSAGES */}

        {!!error && (

          <View style={styles.errorCard}>

            <Text style={styles.errorText}>
              {error}
            </Text>

            <TouchableOpacity
              onPress={onRefresh}
              disabled={busy}
            >

              <Text style={styles.linkText}>
                Refresh data
              </Text>

            </TouchableOpacity>

          </View>

        )}


        {!!notice && (

          <View style={styles.successCard}>

            <Text style={styles.successText}>
              {notice}
            </Text>

          </View>

        )}


        {loading ? (

          <View style={styles.loadingBox}>

            <ActivityIndicator
              size="large"
              color={accent}
            />

            <Text style={styles.helperText}>
              Loading organization fees...
            </Text>

          </View>

        ) : currentDashboard && settings ? (

          <>

            {/* UNCONFIGURED SETTINGS */}

            {!settings.configured && (

              <View style={styles.warningCard}>

                <Text style={styles.warningText}>
                  Fee settings are not configured yet.
                  Configure the monthly amount and
                  official billing start before
                  generating fee records.
                </Text>

                {isAdmin && (

                  <TouchableOpacity
                    style={styles.button}
                    onPress={() => setTab('settings')}
                    disabled={busy}
                  >

                    <Text style={styles.buttonText}>
                      Configure Fee Settings
                    </Text>

                  </TouchableOpacity>

                )}

              </View>

            )}


            {/* ANNUAL DASHBOARD */}

            <View style={styles.summaryRow}>

              <LinearGradient

                colors={['#059669', '#10B981']}

                style={styles.summaryCard}

              >

                <Ionicons
                  name="wallet-outline"
                  size={27}
                  color="#FFFFFF"
                />

                <Text style={styles.summaryLabel}>
                  Total Collected
                </Text>

                <Text
                  style={styles.summaryAmount}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >

                  {formatFeeAmount(
                    currentDashboard.total_paid
                  )}

                </Text>

              </LinearGradient>


              <LinearGradient

                colors={['#DC2626', '#F87171']}

                style={styles.summaryCard}

              >

                <Ionicons
                  name="time-outline"
                  size={27}
                  color="#FFFFFF"
                />

                <Text style={styles.summaryLabel}>
                  Total Pending
                </Text>

                <Text
                  style={styles.summaryAmount}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >

                  {formatFeeAmount(
                    currentDashboard.total_pending
                  )}

                </Text>

              </LinearGradient>

            </View>


            <View style={styles.card}>

              <View style={styles.detailRow}>

                <Text style={styles.secondary}>
                  Total annual fees
                </Text>

                <Text style={styles.value}>
                  {formatFeeAmount(
                    currentDashboard.total_amount
                  )}
                </Text>

              </View>

              <View style={styles.divider} />

              <View style={styles.detailRow}>

                <Text style={styles.secondary}>
                  Outstanding through current month
                </Text>

                <Text style={styles.redValue}>
                  {formatFeeAmount(
                    currentDashboard.total_outstanding
                  )}
                </Text>

              </View>

              <View style={styles.divider} />

              <View style={styles.detailRow}>

                <Text style={styles.secondary}>
                  Active members
                </Text>

                <Text style={styles.value}>
                  {currentDashboard.total_members}
                </Text>

              </View>

              <View style={styles.detailRow}>

                <Text style={styles.secondary}>
                  Historical members
                </Text>

                <Text style={styles.value}>
                  {currentDashboard.total_historical_members}
                </Text>

              </View>

              <View style={styles.divider} />

              <View style={styles.detailRow}>

                <Text style={styles.secondary}>
                  Collection progress
                </Text>

                <Text style={styles.greenValue}>
                  {collectionPercentage.toFixed(1)}%
                </Text>

              </View>

              <View style={styles.progressTrack}>

                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${collectionPercentage}%` as `${number}%`,
                    },
                  ]}
                />

              </View>

              <Text style={styles.helperText}>
                Annual totals may include projected
                fees that have not been generated yet.
              </Text>

            </View>


            {/* CURRENT MONTHLY RATE */}

            <View style={styles.card}>

              <View style={styles.detailRow}>

                <View style={{ flex: 1 }}>

                  <Text style={styles.secondary}>
                    Current monthly fee
                  </Text>

                  <Text style={styles.rateAmount}>

                    {settings.current_monthly_amount
                      == null

                      ? 'Not applicable'

                      : formatFeeAmount(
                        settings.current_monthly_amount
                      )}

                  </Text>

                  <Text style={styles.helperText}>

                    Billing starts:
                    {' '}
                    {settings.billing_start_month ||
                      'Not configured'}

                  </Text>

                </View>

                {isAdmin && (

                  <TouchableOpacity

                    style={styles.settingsIcon}

                    disabled={busy}

                    onPress={() => setTab('settings')}

                    accessibilityLabel="Fee settings"

                  >

                    <Ionicons
                      name="settings-outline"
                      size={25}
                      color={accent}
                    />

                  </TouchableOpacity>

                )}

              </View>

            </View>


            {/* SCREEN TABS */}

            <View style={styles.tabs}>

              {(
                isAdmin

                  ? ['members', 'generate', 'settings', 'records']

                  : ['members', 'generate']

              ).map(item => (

                <TouchableOpacity

                  key={item}

                  disabled={busy}

                  onPress={() => {

                    setTab(item as Tab);
                    setError('');
                    setNotice('');

                  }}

                  style={[
                    styles.tabButton,
                    tab === item &&
                    styles.activeTab,
                  ]}

                >

                  <Text style={[
                    styles.tabText,
                    tab === item &&
                    styles.activeTabText,
                  ]}>

                    {item === 'members'

                      ? 'Members'

                      : item === 'generate'

                        ? 'Generate'

                        : item === 'records' ? 'Records' : 'Settings'}

                  </Text>

                </TouchableOpacity>

              ))}

            </View>


            {/* MEMBERS TAB */}

            {tab === 'members' && (

              <>

                <View style={styles.searchBox}>

                  <Ionicons
                    name="search-outline"
                    size={22}
                    color={darkMode ? theme.subtitle : "#6B7280"}
                  />

                  <TextInput

                    style={styles.searchInput}

                    value={search}

                    onChangeText={setSearch}

                    placeholder="Search name or ITS number"

                    placeholderTextColor={darkMode ? theme.placeholder : "#9CA3AF"}

                  />

                  {!!search && (

                    <TouchableOpacity
                      onPress={() => setSearch('')}
                    >

                      <Ionicons
                        name="close-circle"
                        size={21}
                        color={darkMode ? theme.placeholder : "#9CA3AF"}
                      />

                    </TouchableOpacity>

                  )}

                </View>


                <Text style={styles.listHeading}>

                  Members ({filteredMembers.length})

                </Text>


                {filteredMembers.length === 0 && (

                  <View style={styles.card}>

                    <Text style={styles.helperText}>
                      No matching members found.
                    </Text>

                  </View>

                )}


                {filteredMembers.map(member => (

                  <TouchableOpacity

                    key={member.user_id}

                    style={styles.card}

                    disabled={busy}

                    onPress={() => openMember(member)}

                  >

                    <View style={styles.memberHeader}>

                      <View style={styles.avatar}>

                        <Text style={styles.avatarText}>

                          {member.name
                            .trim()
                            .slice(0, 1)
                            .toUpperCase() || '?'}

                        </Text>

                      </View>

                      <View style={{ flex: 1 }}>

                        <Text style={styles.memberName}>
                          {member.name}
                        </Text>

                        {!!member.its_no && (

                          <Text style={styles.helperText}>
                            ITS: {member.its_no}
                          </Text>

                        )}

                        <Text style={styles.helperText}>

                          {member.is_former_member

                            ? 'Former / Inactive member'

                            : 'Active member'}

                        </Text>

                      </View>

                      <Ionicons
                        name="chevron-forward"
                        size={22}
                        color={accent}
                      />

                    </View>

                    <View style={styles.divider} />

                    <View style={styles.memberStats}>

                      <View style={{ flex: 1 }}>

                        <Text style={styles.smallLabel}>
                          Paid
                        </Text>

                        <Text style={styles.greenValue}>
                          {formatFeeAmount(
                            member.total_paid
                          )}
                        </Text>

                      </View>

                      <View style={{ flex: 1 }}>

                        <Text style={styles.smallLabel}>
                          Pending
                        </Text>

                        <Text style={styles.redValue}>
                          {formatFeeAmount(
                            member.total_pending
                          )}
                        </Text>

                      </View>

                      <View style={{ flex: 1 }}>

                        <Text style={styles.smallLabel}>
                          Paid months
                        </Text>

                        <Text style={styles.value}>
                          {member.paid_months}
                        </Text>

                      </View>

                    </View>

                  </TouchableOpacity>

                ))}

              </>

            )}


            {/* GENERATE TAB */}

            {tab === 'generate' && (

              <>

                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    Generate Annual Fees
                  </Text>

                  <Text style={styles.helperText}>
                    Create missing monthly fee records
                    for eligible members in {year}.
                    Existing records are preserved.
                  </Text>

                  <TouchableOpacity

                    style={[
                      styles.button,
                      (!settings.configured || busy) &&
                      styles.disabledButton,
                    ]}

                    disabled={
                      !settings.configured || busy
                    }

                    onPress={() =>
                      generateFees('annual')
                    }

                  >

                    <Ionicons
                      name="calendar-outline"
                      size={21}
                      color="#FFFFFF"
                    />

                    <Text style={styles.buttonText}>
                      Generate Fees for {year}
                    </Text>

                  </TouchableOpacity>

                </View>


                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    Generate Monthly Fees
                  </Text>

                  <Text style={styles.helperText}>
                    Select a month. The fee amount is
                    determined by the backend.
                  </Text>

                  <View style={styles.monthGrid}>

                    {MONTHS.map((month, index) => {

                      const value =
                        `${year}-` +
                        String(index + 1)
                          .padStart(2, '0');

                      const selected =
                        generationMonth === value;

                      const unavailable = Boolean(
                        settings.billing_start_month &&
                        value < settings.billing_start_month
                      );

                      return (

                        <TouchableOpacity

                          key={value}

                          disabled={busy || unavailable}

                          onPress={() =>
                            setGenerationMonth(value)
                          }

                          style={[
                            styles.monthOption,
                            selected &&
                            styles.selectedMonth,
                            unavailable &&
                            styles.disabledMonth,
                          ]}

                        >

                          <Text style={styles.monthName}>
                            {month.slice(0, 3)}
                          </Text>

                        </TouchableOpacity>

                      );

                    })}

                  </View>

                  <Text style={styles.helperText}>
                    Selected month: {generationMonth}
                  </Text>

                  <TouchableOpacity

                    style={[
                      styles.button,
                      (
                        !settings.configured ||
                        busy
                      ) && styles.disabledButton,
                    ]}

                    disabled={
                      !settings.configured || busy
                    }

                    onPress={() =>
                      generateFees('monthly')
                    }

                  >

                    <Text style={styles.buttonText}>
                      Generate Selected Month
                    </Text>

                  </TouchableOpacity>

                </View>


                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    Fee Reminders
                  </Text>

                  <Text style={styles.helperText}>
                    Notify members about generated
                    outstanding fees through the
                    current month.
                  </Text>

                  <TouchableOpacity

                    style={[
                      styles.button,
                      styles.orangeButton,
                      busy && styles.disabledButton,
                    ]}

                    disabled={busy}

                    onPress={sendReminders}

                  >

                    <Ionicons
                      name="notifications-outline"
                      size={21}
                      color="#FFFFFF"
                    />

                    <Text style={styles.buttonText}>
                      Send Fee Reminders
                    </Text>

                  </TouchableOpacity>

                </View>

              </>

            )}


            {/* ADMIN SETTINGS TAB */}

            {tab === 'records' && isAdmin && (
              <>
                <View style={[styles.card, { backgroundColor: PURPLE }]}>
                  <Ionicons name="shield-checkmark-outline" size={30} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 21, fontWeight: '700', marginTop: 8 }}>Fee Records &amp; Audit</Text>
                  <Text style={{ color: '#EDE9FE', marginTop: 4 }}>Financial activity and record history · {year}</Text>
                </View>
                <View style={styles.card}>
                  <View style={styles.auditRow}>
                    <Ionicons name="document-text-outline" size={28} color={darkMode ? theme.success : "#047857"} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.memberName}>Annual Excel Report</Text>
                      <Text style={styles.helperText}>Complete fee records for {year}</Text>
                    </View>
                  </View>
                  <TouchableOpacity style={[styles.button, { backgroundColor: '#047857' }, busy && styles.disabledButton]} disabled={busy} onPress={downloadReport}>
                    <Ionicons name="download-outline" size={20} color="#FFFFFF" />
                    <Text style={styles.buttonText}>Download Annual Excel</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity style={[styles.button, styles.recordsRefreshButton, busy && styles.disabledButton]} disabled={busy} onPress={refreshReports}>
                  {reportsLoading ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="refresh-outline" size={20} color="#FFFFFF" />}
                  <Text style={styles.buttonText}>{reportsLoading ? 'Loading records...' : reports?.year === year ? 'Refresh records & audit' : 'Load records & audit'}</Text>
                </TouchableOpacity>
                {reports?.year !== year && !reportsLoading && <View style={styles.card}><Text style={styles.helperText}>Load the selected year to view deleted records and audit activity.</Text></View>}
                {reports?.year === year && (() => {
                  const memberName = (id: string) => currentDashboard.members.find(m => m.user_id === id)?.name || reports.deleted.find(r => r.user_id === id)?.member_name || 'Member name unavailable';
                  const query = auditSearch.trim().toLowerCase();
                  const logs = reports.logs.filter(log => (auditFilter === 'all' || log.action === auditFilter) && [memberName(log.user_id), log.reason, log.performed_by_name, log.month, auditMonth(log.month), auditType(log.action).label].join(' ').toLowerCase().includes(query));
                  return <>
                    <View style={styles.recordsSummaryRow}>
                      <View style={[styles.card, styles.recordsSummaryCard]}><Ionicons name="trash-outline" size={23} color={darkMode ? theme.danger : "#B91C1C"} /><Text style={styles.auditCount}>{reports.deleted.length}</Text><Text style={styles.helperText}>Deleted records</Text></View>
                      <View style={[styles.card, styles.recordsSummaryCard]}><Ionicons name="time-outline" size={23} color={accent} /><Text style={styles.auditCount}>{reports.logs.length}</Text><Text style={styles.helperText}>Audit activities</Text></View>
                    </View>
                    <Text style={[styles.sectionTitle, styles.recordsHeading]}>Deleted records</Text>
                    {!reports.deleted.length && <View style={styles.card}><Text style={styles.helperText}>No deleted records for {year}.</Text></View>}
                    {reports.deleted.map(record => <View key={record.fee_id} style={styles.card}>
                      <Text style={styles.memberName}>{record.member_name || 'Member name unavailable'}</Text>
                      <Text style={styles.helperText}>{auditMonth(record.month)} · {formatFeeAmount(record.amount)} · {statusLabel(record.status)}</Text>
                      <Text style={styles.auditLabel}>Deletion reason</Text><Text style={styles.auditValue}>{record.deletion_reason || 'No reason recorded'}</Text>
                      <Text style={styles.helperText}>{auditTime(record.deleted_at)}</Text>
                      <TouchableOpacity disabled={busy} onPress={() => adminChange(record, 'restore')} style={[styles.button, { backgroundColor: '#047857' }, busy && styles.disabledButton]}><Ionicons name="refresh-circle-outline" size={20} color="#FFFFFF" /><Text style={styles.buttonText}>Restore record</Text></TouchableOpacity>
                    </View>)}
                    <Text style={[styles.sectionTitle, styles.recordsHeading]}>Audit History ({logs.length}/{reports.logs.length})</Text>
                    <View style={styles.searchBox}><Ionicons name="search-outline" size={20} color={darkMode ? theme.subtitle : "#6B7280"} /><TextInput style={styles.searchInput} value={auditSearch} onChangeText={setAuditSearch} placeholder="Search member, month or reason" placeholderTextColor={darkMode ? theme.placeholder : "#9CA3AF"} /></View>
                    <View style={styles.recordsFilters}>
                      {(['all', 'restore', 'reverse_payment', 'soft_delete', 'correct_date'] as AuditFilter[]).map((filter, index) => <TouchableOpacity key={filter} onPress={() => setAuditFilter(filter)} style={[styles.auditChip, auditFilter === filter && { backgroundColor: PURPLE }]}><Text style={{ color: auditFilter === filter ? '#FFFFFF' : (darkMode ? theme.title : '#374151'), fontWeight: '600', fontSize: 12 }}>{['All', 'Restored', 'Reversed', 'Deleted', 'Corrected'][index]}</Text></TouchableOpacity>)}
                    </View>
                    {!logs.length && <View style={styles.card}><Text style={styles.helperText}>No matching audit activities.</Text></View>}
                    {logs.map(log => {
                      const originalMeta = auditType(log.action);
                      const palette = log.action === 'restore' ? [theme.success, theme.successBackground] : log.action === 'soft_delete' ? [theme.danger, theme.dangerBackground] : log.action === 'reverse_payment' ? [theme.warning, theme.warningBackground] : log.action === 'correct_date' ? [theme.info, theme.infoBackground] : [theme.accent, theme.iconBackground];
                      const meta = darkMode ? { ...originalMeta, color: palette[0], bg: palette[1] } : originalMeta;
                      const expanded = expandedAudit.includes(log.audit_id);
                      const before = log.before || {};
                      const after = log.after || {};
                      const fields = Object.keys(AUDIT_FIELDS).filter(key => key in before || key in after);
                      const changed = fields.filter(key => before[key] !== after[key]);
                      return <View key={log.audit_id} style={styles.card}>
                        <View style={styles.auditRow}>
                          <View style={[styles.auditIcon, { backgroundColor: meta.bg }]}><Ionicons name={meta.icon} size={25} color={meta.color} /></View>
                          <View style={{ flex: 1 }}><Text style={{ color: meta.color, fontWeight: '700', fontSize: 16 }}>{meta.label}</Text><Text style={styles.helperText}>{auditMonth(log.month)}</Text></View>
                        </View>
                        <View style={styles.divider} />
                        <Text style={styles.auditLabel}>Member</Text><Text style={styles.memberName}>{memberName(log.user_id)}</Text>
                        {typeof (after.amount ?? before.amount) === 'number' && <Text style={styles.auditValue}>Fee amount: {formatFeeAmount(Number(after.amount ?? before.amount))}</Text>}
                        {changed.length > 0 && <View style={styles.auditChanges}>
                          {changed.map(key => <View key={key} style={{ marginBottom: 8 }}><Text style={styles.auditLabel}>{AUDIT_FIELDS[key]}</Text><View style={styles.auditRow}><View style={{ flex: 1 }}><Text style={styles.auditLabel}>Before</Text><Text style={styles.auditValue}>{auditValue(key, before[key])}</Text></View><Ionicons name="arrow-forward-outline" size={18} color={darkMode ? theme.subtitle : "#6B7280"} /><View style={{ flex: 1 }}><Text style={styles.auditLabel}>After</Text><Text style={[styles.auditValue, { color: meta.color }]}>{auditValue(key, after[key])}</Text></View></View></View>)}
                        </View>}
                        <Text style={styles.auditLabel}>Reason</Text><Text style={styles.auditValue}>{log.reason || 'No reason recorded'}</Text>
                        <Text style={styles.auditLabel}>Performed by</Text><Text style={styles.auditValue}>{log.performed_by_name || 'Administrator'}</Text><Text style={styles.helperText}>{auditTime(log.performed_at)}</Text>
                        <View style={styles.divider} />
                        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpandedAudit(old => expanded ? old.filter(id => id !== log.audit_id) : [...old, log.audit_id])} style={styles.auditRow}><Text style={[styles.linkText, { flex: 1 }]}>{expanded ? 'Hide technical details' : 'View technical details'}</Text><Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={accent} /></TouchableOpacity>
                        {expanded && <View style={styles.auditChanges}><Text style={styles.auditLabel}>Member ID: {log.user_id}</Text><Text style={styles.auditLabel}>Before</Text><Text selectable style={styles.auditRaw}>{JSON.stringify(before, null, 2)}</Text><Text style={styles.auditLabel}>After</Text><Text selectable style={styles.auditRaw}>{JSON.stringify(after, null, 2)}</Text></View>}
                      </View>;
                    })}
                  </>;
                })()}
              </>
            )}

            {tab === 'settings' && isAdmin && (

              <>

                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    Monthly Fee Settings
                  </Text>

                  <Text style={styles.helperText}>
                    Only the Admin can modify the
                    standard monthly fee.
                  </Text>

                  {renderField(
                    'Monthly fee amount (₹)',
                    'monthly_amount',
                    '300',
                    'decimal-pad'
                  )}

                  {renderField(
                    'Official billing start month',
                    'billing_start_month',
                    'YYYY-MM',
                    'default',
                    !settings.configured
                  )}

                  <Text style={styles.helperText}>

                    {settings.configured

                      ? 'The billing start month is locked. ' +
                      'Rate changes apply to future months.'

                      : 'Initial configuration: ₹300 per month ' +
                      'starting January 2026. ' +
                      'Confirm the billing start before saving.'}

                  </Text>

                  {!!settings.next_month &&
                    settings.configured && (

                      <Text style={styles.helperText}>
                        Next calendar month:
                        {' '}
                        {settings.next_month}
                      </Text>

                    )}

                </View>


                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    Bank Transfer Details
                  </Text>

                  {renderField(
                    'Bank name',
                    'bank_name',
                    'Enter bank name'
                  )}

                  {renderField(
                    'Account holder name',
                    'account_name',
                    'Enter account holder name'
                  )}

                  {renderField(
                    'Account number',
                    'account_number',
                    'Enter account number',
                    'number-pad'
                  )}

                  {renderField(
                    'IFSC code',
                    'ifsc_code',
                    'Enter IFSC code'
                  )}

                </View>


                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    UPI and QR Payment
                  </Text>

                  {renderField(
                    'UPI ID',
                    'upi_id',
                    'example@upi'
                  )}

                  {renderField(
                    'Payment QR image URL',
                    'qr_image_url',
                    'https://...'
                  )}

                  <Text style={styles.helperText}>
                    Use a trusted image URL that members
                    can access from their devices.
                    HTTPS is recommended.
                  </Text>

                </View>


                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    Admin WhatsApp Contact
                  </Text>

                  {renderField(
                    'WhatsApp number',
                    'admin_whatsapp',
                    '+91XXXXXXXXXX',
                    'phone-pad'
                  )}

                  <Text style={styles.helperText}>
                    Members will send payment screenshots
                    to this number for verification.
                  </Text>

                </View>


                <View style={styles.card}>

                  <Text style={styles.sectionTitle}>
                    Save Fee Settings
                  </Text>

                  <Text style={styles.helperText}>
                    Verify all bank and UPI details
                    carefully before saving.
                  </Text>

                  <TouchableOpacity

                    style={[
                      styles.button,
                      busy && styles.disabledButton,
                    ]}

                    disabled={busy}

                    onPress={saveSettings}

                  >

                    <Ionicons
                      name="save-outline"
                      size={21}
                      color="#FFFFFF"
                    />

                    <Text style={styles.buttonText}>
                      Save Fee Settings
                    </Text>

                  </TouchableOpacity>

                </View>


                {/* RATE HISTORY */}

                {settings.rate_history?.length > 0 && (

                  <View style={styles.card}>

                    <Text style={styles.sectionTitle}>
                      Fee Rate History
                    </Text>

                    {settings.rate_history.map(
                      rate => (

                        <View

                          key={rate.effective_month}

                          style={styles.historyRow}

                        >

                          <View style={{ flex: 1 }}>

                            <Text style={styles.value}>
                              {getFeeMonthName(
                                rate.effective_month
                              )}
                              {' '}
                              {rate.effective_month
                                .slice(0, 4)}
                            </Text>

                            <Text style={styles.helperText}>
                              Effective from
                              {' '}
                              {rate.effective_month}
                            </Text>

                          </View>

                          <Text style={styles.rateHistoryAmount}>
                            {formatFeeAmount(rate.amount)}
                          </Text>

                        </View>

                      )
                    )}

                  </View>

                )}

              </>

            )}

          </>

        ) : (

          <View style={styles.card}>

            <Text style={styles.helperText}>
              Unable to load the annual dashboard.
              Refresh to try again.
            </Text>

          </View>

        )}


        {busy && !modalVisible && (

          <View style={styles.loadingBox}>

            <ActivityIndicator
              size="large"
              color={accent}
            />

            <Text style={styles.helperText}>
              Processing request...
            </Text>

          </View>

        )}

      </ScrollView>


      {/* ====================================
          INDIVIDUAL MEMBER PAYMENT MODAL
          ==================================== */}

      <Modal

        visible={modalVisible}

        transparent

        animationType="slide"

        onRequestClose={closeMember}

      >

        <KeyboardAvoidingView

          style={[styles.modalOverlay, { paddingTop: Math.max(12, insets.top), paddingBottom: Math.max(12, insets.bottom) }]}

          behavior={
            Platform.OS === 'ios'
              ? 'padding'
              : undefined
          }

        >

          <View style={styles.modalContent}>

            {/* FIXED MODAL HEADER */}

            <View style={styles.modalHeader}>

              <View style={styles.modalTitleContainer}>

                <Text style={styles.modalTitle}>
                  Member Fee Record
                </Text>

                <Text style={styles.modalSubtitle}>
                  {selectedMember?.name}
                </Text>

                <Text style={styles.helperText}>
                  Fee Year: {year}
                </Text>

              </View>

              <TouchableOpacity

                style={styles.closeButton}

                onPress={closeMember}

                disabled={busy}

                accessibilityRole="button"

                accessibilityLabel="Close member details"

              >

                <Ionicons
                  name="close"
                  size={26}
                  color={darkMode ? theme.title : "#374151"}
                />

              </TouchableOpacity>

            </View>


            <ScrollView

              style={styles.modalScroll}

              contentContainerStyle={styles.modalBody}

              keyboardShouldPersistTaps="handled"

              showsVerticalScrollIndicator={false}

            >

              {!!memberError && (

                <View style={styles.inlineError}>

                  <Text style={styles.errorText}>
                    {memberError}
                  </Text>

                </View>

              )}


              {!!memberNotice && (

                <View style={styles.inlineSuccess}>

                  <Text style={styles.successText}>
                    {memberNotice}
                  </Text>

                </View>

              )}


              {memberLoading ? (

                <View style={styles.loadingBox}>

                  <ActivityIndicator
                    size="large"
                    color={accent}
                  />

                  <Text style={styles.helperText}>
                    Loading member fee records...
                  </Text>

                </View>

              ) : memberData ? (

                <>

                  <View style={styles.memberSummary}>

                    <View style={{ flex: 1 }}>

                      <Text style={styles.smallLabel}>
                        Paid this year
                      </Text>

                      <Text style={styles.greenValue}>
                        {formatFeeAmount(
                          memberData.summary.total_paid
                        )}
                      </Text>

                    </View>

                    <View style={{ flex: 1 }}>

                      <Text style={styles.smallLabel}>
                        Pending this year
                      </Text>

                      <Text style={styles.redValue}>
                        {formatFeeAmount(
                          memberData.summary.total_pending
                        )}
                      </Text>

                    </View>

                  </View>

                  <Text style={styles.sectionTitle}>
                    Monthly Fee Records
                  </Text>


                  {/* ALL 12 MONTHS */}

                  {memberData.fees.map(record => (

                    <View

                      key={record.month}
                      style={{ marginBottom: 8 }}
                    >
                      <View style={styles.recordRow}

                      >

                        <View style={{ flex: 1 }}>

                          <Text style={styles.monthName}>
                            {getFeeMonthName(record.month)}
                          </Text>

                          {record.status === 'due' &&
                            !record.generated && (

                              <Text style={styles.recordNote}>
                                Projected fee
                              </Text>

                            )}

                          {!!record.paid_date &&
                            record.status === 'paid' && (

                              <Text style={styles.recordNote}>
                                Paid: {record.paid_date}
                              </Text>

                            )}

                          {!!record.verified_by_name &&
                            record.status === 'paid' && (

                              <Text style={styles.recordNote}>
                                Verified by:
                                {' '}
                                {record.verified_by_name}
                              </Text>

                            )}

                        </View>

                        <Text style={styles.recordAmount}>

                          {record.status === 'deleted' ||
                            record.status === 'not_applicable'

                            ? '—'

                            : formatFeeAmount(record.amount)}

                        </Text>

                        <View style={[
                          styles.statusBadge,
                          {
                            backgroundColor:
                              `${statusColor(record.status)}18`,
                          },
                        ]}>

                          <Text style={[
                            styles.statusText,
                            {
                              color:
                                statusColor(record.status),
                            },
                          ]}>

                            {statusLabel(record.status)}

                          </Text>

                        </View>

                      </View>
                      {isAdmin && record.fee_id && record.generated && (record.status === 'paid' || record.status === 'due') && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 8 }}>
                          {record.status === 'paid' && <>
                            <TouchableOpacity disabled={busy} onPress={() => adminChange(record, 'correct_date')}><Text style={styles.linkText}>Correct date</Text></TouchableOpacity>
                            <TouchableOpacity disabled={busy} onPress={() => adminChange(record, 'reverse_payment')}><Text style={styles.linkText}>Reverse payment</Text></TouchableOpacity>
                          </>}
                          <TouchableOpacity disabled={busy} onPress={() => adminChange(record, 'delete')}><Text style={styles.redValue}>Delete fee</Text></TouchableOpacity>
                        </View>
                      )}
                    </View>

                  ))}


                  {/* PAYMENT VERIFICATION */}

                  {!selectedMember?.is_former_member &&
                    !memberData.is_former_member &&
                    memberData.configured && (

                      <View style={styles.verificationSection}>

                        <Text style={styles.sectionTitle}>
                          Verify Payment
                        </Text>

                        <Text style={styles.helperText}>
                          Select the pending months covered
                          by the actual payment received.
                        </Text>


                        {pendingRecords.length === 0 ? (

                          <View style={styles.emptyBox}>

                            <Ionicons
                              name="checkmark-circle-outline"
                              size={42}
                              color={darkMode ? theme.success : "#059669"}
                            />

                            <Text style={styles.greenValue}>
                              No selectable pending fees
                            </Text>

                          </View>

                        ) : (

                          <>

                            <View style={styles.selectionRow}>

                              <TouchableOpacity

                                disabled={busy}

                                onPress={selectAllPending}

                              >

                                <Text style={styles.linkText}>
                                  Select all pending
                                </Text>

                              </TouchableOpacity>

                              <TouchableOpacity

                                disabled={busy}

                                onPress={() =>
                                  setSelectedMonths([])
                                }

                              >

                                <Text style={styles.secondary}>
                                  Clear
                                </Text>

                              </TouchableOpacity>

                            </View>


                            <View style={styles.monthGrid}>

                              {pendingRecords.map(record => {

                                const selected =
                                  selectedMonths.includes(
                                    record.month
                                  );

                                return (

                                  <TouchableOpacity

                                    key={record.month}

                                    disabled={busy}

                                    accessibilityRole="checkbox"

                                    accessibilityState={{
                                      checked: selected,
                                    }}

                                    onPress={() =>
                                      toggleMonth(record.month)
                                    }

                                    style={[
                                      styles.monthOption,
                                      selected &&
                                      styles.selectedMonth,
                                    ]}

                                  >

                                    <View style={styles.optionTop}>

                                      <Ionicons

                                        name={
                                          selected
                                            ? 'checkbox'
                                            : 'square-outline'
                                        }

                                        size={19}

                                        color={
                                          selected
                                            ? accent
                                            : (darkMode ? theme.placeholder : '#9CA3AF')
                                        }

                                      />

                                      <Text style={styles.monthName}>

                                        {getFeeMonthName(
                                          record.month
                                        ).slice(0, 3)}

                                      </Text>

                                    </View>

                                    <Text style={styles.optionAmount}>

                                      {formatFeeAmount(
                                        record.amount
                                      )}

                                    </Text>

                                    {!record.generated && (

                                      <Text style={styles.recordNote}>
                                        Projected
                                      </Text>

                                    )}

                                  </TouchableOpacity>

                                );

                              })}

                            </View>


                            {/* SELECTED TOTAL */}

                            <View style={styles.calculator}>

                              <Text style={styles.secondary}>
                                {selectedRecords.length}
                                {' '}months selected
                              </Text>

                              <Text style={styles.calculatorAmount}>
                                {formatFeeAmount(selectedTotal)}
                              </Text>

                              <Text style={styles.helperText}>
                                Remaining annual pending amount:
                                {' '}
                                {formatFeeAmount(
                                  Math.max(
                                    0,
                                    memberData.summary.total_pending -
                                    selectedTotal
                                  )
                                )}
                              </Text>

                            </View>


                            {/* GENERATE PROJECTED RECORDS */}

                            {requiresGeneration && (

                              <View style={styles.inlineWarning}>

                                <Text style={styles.warningText}>
                                  Some selected months are
                                  projected. Generate their
                                  records before verifying
                                  payment.
                                </Text>

                                <TouchableOpacity

                                  style={[
                                    styles.button,
                                    busy &&
                                    styles.disabledButton,
                                  ]}

                                  disabled={busy}

                                  onPress={
                                    prepareSelectedMonths
                                  }

                                >

                                  <Text style={styles.buttonText}>
                                    Generate Required Records
                                  </Text>

                                </TouchableOpacity>

                              </View>

                            )}


                            {/* PAYMENT DATE */}

                            <Text style={styles.label}>
                              Actual payment date *
                            </Text>

                            <TextInput

                              style={styles.input}

                              value={paidDate}

                              onChangeText={setPaidDate}

                              placeholder="YYYY-MM-DD"

                              placeholderTextColor={darkMode ? theme.placeholder : "#9CA3AF"}

                              editable={!busy}

                              maxLength={10}

                            />

                            <TouchableOpacity

                              disabled={busy}

                              onPress={() =>
                                setPaidDate(getTodayIST())
                              }

                            >

                              <Text style={styles.linkText}>
                                Use today&apos;s date
                              </Text>

                            </TouchableOpacity>

                            <Text style={styles.helperText}>
                              Enter the date the organization
                              actually received the payment.
                            </Text>


                            <TouchableOpacity

                              style={[
                                styles.button,
                                styles.greenButton,
                                (
                                  busy ||
                                  !selectedRecords.length ||
                                  requiresGeneration ||
                                  !validPaymentDate(paidDate)
                                ) && styles.disabledButton,
                              ]}

                              disabled={
                                busy ||
                                !selectedRecords.length ||
                                requiresGeneration ||
                                !validPaymentDate(paidDate)
                              }

                              onPress={verifyPayment}

                            >

                              {busy ? (

                                <ActivityIndicator
                                  color="#FFFFFF"
                                />

                              ) : (

                                <>

                                  <Ionicons
                                    name="checkmark-circle-outline"
                                    size={23}
                                    color="#FFFFFF"
                                  />

                                  <Text style={styles.buttonText}>
                                    Verify &amp; Mark as Paid
                                  </Text>

                                </>

                              )}

                            </TouchableOpacity>

                          </>

                        )}

                      </View>

                    )}


                  {(selectedMember?.is_former_member ||
                    memberData.is_former_member) && (

                      <View style={styles.inlineWarning}>

                        <Text style={styles.warningText}>
                          Historical records are available
                          for viewing only in this screen.
                        </Text>

                      </View>

                    )}

                </>

              ) : (

                <TouchableOpacity

                  style={styles.button}

                  disabled={busy}

                  onPress={() => {

                    if (selectedMember) {

                      void loadMember(selectedMember);

                    }

                  }}

                >

                  <Text style={styles.buttonText}>
                    Reload Member Records
                  </Text>

                </TouchableOpacity>

              )}

            </ScrollView>


            {/* CONFIRMATION INSIDE MEMBER MODAL */}

            {!!confirmation && modalVisible && (

              <View style={styles.confirmOverlay}>

                <View style={styles.confirmCard}>

                  <Text style={styles.sectionTitle}>
                    {confirmation.title}
                  </Text>

                  <ScrollView style={{ maxHeight: 280 }}>

                    <Text style={styles.confirmMessage}>
                      {confirmation.message}
                    </Text>
                    {renderCorrectionInputs()}

                  </ScrollView>

                  <View style={styles.confirmActions}>

                    <TouchableOpacity

                      style={styles.cancelButton}

                      onPress={() =>
                        setConfirmation(null)
                      }

                    >

                      <Text style={styles.cancelText}>
                        Cancel
                      </Text>

                    </TouchableOpacity>

                    <TouchableOpacity

                      style={styles.confirmButton}

                      disabled={confirmationInvalid || busy}
                      onPress={executeConfirmation}

                    >

                      <Text style={styles.buttonText}>
                        Confirm
                      </Text>

                    </TouchableOpacity>

                  </View>

                </View>

              </View>

            )}

          </View>

        </KeyboardAvoidingView>

      </Modal>


      {/* GLOBAL CONFIRMATION MODAL */}

      <Modal

        visible={
          confirmation !== null &&
          !modalVisible
        }

        transparent

        animationType="fade"

        onRequestClose={() =>
          setConfirmation(null)
        }

      >

        <View style={[styles.modalOverlay, { paddingTop: Math.max(12, insets.top), paddingBottom: Math.max(12, insets.bottom) }]}>

          <View style={styles.confirmCard}>

            <Text style={styles.sectionTitle}>
              {confirmation?.title}
            </Text>

            <ScrollView style={{ maxHeight: 300 }}>

              <Text style={styles.confirmMessage}>
                {confirmation?.message}
              </Text>
              {renderCorrectionInputs()}

            </ScrollView>

            <View style={styles.confirmActions}>

              <TouchableOpacity

                style={styles.cancelButton}

                onPress={() =>
                  setConfirmation(null)
                }

              >

                <Text style={styles.cancelText}>
                  Cancel
                </Text>

              </TouchableOpacity>

              <TouchableOpacity

                style={styles.confirmButton}

                disabled={confirmationInvalid || busy}
                onPress={executeConfirmation}

              >

                <Text style={styles.buttonText}>
                  Confirm
                </Text>

              </TouchableOpacity>

            </View>

          </View>

        </View>

      </Modal>

    </View>

  );
}


// ========================================
// STYLES
// ========================================

const createStyles = (theme: AppTheme, darkMode: boolean) => StyleSheet.create({
  recordsRefreshButton: { marginHorizontal: 16, minHeight: 48 },
  recordsSummaryRow: { flexDirection: 'row', alignItems: 'stretch', marginHorizontal: 16, marginTop: 14, gap: 12 },
  recordsSummaryCard: { flex: 1, minWidth: 0, marginHorizontal: 0, marginTop: 0 },
  recordsHeading: { marginHorizontal: 16, marginTop: 20 },
  recordsFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginHorizontal: 16, marginTop: 12, marginBottom: 2 },
  auditRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  auditCount: { fontSize: 26, fontWeight: '700', color: darkMode ? theme.title : '#111827', marginTop: 6 },
  auditChip: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: darkMode ? theme.iconBackground : '#EDE9FE' },
  auditIcon: { width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  auditLabel: { fontSize: 12, color: darkMode ? theme.subtitle : '#6B7280', fontWeight: '600', marginTop: 6 },
  auditValue: { fontSize: 14, color: darkMode ? theme.title : '#1F2937', marginTop: 3 },
  auditChanges: { backgroundColor: darkMode ? theme.surface : '#F5F5FA', borderRadius: 12, padding: 12, marginVertical: 10 },
  auditRaw: { fontSize: 12, color: darkMode ? theme.title : '#374151', marginVertical: 6 },

  container: {
    flex: 1,
    backgroundColor: darkMode ? theme.background : '#F5F6FA',
  },

  scrollContent: {
    paddingBottom: 45,
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },

  header: {
    padding: 22,
    paddingBottom: 26,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },

  headerTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  headerSubtitle: {
    fontSize: 13,
    color: '#DDD6FE',
    marginTop: 5,
  },

  yearSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.14)',
    padding: 12,
    borderRadius: 18,
    marginTop: 20,
  },

  yearButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  yearLabel: {
    fontSize: 12,
    color: '#DDD6FE',
  },

  yearText: {
    fontSize: 28,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  summaryRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 16,
    gap: 12,
  },

  summaryCard: {
    flex: 1,
    minWidth: 0,
    padding: 16,
    borderRadius: 20,
    elevation: darkMode ? 0 : 3,
  },

  summaryLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    marginTop: 10,
  },

  summaryAmount: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '800',
    marginTop: 6,
  },

  card: {
    backgroundColor: darkMode ? theme.card : '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 14,
    padding: 17,
    borderRadius: 18,
    elevation: darkMode ? 0 : 2,
    shadowColor: '#000000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: darkMode ? 0 : 0.06,
    shadowRadius: 5,
  },

  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginVertical: 5,
  },

  secondary: {
    color: darkMode ? theme.subtitle : '#6B7280',
    fontSize: 13,
    flexShrink: 1,
  },

  value: {
    color: darkMode ? theme.accent : '#312E81',
    fontSize: 15,
    fontWeight: '700',
  },

  greenValue: {
    color: darkMode ? theme.success : '#059669',
    fontSize: 15,
    fontWeight: '700',
  },

  redValue: {
    color: darkMode ? theme.danger : '#DC2626',
    fontSize: 15,
    fontWeight: '700',
  },

  divider: {
    height: 1,
    backgroundColor: darkMode ? theme.divider : '#F0F0F5',
    marginVertical: 12,
  },

  progressTrack: {
    height: 9,
    backgroundColor: darkMode ? theme.disabledBackground : '#E5E7EB',
    borderRadius: 10,
    overflow: 'hidden',
    marginTop: 10,
  },

  progressFill: {
    height: '100%',
    backgroundColor: '#059669',
    borderRadius: 10,
  },

  rateAmount: {
    fontSize: 25,
    fontWeight: '800',
    color: darkMode ? theme.accent : PURPLE,
    marginTop: 5,
  },

  settingsIcon: {
    width: 45,
    height: 45,
    borderRadius: 13,
    backgroundColor: darkMode ? theme.iconBackground : '#F0ECFF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabs: {
    flexDirection: 'row',
    backgroundColor: darkMode ? theme.iconBackground : '#E9E5FA',
    marginHorizontal: 16,
    marginTop: 18,
    borderRadius: 14,
    padding: 5,
    gap: 5,
  },

  tabButton: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 10,
  },

  activeTab: {
    backgroundColor: PURPLE,
  },

  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: darkMode ? theme.subtitle : '#6B7280',
  },

  activeTabText: {
    color: '#FFFFFF',
  },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: darkMode ? theme.card : '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 16,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: darkMode ? theme.border : '#E5E7EB',
    gap: 10,
  },

  searchInput: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 14,
    color: darkMode ? theme.title : '#1F2937',
  },

  listHeading: {
    fontSize: 17,
    fontWeight: '700',
    color: darkMode ? theme.title : '#1F2937',
    marginHorizontal: 18,
    marginTop: 18,
  },

  memberHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: darkMode ? theme.iconBackground : '#EDE9FE',
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    fontSize: 19,
    fontWeight: '800',
    color: darkMode ? theme.accent : PURPLE,
  },

  memberName: {
    fontSize: 16,
    fontWeight: '700',
    color: darkMode ? theme.title : '#1F2937',
  },

  memberStats: {
    flexDirection: 'row',
    gap: 8,
  },

  smallLabel: {
    color: darkMode ? theme.subtitle : '#6B7280',
    fontSize: 11,
    marginBottom: 5,
  },

  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: darkMode ? theme.title : '#1F2937',
  },

  helperText: {
    fontSize: 12,
    color: darkMode ? theme.subtitle : '#6B7280',
    lineHeight: 19,
    marginTop: 6,
  },

  button: {
    backgroundColor: PURPLE,
    borderRadius: 12,
    padding: 14,
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },

  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },

  disabledButton: {
    opacity: 0.45,
  },

  greenButton: {
    backgroundColor: '#059669',
  },

  orangeButton: {
    backgroundColor: '#D97706',
  },

  field: {
    marginTop: 5,
  },

  label: {
    fontSize: 13,
    fontWeight: '700',
    color: darkMode ? theme.title : '#374151',
    marginTop: 14,
    marginBottom: 8,
  },

  input: {
    borderWidth: 1,
    borderColor: darkMode ? theme.inputBorder : '#D1D5DB',
    backgroundColor: darkMode ? theme.input : '#FAFAFC',
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 12,
    fontSize: 15,
    color: darkMode ? theme.title : '#1F2937',
  },

  disabledInput: {
    backgroundColor: darkMode ? theme.disabledBackground : '#E5E7EB',
    color: darkMode ? theme.subtitle : '#6B7280',
  },

  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: darkMode ? theme.divider : '#F0F0F5',
    gap: 10,
  },

  rateHistoryAmount: {
    color: darkMode ? theme.accent : PURPLE,
    fontSize: 18,
    fontWeight: '800',
  },

  loadingBox: {
    padding: 40,
    alignItems: 'center',
  },

  errorCard: {
    backgroundColor: darkMode ? theme.dangerBackground : '#FEE2E2',
    padding: 15,
    borderRadius: 13,
    marginHorizontal: 16,
    marginTop: 14,
  },

  errorText: {
    color: darkMode ? theme.danger : '#B91C1C',
    fontSize: 13,
    lineHeight: 20,
  },

  successCard: {
    backgroundColor: darkMode ? theme.successBackground : '#DCFCE7',
    padding: 15,
    borderRadius: 13,
    marginHorizontal: 16,
    marginTop: 14,
  },

  successText: {
    color: darkMode ? theme.success : '#047857',
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
  },

  warningCard: {
    backgroundColor: darkMode ? theme.warningBackground : '#FEF3C7',
    padding: 15,
    borderRadius: 13,
    marginHorizontal: 16,
    marginTop: 14,
  },

  warningText: {
    color: darkMode ? theme.warning : '#92400E',
    fontSize: 13,
    lineHeight: 20,
  },

  linkText: {
    color: darkMode ? theme.accent : PURPLE,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: darkMode ? theme.overlay : 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },

  modalContent: {
    width: '100%',
    maxWidth: 650,
    maxHeight: '90%',
    backgroundColor: darkMode ? theme.card : '#FFFFFF',
    borderRadius: 22,
    overflow: 'hidden',
  },

  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: darkMode ? theme.border : '#E5E7EB',
    gap: 12,
  },

  modalTitleContainer: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },

  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: darkMode ? theme.title : '#1F2937',
  },

  modalSubtitle: {
    fontSize: 15,
    fontWeight: '600',
    color: darkMode ? theme.accent : PURPLE,
    marginTop: 6,
  },

  closeButton: {
    width: 40,
    height: 40,
    flexShrink: 0,
    borderRadius: 12,
    backgroundColor: darkMode ? theme.surface : '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },

  modalBody: {
    padding: 17,
    paddingBottom: 30,
  },

  memberSummary: {
    flexDirection: 'row',
    backgroundColor: darkMode ? theme.iconBackground : '#F5F3FF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    gap: 10,
  },

  recordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: darkMode ? theme.divider : '#F0F0F5',
    gap: 8,
  },

  monthName: {
    fontSize: 13,
    fontWeight: '700',
    color: darkMode ? theme.title : '#374151',
  },

  recordNote: {
    fontSize: 10,
    color: darkMode ? theme.subtitle : '#6B7280',
    marginTop: 4,
  },

  recordAmount: {
    fontSize: 13,
    fontWeight: '600',
    color: darkMode ? theme.title : '#374151',
    minWidth: 55,
    textAlign: 'right',
  },

  statusBadge: {
    width: 67,
    paddingVertical: 6,
    borderRadius: 15,
    alignItems: 'center',
  },

  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },

  verificationSection: {
    marginTop: 25,
  },

  selectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 12,
  },

  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginTop: 14,
  },

  monthOption: {
    width: '31.5%',
    padding: 11,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: darkMode ? theme.border : '#E5E7EB',
    backgroundColor: darkMode ? theme.input : '#FAFAFC',
  },

  selectedMonth: {
    borderColor: darkMode ? theme.accent : PURPLE,
    backgroundColor: darkMode ? theme.iconBackground : '#EDE9FE',
  },

  disabledMonth: {
    opacity: 0.4,
  },

  optionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },

  optionAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: darkMode ? theme.accent : PURPLE,
    marginTop: 8,
  },

  calculator: {
    padding: 17,
    backgroundColor: darkMode ? theme.iconBackground : '#F3EDFF',
    borderRadius: 15,
    marginTop: 10,
  },

  calculatorAmount: {
    color: darkMode ? theme.accent : PURPLE,
    fontSize: 30,
    fontWeight: '800',
    marginTop: 5,
  },

  emptyBox: {
    alignItems: 'center',
    paddingVertical: 25,
    gap: 10,
  },

  inlineError: {
    padding: 13,
    backgroundColor: darkMode ? theme.dangerBackground : '#FEE2E2',
    borderRadius: 12,
    marginBottom: 14,
  },

  inlineSuccess: {
    padding: 13,
    backgroundColor: darkMode ? theme.successBackground : '#DCFCE7',
    borderRadius: 12,
    marginBottom: 14,
  },

  inlineWarning: {
    padding: 13,
    backgroundColor: darkMode ? theme.warningBackground : '#FEF3C7',
    borderRadius: 12,
    marginTop: 14,
  },

  confirmOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: darkMode ? theme.overlay : 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 15,
    zIndex: 100,
  },

  confirmCard: {
    width: '100%',
    maxWidth: 450,
    backgroundColor: darkMode ? theme.card : '#FFFFFF',
    padding: 22,
    borderRadius: 20,
  },

  confirmMessage: {
    fontSize: 14,
    lineHeight: 23,
    color: darkMode ? theme.subtitle : '#4B5563',
    marginTop: 15,
  },

  confirmActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 22,
  },

  cancelButton: {
    flex: 1,
    backgroundColor: darkMode ? theme.surface : '#F3F4F6',
    padding: 13,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

  cancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: darkMode ? theme.title : '#374151',
  },

  confirmButton: {
    flex: 1,
    backgroundColor: PURPLE,
    padding: 13,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

});
