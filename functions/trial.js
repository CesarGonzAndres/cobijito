// The free month is decided on the server so a phone cannot pick its own end date.
export const TRIAL_DAYS = 30;
const DAY = 864e5;

// Fields of the new family. A person who already had the free month (trialsUsed/{uid} exists) gets a 'pending' family:
// the app shows the subscribe screen and nothing can be logged until a store subscription is confirmed.
export function newFamily({ uid, used, now }) {
  const base = { ownerUid: uid, createdAt: now, schemaVersion: 1 };
  return used ? { ...base, plan: 'pending' } : { ...base, plan: 'demo', trialEndsAt: now + TRIAL_DAYS * DAY };
}
