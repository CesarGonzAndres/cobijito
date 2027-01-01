import test from 'node:test';
import assert from 'node:assert/strict';
import { planFromEvent, kindOf, transferFromEvent } from './plan.js';

const base = { app_user_id: 'fam1', event_timestamp_ms: 1000, expiration_at_ms: 5000 };
test('first purchase of an annual product sets annual until the expiration', () => {
  const r = planFromEvent({ ...base, type: 'INITIAL_PURCHASE', product_id: 'cobijito_annual_2999' });
  assert.deepEqual(r, { familyId: 'fam1', patch: { plan: 'annual', planEndsAt: 5000, planEventMs: 1000 } });
});
test('renewal of a monthly product keeps monthly and moves the end date', () => {
  assert.equal(planFromEvent({ ...base, type: 'RENEWAL', product_id: 'cobijito_monthly_499' }).patch.plan, 'monthly');
});
test('expiration marks the plan expired', () => {
  assert.equal(planFromEvent({ ...base, type: 'EXPIRATION', product_id: 'x' }).patch.plan, 'expired');
});
test('cancellation keeps access until the end date (no plan change)', () => {
  const r = planFromEvent({ ...base, type: 'CANCELLATION', product_id: 'x' });
  assert.equal(r.patch.plan, undefined); assert.equal(r.patch.planEndsAt, 5000);
});
test('anonymous ids are ignored, aliases are used', () => {
  assert.equal(planFromEvent({ ...base, type: 'RENEWAL', app_user_id: '$RCAnonymousID:abc', aliases: ['$RCAnonymousID:abc', 'fam9'] }).familyId, 'fam9');
  assert.equal(planFromEvent({ ...base, type: 'RENEWAL', app_user_id: '$RCAnonymousID:abc', aliases: [] }), null);
});
test('unknown event types and empty input are ignored', () => {
  assert.equal(planFromEvent({ ...base, type: 'TEST' }), null);
  assert.equal(planFromEvent(null), null);
});
test('kindOf recognises annual product names', () => {
  assert.equal(kindOf('premium_yearly'), 'annual'); assert.equal(kindOf('premium_monthly'), 'monthly');
});
test('a store free-trial start (period_type TRIAL) unlocks the family until the trial end', () => {
  const r = planFromEvent({ ...base, type: 'INITIAL_PURCHASE', period_type: 'TRIAL', product_id: 'cobijito_monthly_499' });
  assert.equal(r.patch.plan, 'monthly'); assert.equal(r.patch.planEndsAt, 5000);
});
test('a trial start records that the free trial was used; a plain renewal does not', () => {
  assert.equal(planFromEvent({ ...base, type: 'INITIAL_PURCHASE', period_type: 'TRIAL', product_id: 'cobijito_monthly_499' }).patch.trialUsedAt, 1000);
  assert.equal(planFromEvent({ ...base, type: 'RENEWAL', period_type: 'NORMAL', product_id: 'cobijito_monthly_499' }).patch.trialUsedAt, undefined);
  assert.equal(planFromEvent({ ...base, type: 'INITIAL_PURCHASE', period_type: 'NORMAL', product_id: 'cobijito_monthly_499' }).patch.trialUsedAt, undefined);
});
test('a billing issue with a grace period keeps access until the grace ends', () => {
  assert.equal(planFromEvent({ ...base, type: 'BILLING_ISSUE', product_id: 'x', grace_period_expiration_at_ms: 9000 }).patch.planEndsAt, 9000);
});
test('a transfer names the old and new family, ignoring anonymous ids', () => {
  assert.deepEqual(transferFromEvent({ type: 'TRANSFER', event_timestamp_ms: 7, transferred_from: ['$RCAnonymousID:a', 'old'], transferred_to: ['new'] }), { from: ['old'], to: 'new', at: 7 });
  assert.equal(transferFromEvent({ type: 'TRANSFER', transferred_from: ['$RCAnonymousID:a'], transferred_to: ['new'] }), null);
});
