import api from './api';

export interface FeeRecord {
    fee_id: string;
    user_id: string;
    month: string;
    amount: number;
    status: 'paid' | 'due';
    paid_date?: string;
    updated_by?: string;
}

export interface FeeStats {
    totalPaid: number;
    totalDue: number;
    paidMembers: number;
    dueMembers: number;
    totalMembers: number;
    collectionRate: number;
    thisMonthDue: number;
}

export interface DetailedFeeRecord extends FeeRecord {
    member_name: string;
    its_no?: string;
    role?: string;
}

export type AnnualFeeStatus =
    | 'paid'
    | 'due'
    | 'deleted'
    | 'not_applicable';

export interface AnnualFeeRecord {
    fee_id: string | null;
    user_id: string;
    month: string;
    amount: number | null;
    status: AnnualFeeStatus;
    paid_date?: string | null;

    verified_by?: string | null;
    verified_by_name?: string | null;
    verified_at?: string | null;

    selectable: boolean;
    generated: boolean;
}

export interface AnnualFeeSummary {
    total_amount: number;
    total_paid: number;
    total_pending: number;
    total_outstanding: number;

    paid_months: number;
    pending_months: number;
    deleted_months: number;
    not_applicable_months: number;
}

export interface FeeMember {
    user_id: string;
    name: string;
    its_no?: string | null;
    picture?: string | null;
    role?: string;
}

export interface AnnualMemberSummary
    extends FeeMember, AnnualFeeSummary {

    is_former_member: boolean;
}

export interface MyAnnualFeesResponse {
    year: number;
    configured: boolean;
    current_month: string;
    billing_start_month?: string | null;

    summary: AnnualFeeSummary;
    fees: AnnualFeeRecord[];
}

export interface MemberAnnualFeesResponse {
    year: number;
    configured: boolean;
    member: FeeMember;
    is_former_member: boolean;

    summary: AnnualFeeSummary;
    fees: AnnualFeeRecord[];
}

export interface AnnualFeesResponse {
    year: number;
    configured: boolean;

    total_members: number;
    total_historical_members: number;

    total_amount: number;
    total_paid: number;
    total_pending: number;
    total_outstanding: number;

    collection_percentage: number;

    members: AnnualMemberSummary[];
}

export interface FeeRate {
    effective_month: string;
    amount: number;
}

export interface FeeSettings {
    configured: boolean;

    monthly_amount: number | null;
    current_monthly_amount: number | null;
    billing_start_month?: string | null;

    current_month?: string;
    next_month?: string;

    rate_history: FeeRate[];

    bank_name?: string | null;
    account_name?: string | null;
    account_number?: string | null;
    ifsc_code?: string | null;

    upi_id?: string | null;
    qr_image_url?: string | null;
    admin_whatsapp?: string | null;
}

export interface UpdateFeeSettingsRequest {
    monthly_amount: number;
    billing_start_month?: string;

    bank_name?: string | null;
    account_name?: string | null;
    account_number?: string | null;
    ifsc_code?: string | null;

    upi_id?: string | null;
    qr_image_url?: string | null;
    admin_whatsapp?: string | null;
}

export interface BulkFeePaymentRequest {
    user_id: string;
    months: string[];
    paid_date: string;
}

export interface BulkFeePaymentResponse {
    message: string;
    member_name: string;

    paid_months: string[];
    failed_months: string[];
    partial_success: boolean;

    paid_count: number;
    total_amount: number;
    paid_date: string;
    verified_by: string;
}

export interface FeeAuditRecord {
    audit_id: string;
    fee_id: string;
    user_id: string;
    month: string;

    action: string;
    reason: string;

    performed_by: string;
    performed_by_name: string;
    performed_at: string;

    before: Record<string, unknown>;
    after: Record<string, unknown>;
}

