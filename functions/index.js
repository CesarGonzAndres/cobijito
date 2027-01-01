import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { timingSafeEqual } from 'node:crypto';
import { planFromEvent, transferFromEvent } from './plan.js';
import { coinEvent, planSpend, GUIDE_PRICES } from './coins.js';

initializeApp();
const db = getFirestore();
const REGION = 'southamerica-west1';
// Set with: firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH   (same value goes in RevenueCat > Webhooks > Authorization header)
const webhookAuth = defineSecret('REVENUECAT_WEBHOOK_AUTH');
// Cost and abuse caps: a flood of calls can never scale past these many copies.
const LIMITS = { region: REGION, maxInstances: 10, timeoutSeconds: 30, memory: '256MiB' };
// Flip to true (and register App Check in the Firebase console) so only the genuine app can call deleteAccount.
const ENFORCE_APP_CHECK = false;
const same = (a = '', b = '') => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// RevenueCat calls this on every purchase, renewal, cancellation and expiration. It is the ONLY thing that writes a paid plan.
export const revenuecatWebhook = onRequest({ ...LIMITS, secrets: [webhookAuth] }, async (req, res) => {
  if (req.method !== 'POST' || !same(req.get('Authorization') || '', webhookAuth.value())) { res.status(401).send('no'); return; }
  const coin = coinEvent(req.body?.event);
  if (coin) { // bought Puntadas: credit (or take back on a refund) once per store transaction
    const wallet = db.doc(`families/${coin.familyId}/wallet/paid`), tx = db.doc(`families/${coin.familyId}/walletTx/${coin.txId.replace(/\//g, '_')}`);
    await db.runTransaction(async (t) => {
      if ((await t.get(tx)).exists || !(await t.get(db.doc(`families/${coin.familyId}`))).exists) return;
      const cur = (await t.get(wallet)).data()?.coins || 0;
      t.set(wallet, { coins: cur + coin.delta, updatedAt: Date.now() }); t.set(tx, { delta: coin.delta, at: Date.now() });
    });
    res.status(200).send('ok'); return;
  }
  const move = transferFromEvent(req.body?.event);
  if (move) { await transferPlan(move); res.status(200).send('ok'); return; }
  const r = planFromEvent(req.body?.event);
  if (!r) { res.status(200).send('ignored'); return; }
  const ref = db.doc(`families/${r.familyId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return; // unknown family (e.g. a test purchase): nothing to update
    if (snap.data().plan === 'free') return; // founders' families are set by hand and must never be changed by a purchase event
    if ((snap.data().planEventMs || 0) > r.patch.planEventMs) return; // an older event arriving late
    const patch = Object.fromEntries(Object.entries(r.patch).filter(([, v]) => v !== undefined));
    tx.update(ref, patch);
    // Server-only copy of the subscription (no rules match it, so phones cannot read or write it). It outlives the family, so a
    // later "restore purchases" on a new family knows what was bought.
    tx.set(db.doc(`subscriptions/${r.familyId}`), patch, { merge: true });
    if (patch.trialUsedAt) { // remember it per person too, so a new family from the same account gets no second trial
      const members = await ref.collection('members').get();
      for (const m of members.docs) tx.set(db.doc(`trialsUsed/${m.id}`), { at: patch.trialUsedAt }, { merge: true });
    }
  });
  res.status(200).send('ok');
});

// Move a subscription to the family that restored it. 'free' families are never touched.
async function transferPlan({ from, to, at }) {
  await db.runTransaction(async (tx) => {
    const target = db.doc(`families/${to}`), cur = await tx.get(target);
    if (!cur.exists || cur.data().plan === 'free' || (cur.data().planEventMs || 0) > at) return;
    let best = null; const olds = [];
    for (const id of from) {
      const record = (await tx.get(db.doc(`subscriptions/${id}`))).data(), fam = await tx.get(db.doc(`families/${id}`));
      const s = record || fam.data();
      if (fam.exists && fam.data().plan !== 'free') olds.push(fam.ref);
      if (s && ['monthly', 'annual'].includes(s.plan) && (s.planEndsAt || 0) > (best?.planEndsAt || Date.now())) best = s;
    }
    if (!best) return; // nothing running to move
    const patch = { plan: best.plan, planEndsAt: best.planEndsAt, planEventMs: at };
    tx.update(target, patch);
    tx.set(db.doc(`subscriptions/${to}`), patch, { merge: true });
    for (const ref of olds) tx.update(ref, { plan: 'expired', planEventMs: at });
  });
}

// Redeem a guide with Puntadas. Earned coins are counted by the phone; whatever they do not cover is taken from the
// bought-coin wallet here, atomically, and the guide is added to the family's owned list.
export const redeemGuide = onCall({ ...LIMITS, maxInstances: 5, enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { id, fromEarned } = request.data || {};
  const price = GUIDE_PRICES[id];
  if (!price) throw new HttpsError('invalid-argument', 'unknown-guide');
  const fid = (await db.doc(`users/${uid}`).get()).data()?.familyId;
  if (!fid || !(await db.doc(`families/${fid}/members/${uid}`).get()).exists) throw new HttpsError('permission-denied', 'not-a-member');
  const wallet = db.doc(`families/${fid}/wallet/paid`), state = db.doc(`families/${fid}/rewards/state`);
  return db.runTransaction(async (t) => {
    const owned = (await t.get(state)).data()?.owned || [];
    if (owned.includes(id)) return { ok: true, already: true };
    const paid = (await t.get(wallet)).data()?.coins || 0;
    const plan = planSpend({ paid, price, fromEarned: Math.floor(Number(fromEarned) || 0) });
    if (!plan.ok) throw new HttpsError('failed-precondition', plan.reason);
    if (plan.paidPart) t.set(wallet, { coins: paid - plan.paidPart, updatedAt: Date.now() });
    t.set(state, { owned: [...owned, id], paidSpent: { [id]: plan.paidPart } }, { merge: true });
    return { ok: true, paidPart: plan.paidPart };
  });
});

// Deletes the caller's account. The last person in a family takes the whole family (children, entries, invite) with them.
export const deleteAccount = onCall({ ...LIMITS, maxInstances: 5, enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  // A stolen or left-over session must not be able to wipe an account: require a sign-in from the last 10 minutes.
  if (Date.now() / 1000 - (request.auth.token.auth_time || 0) > 600) throw new HttpsError('failed-precondition', 'recent-login-required');
  const userRef = db.doc(`users/${uid}`);
  const fid = (await userRef.get()).data()?.familyId;
  if (fid) {
    const fam = db.doc(`families/${fid}`);
    const members = await fam.collection('members').get();
    const mine = members.docs.find((d) => d.id === uid);
    const parents = members.docs.filter((d) => d.data().role !== 'cuidador');
    const mineIsCare = mine?.data().role === 'cuidador';
    if (!mineIsCare && parents.length <= 1) { // the last parent takes the whole family (children, entries, caregivers, invites) with them
      const f = (await fam.get()).data() || {};
      for (const code of [f.inviteCode, f.careCode]) if (code) await db.doc(`invites/${code}`).delete();
      await db.recursiveDelete(fam); // family doc + every subcollection (members, roles, babies/*/events, meta)
    } else if (mine) {
      const { role, seat } = mine.data();
      await mine.ref.delete();
      const seatId = seat || role; // caregivers hold seat care1/care2, parents papa/mama
      if (seatId) await fam.collection("roles").doc(seatId).delete();
    }
  }
  await userRef.delete().catch(() => {});
  await getAuth().deleteUser(uid);
  return { ok: true };
});

// At most 4 children per family (keeps one subscription for one household). Rules cannot count documents, so this trigger removes
// a child created beyond the 4th. A family that already has more keeps every child; it just cannot add another.
const MAX_BABIES = 4;
export const limitBabies = onDocumentCreated({ document: 'families/{fid}/babies/{bid}', region: REGION, maxInstances: 5 }, async (event) => {
  const col = db.collection(`families/${event.params.fid}/babies`);
  const all = (await col.orderBy('createdAt').get()).docs;
  if (all.length > MAX_BABIES && all.slice(MAX_BABIES).some((d) => d.id === event.params.bid)) await db.recursiveDelete(col.doc(event.params.bid));
});
