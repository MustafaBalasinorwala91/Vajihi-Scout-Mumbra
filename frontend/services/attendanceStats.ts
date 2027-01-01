import { isAxiosError } from 'axios';
import api from './api';

export const attendanceTypes = ['practice', 'khidmat', 'duties'] as const;
type Kind = typeof attendanceTypes[number];
type Stats = { present: number; absent: number; percentage: number; total?: number; sessions?: number };
type Batch = Record<Kind, Stats | null>;

function parse(value: unknown): Stats | null {
    if (!value || typeof value !== 'object') return null;
    const row = value as Stats;
    return [row.present, row.absent, row.percentage].every(v => typeof v === 'number' && Number.isFinite(v)) ? row : null;
}

export async function loadAttendanceStats(overall: boolean, signal: AbortSignal): Promise<Batch> {
    const path = overall ? '/attendance/overall-stats' : '/attendance/my-stats';
    try {
        const { data } = await api.get(path, { signal });
        return { practice: parse(data?.practice), khidmat: parse(data?.khidmat), duties: parse(data?.duties) };
    } catch (error) {
        // Only fall back when the previous backend has no batch route; do
        // not retry auth, network or other failures three more times.
        if (signal.aborted || !isAxiosError(error) || ![404, 405].includes(error.response?.status ?? 0)) throw error;
        const results = await Promise.allSettled(attendanceTypes.map(type => api.get(path + '/' + type, { signal })));
        const read = (i: number) => { const result = results[i]; return result.status === 'fulfilled' ? parse(result.value.data) : null; };
        return { practice: read(0), khidmat: read(1), duties: read(2) };
    }
}