export interface DeletedFeeRecord
    extends DetailedFeeRecord {

    is_deleted: boolean;
    deleted_by?: string | null;
    deleted_at?: string | null;
    deletion_reason?: string | null;

    verified_by_name?: string | null;
    verified_at?: string | null;
}

export interface FeeCorrectionRequest {
    action: 'correct_date' | 'reverse_payment';
    reason: string;
    paid_date?: string;
}

export const FEE_MONTH_NAMES = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

export function formatFeeAmount(
    amount: number | null | undefined
): string {

    return `₹${(amount ?? 0).toLocaleString(
        'en-IN',
        {
            minimumFractionDigits: 0,
            maximumFractionDigits: 2,
        }
    )}`;
}

export function getFeeMonthName(
    month: string
): string {

    const monthNumber = Number(
        month.split('-')[1]
    );

    return FEE_MONTH_NAMES[monthNumber - 1]
        || month;
}

export function getTodayIST(): string {

    const now = new Date();

    const ist = new Date(
        now.getTime() + 330 * 60 * 1000
    );

    return ist.toISOString().slice(0, 10);
}

export function getCurrentFeeYear(): number {

    return Number(
        getTodayIST().slice(0, 4)
    );
}

export function getFeeErrorMessage(error: unknown): string {
    const fallback = 'Something went wrong. Please try again.';
    if (typeof error !== 'object' || error === null) return fallback;
    const apiError = error as {
        response?: { data?: { detail?: unknown }; status?: number };
        message?: unknown;
        code?: string;
    };
    const detail = apiError.response?.data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(detail)) {
        const messages = detail.map((item: unknown) => {
            if (typeof item === 'object' && item !== null && 'msg' in item && typeof item.msg === 'string') return item.msg;
            return 'Invalid input';
        });
        if (messages.length) return messages.join('\n');
    }
    if (apiError.response?.status === 401) return 'Your session has expired. Please sign in again.';
    if (apiError.response?.status === 403) return 'You do not have permission to perform this operation.';
    if (apiError.code === 'ECONNABORTED' || apiError.code === 'ETIMEDOUT') return 'The request timed out. Refresh records before retrying any payment or other update.';
    if (apiError.code === 'ERR_NETWORK') return 'Unable to reach the server. Check your connection and refresh records before retrying any update.';
    return typeof apiError.message === 'string' && apiError.message.trim() ? apiError.message : fallback;
}

