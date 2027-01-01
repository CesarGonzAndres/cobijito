import { isCoinProduct } from './coins.js';
// Pure logic: turn a RevenueCat webhook event into the family plan fields. Kept free of Firebase so it can be unit tested.
// RevenueCat event docs: https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields
const ACTIVE = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'SUBSCRIPTION_EXTENDED', 'TEMPORARY_ENTITLEMENT_GRANT']);
// CANCELLATION = auto-renew switched off, access continues until the period ends; BILLING_ISSUE = store keeps retrying (grace).
const KEEP = new Set(['CANCELLATION', 'BILLING_ISSUE', 'SUBSCRIPTION_PAUSED']);

export function kindOf(productId = '') {
  return /year|annual|anual|12m/i.test(productId) ? 'annual' : 'monthly';
}

// -> { familyId, patch } or null when the event should be ignored.
export function planFromEvent(event) {
  if (!event?.type) return null;
  if (isCoinProduct(event.product_id)) return null; // coin packs are one-off purchases, never a subscription
  const familyId = event.app_user_id && !String(event.app_user_id).startsWith('$RCAnonymousID') ? event.app_user_id : (event.aliases || []).find((a) => !String(a).startsWith('$RCAnonymousID'));
  if (!familyId) return null;
  const at = event.event_timestamp_ms || Date.now();
  // While the store retries a failed payment it may grant a grace period: access lasts until that ends, not just the paid period.
  const end = Math.max(event.expiration_at_ms || 0, event.type === 'BILLING_ISSUE' ? event.grace_period_expiration_at_ms || 0 : 0);
  // A store free trial starting (or ending in a paid conversion) means this person has used their one trial.
  const trial = event.period_type === 'TRIAL' || event.is_trial_conversion === true ? { trialUsedAt: at } : {};
  if (ACTIVE.has(event.type)) return { familyId, patch: { plan: kindOf(event.product_id), planEndsAt: end, planEventMs: at, ...trial } };
  if (event.type === 'EXPIRATION') return { familyId, patch: { plan: 'expired', planEndsAt: end, planEventMs: at } };
  if (KEEP.has(event.type)) return { familyId, patch: { planEndsAt: end || undefined, planEventMs: at } };
  return null;
}

const real = (ids) => (ids || []).filter((a) => a && !String(a).startsWith('$RCAnonymousID'));
// "Restore purchases" from another family (e.g. a new one after deleting an account): RevenueCat sends TRANSFER with no
// product or dates, only who it moved from and to. -> { from: [familyId], to: familyId, at } or null
export function transferFromEvent(event) {
  if (event?.type !== 'TRANSFER') return null;
  const from = real(event.transferred_from), to = real(event.transferred_to)[0];
  return to && from.length ? { from: from.filter((f) => f !== to), to, at: event.event_timestamp_ms || Date.now() } : null;
}
