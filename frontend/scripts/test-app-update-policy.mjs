// Runs on Node 22.6+ with native TypeScript type stripping.
import assert from 'node:assert/strict';
import {
    installedCode, isOfficialBuildUrl, isRequiredRelease, releaseChannel,
    requiresNewBinary, validateRelease,
} from '../services/appUpdatePolicy.ts';

const url = 'https://expo.dev/accounts/mustafabalasinorwala/projects/vajihi-scout-mumbra/builds/00000000-1111-2222-3333-444444444444';
const info = {
    channel: 'production', version: '4.3.0', version_code: 50,
    download_url: url, min_supported_version_code: 0,
    release_notes: ['Secure QR attendance'],
};
let checks = 0;
const equal = (a, b) => { assert.deepEqual(a, b); checks += 1; };
const throws = fn => { assert.throws(fn); checks += 1; };

equal(releaseChannel(false, 'production'), 'production');
equal(releaseChannel(true, null), 'push-test');
equal(releaseChannel(true, 'push-test'), 'push-test');
equal(releaseChannel(true, 'production'), null);
equal(releaseChannel(false, 'preview'), null);
equal(releaseChannel(false, null), null);
equal(installedCode('49'), 49);
equal(installedCode('0'), null);
equal(installedCode('01'), null);
equal(installedCode('49.0'), null);
equal(installedCode(null), null);
equal(installedCode('2100000001'), null);
equal(validateRelease({ release: null }, 'production'), null);
equal(validateRelease({ release: info }, 'production'), info);
equal(requiresNewBinary(info, 49), true);
equal(requiresNewBinary(info, 50), false);
equal(requiresNewBinary(info, 51), false);
equal(isRequiredRelease(info, 49), false);
equal(isRequiredRelease({ ...info, min_supported_version_code: 50 }, 49), true);
equal(isRequiredRelease({ ...info, min_supported_version_code: 50 }, 50), false);
equal(isOfficialBuildUrl(url), true);
for (const bad of [url + '\n', url + '#x', url + '?a=b', url.replace('expo.dev', 'expo.dev.evil.invalid'),
    url.replace('mustafabalasinorwala', 'someone'), 'javascript:alert(1)', 'https://expo.dev/artifacts/eas/unverified.apk']) {
    equal(isOfficialBuildUrl(bad), false);
    throws(() => validateRelease({ release: { ...info, download_url: bad } }, 'production'));
}
for (const bad of [null, {}, [], { release: [] }, { release: { ...info, version_code: '50' } },
    { release: { ...info, version: '4.3.0\n' } }, { release: { ...info, min_supported_version_code: 51 } },
    { release: { ...info, release_notes: [3] } }, { release: { ...info, channel: 'push-test' } }]) {
    throws(() => validateRelease(bad, 'production'));
}
console.log(`${checks} app update policy assertions passed.`);