export const feeService = {
    // GET MY ANNUAL FEES
    async getMyAnnualFees(
        year: number
    ): Promise<MyAnnualFeesResponse> {

        const response = await api.get(
            '/fees/my/annual',
            {
                params: { year },
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GET ANNUAL MEMBER SUMMARY
    async getAnnualSummary(
        year: number
    ): Promise<AnnualFeesResponse> {

        const response = await api.get(
            '/fees/annual-summary',
            {
                params: { year },
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GET PARTICULAR MEMBER ANNUAL FEES
    async getMemberAnnualFees(
        userId: string,
        year: number
    ): Promise<MemberAnnualFeesResponse> {

        const response = await api.get(
            `/fees/user/${encodeURIComponent(userId)}/annual`,
            {
                params: { year },
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GET FEE SETTINGS
    async getFeeSettings(): Promise<FeeSettings> {

        const response = await api.get(
            '/fees/settings',
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // UPDATE FEE SETTINGS - ADMIN ONLY
    async updateFeeSettings(
        data: UpdateFeeSettingsRequest
    ) {

        const response = await api.put(
            '/fees/settings',
            data,
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // VERIFY MULTIPLE MONTH PAYMENTS
    async markMultipleFeesPaid(
        data: BulkFeePaymentRequest
    ): Promise<BulkFeePaymentResponse> {

        const response = await api.post(
            '/fees/mark-paid',
            data,
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GENERATE ANNUAL FEES
    async generateAnnualFees(year: number) {

        const response = await api.post(
            `/admin/generate-annual-fees/${year}`,
            {},
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // CORRECT PAYMENT - ADMIN ONLY
    async correctFee(
        feeId: string,
        data: FeeCorrectionRequest
    ) {

        const response = await api.put(
            `/fees/${encodeURIComponent(feeId)}/correct`,
            data,
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // RESTORE DELETED FEE - ADMIN ONLY
    async restoreFee(
        feeId: string,
        reason: string
    ) {

        const response = await api.post(
            `/fees/${encodeURIComponent(feeId)}/restore`,
            { reason },
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GET DELETED FEES - ADMIN ONLY
    async getDeletedFees(year: number): Promise<{ year: number; total_deleted: number; records: DeletedFeeRecord[] }> {

        const response = await api.get(
            '/fees/deleted',
            {
                params: { year },
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GET AUDIT HISTORY - ADMIN ONLY
    async getAuditHistory(year: number): Promise<{ year: number; total_logs: number; logs: FeeAuditRecord[] }> {

        const response = await api.get(
            '/fees/audit',
            {
                params: { year },
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GET ALL FEES
    async getAllFees(): Promise<FeeRecord[]> {
        const response = await api.get('/fees/all', {
            withCredentials: true,
        });

        return response.data;
    },

    // GET ALL DETAILED FEES
    async getAllDetailedFees(): Promise<DetailedFeeRecord[]> {
        const response = await api.get('/fees/all-detailed', {
            withCredentials: true,
        });

        return response.data;
    },

    // GET MY FEES
    async getMyFees() {
        const response = await api.get('/fees/my', {
            withCredentials: true,
        });

        return response.data;
    },

    // CREATE OR UPDATE FEE
    async updateFee(data: {
        user_id: string;
        month: string;
        amount: number;
        status: string;
        paid_date?: string | null;
    }) {

        const response = await api.post('/fees', data, {
            withCredentials: true,
        });

        return response.data;
    },

    // SOFT DELETE FEE - ADMIN ONLY
    async deleteFee(
        feeId: string,
        reason: string
    ) {

        const response = await api.delete(
            `/fees/${encodeURIComponent(feeId)}`,
            {
                data: { reason },
                withCredentials: true,
            }
        );

        return response.data;
    },

    // GENERATE MONTHLY FEES
    async generateMonthlyFees(month: string) {

        const response = await api.post(
            `/admin/generate-fees/${encodeURIComponent(month)}`,
            {},
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // SEND FEES REMINDER
    async sendReminders() {
        const response = await api.post(
            '/fees/send-reminders',
            {},
            {
                withCredentials: true,
            }
        );

        return response.data;
    },

    // CALCULATE DASHBOARD STATS
    calculateStats(fees: FeeRecord[]): FeeStats {

        const totalPaid = fees
            .filter((f) => f.status === 'paid')
            .reduce((sum, fee) => sum + fee.amount, 0);

        const totalDue = fees
            .filter((f) => f.status === 'due')
            .reduce((sum, fee) => sum + fee.amount, 0);

        const paidMembers = new Set(
            fees
                .filter((f) => f.status === 'paid')
                .map((f) => f.user_id)
        ).size;

        const dueMembers = new Set(
            fees
                .filter((f) => f.status === 'due')
                .map((f) => f.user_id)
        ).size;

        const totalMembers = new Set(
            fees.map((f) => f.user_id)
        ).size;

        const collectionRate =
            totalPaid + totalDue > 0
                ? (totalPaid / (totalPaid + totalDue)) * 100
                : 0;

        const currentMonth = getTodayIST().slice(0, 7);

        const thisMonthDue = fees
            .filter(
                (f) =>
                    f.month === currentMonth &&
                    f.status === 'due'
            )
            .reduce((sum, fee) => sum + fee.amount, 0);

        return {
            totalPaid,
            totalDue,
            paidMembers,
            dueMembers,
            totalMembers,
            collectionRate,
            thisMonthDue,
        };
    },
};
