import test from 'node:test';
import assert from 'node:assert/strict';
import { coinEvent, planSpend, GUIDE_PRICES, COIN_PACKS } from './coins.js';
import { planFromEvent } from './plan.js';
import { CATALOG } from '../public/rewards.js';

const ev = (o) => ({ app_user_id: 'fam1', transaction_id: 't1', product_id: 'cobijito_coins_400', ...o });
test('a coin pack purchase credits the family once per transaction', () => {
  assert.deepEqual(coinEvent(ev({ type: 'NON_RENEWING_PURCHASE' })), { familyId: 'fam1', txId: 't1', delta: 400 });
});
test('a refund takes the coins back, with its own idempotency key', () => {
  assert.deepEqual(coinEvent(ev({ type: 'CANCELLATION' })), { familyId: 'fam1', txId: 't1:refund', delta: -400 });
});
test('other products and anonymous users are ignored', () => {
  assert.equal(coinEvent(ev({ type: 'NON_RENEWING_PURCHASE', product_id: 'cobijito_monthly_499' })), null);
  assert.equal(coinEvent(ev({ type: 'NON_RENEWING_PURCHASE', app_user_id: '$RCAnonymousID:x' })), null);
});
test('a coin pack must never change the subscription plan', () => {
  // The plan webhook treats NON_RENEWING_PURCHASE as "paid"; coin packs have to be filtered before it.
  assert.ok(planFromEvent(ev({ type: 'NON_RENEWING_PURCHASE' })) === null);
});
test('spending: earned coins first, the rest from bought coins', () => {
  assert.deepEqual(planSpend({ paid: 500, price: 300, fromEarned: 100 }), { ok: true, paidPart: 200 });
  assert.deepEqual(planSpend({ paid: 0, price: 300, fromEarned: 300 }), { ok: true, paidPart: 0 });
  assert.equal(planSpend({ paid: 50, price: 300, fromEarned: 100 }).ok, false);
  assert.equal(planSpend({ paid: 50, price: 300, fromEarned: -5 }).ok, false);
});
test('server prices match the shop in the app', () => {
  for (const c of CATALOG) assert.equal(GUIDE_PRICES[c.id], c.price, c.id);
  assert.equal(Object.keys(GUIDE_PRICES).length, CATALOG.length);
  assert.ok(Object.values(COIN_PACKS).every((n) => n > 0));
});
