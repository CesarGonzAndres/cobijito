import test from 'node:test';
import assert from 'node:assert/strict';
import { newFamily, TRIAL_DAYS } from './trial.js';

test('first family gets a 30-day demo ending on the server clock', () => {
  const f = newFamily({ uid: 'u1', used: false, now: 1000 });
  assert.deepEqual(f, { ownerUid: 'u1', createdAt: 1000, schemaVersion: 1, plan: 'demo', trialEndsAt: 1000 + TRIAL_DAYS * 864e5 });
  assert.equal(TRIAL_DAYS, 30);
});
test('someone who already used the free month gets a pending family with no trial dates', () => {
  const f = newFamily({ uid: 'u1', used: true, now: 1000 });
  assert.equal(f.plan, 'pending');
  assert.equal(f.trialEndsAt, undefined);
});
