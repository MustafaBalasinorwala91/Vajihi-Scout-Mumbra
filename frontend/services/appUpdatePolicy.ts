export type ReleaseChannel = 'production' | 'push-test';

export type AndroidRelease = {
    channel: ReleaseChannel;
    version: string;
    version_code: number;
    download_url: string;
    min_supported_version_code: number;
    release_notes: string[];
};

const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const BUILD_URL = /^https:\/\/expo\.dev\/accounts\/mustafabalasinorwala\/projects\/vajihi-scout-mumbra\/builds\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/?$/;
const MAX_CODE = 2100000000;
const isCode = (value: unknown, allowZero = false): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1) && value <= MAX_CODE;

export function installedCode(value: unknown): number | null {
    if (typeof value !== 'string' || !/^[1-9][0-9]{0,9}$/.test(value)) return null;
    const code = Number(value);
    return isCode(code) ? code : null;
}

export function releaseChannel(isPushTest: boolean, updateChannel: unknown): ReleaseChannel | null {
    // Test builds disable OTA, so an explicit build-time marker is needed.
    if (isPushTest) return updateChannel === null || updateChannel === 'push-test' ? 'push-test' : null;
    return updateChannel === 'production' ? 'production' : null;
}

export function isOfficialBuildUrl(value: unknown): value is string {
    return typeof value === 'string' && value.trim() === value && BUILD_URL.test(value);
}

export function validateRelease(data: unknown, expectedChannel: ReleaseChannel): AndroidRelease | null {
    if (!data || typeof data !== 'object' || !('release' in data)) {
        throw new Error('Invalid update response');
    }
    if (data.release === null) return null;
    if (!data.release || typeof data.release !== 'object') throw new Error('Invalid release');
    const row = data.release as Partial<AndroidRelease>;
    if (row.channel !== expectedChannel ||
        typeof row.version !== 'string' || row.version.trim() !== row.version || row.version.length > 32 || !VERSION.test(row.version) ||
        !isCode(row.version_code) || !isCode(row.min_supported_version_code, true) ||
        row.min_supported_version_code > row.version_code ||
        !isOfficialBuildUrl(row.download_url) ||
        !Array.isArray(row.release_notes) || row.release_notes.length > 8 ||
        row.release_notes.some(note => typeof note !== 'string' || !note.trim() || note.length > 180)) {
        throw new Error('Invalid release information');
    }
    return {
        channel: row.channel,
        version: row.version,
        version_code: row.version_code,
        min_supported_version_code: row.min_supported_version_code,
        download_url: row.download_url,
        release_notes: row.release_notes,
    };
}

export function requiresNewBinary(release: AndroidRelease, actualCode: number) {
    return isCode(actualCode) && release.version_code > actualCode;
}

export function isRequiredRelease(release: AndroidRelease, actualCode: number) {
    return requiresNewBinary(release, actualCode) && actualCode < release.min_supported_version_code;
}
