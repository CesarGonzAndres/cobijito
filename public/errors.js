// Turns Firebase/network errors into a short sentence key, so nobody sees "Firebase: Error (auth/...)".
// Returns null for things the person did on purpose (closing the Google window).
const MAP = {
  'auth/popup-closed-by-user': null, 'auth/cancelled-popup-request': null, 'auth/user-cancelled': null,
  'auth/invalid-credential': 'errCreds', 'auth/wrong-password': 'errCreds', 'auth/user-not-found': 'errCreds', 'auth/invalid-login-credentials': 'errCreds',
  'auth/email-already-in-use': 'errEmailUsed', 'auth/weak-password': 'errWeakPass', 'auth/invalid-email': 'errBadEmail', 'auth/missing-email': 'errBadEmail',
  'auth/too-many-requests': 'errTooMany', 'auth/network-request-failed': 'errNet', 'unavailable': 'errNet', 'deadline-exceeded': 'errNet', 'functions/unavailable': 'errNet',
  'auth/user-disabled': 'errDisabled', 'permission-denied': 'errDenied',
};
export function errorKey(e) {
  const code = e?.code || '';
  if (code in MAP) return MAP[code];
  if (/network|failed to fetch|offline/i.test(e?.message || '')) return 'errNet';
  if (code.startsWith('auth/') || /^Firebase/i.test(e?.message || '')) return 'errGeneric';
  return undefined; // not a known technical error: caller may show its own message
}
export function friendly(e, t) {
  const k = errorKey(e);
  if (k === null) return '';
  if (k) return t(k);
  return e?.message || t('errGeneric');
}
