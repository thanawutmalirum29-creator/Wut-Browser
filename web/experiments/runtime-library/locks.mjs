import { identifier } from './model.mjs';
export const locksAvailable = () => typeof globalThis.navigator?.locks?.request === 'function';
export const profileLockName = profileId => 'wut-owned-runtime-profile-v1:' + identifier(profileId);
// This is cooperative same-storage-bucket coordination, not cookie isolation.
// The returned callback promise must cover the complete operation/cleanup.
export async function withProfileLock(profileId, work) {
  if (!locksAvailable()) throw new Error('web-locks-unavailable');
  return navigator.locks.request(profileLockName(profileId), { mode: 'exclusive', ifAvailable: true }, lock => {
    if (!lock) throw new Error('profile-in-use');
    return work();
  });
}
