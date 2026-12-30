// Data layer. Two backends with the same shape:
//  - Firebase (shared, real time) when firebase-config.js has an apiKey
//  - Local (this device only) for testing before Firebase is set up
// Event: { id, type: 'sleep'|'nursing'|'bottle'|'diaper', start: ms, end: ms|null,
//          side?: 'L'|'R', ml?: number, kind?: 'pee'|'poo'|'both', how?: 'crib'|'arms'|'stroller'|'walk' (sleep only), by?: string }
import { firebaseConfig } from './firebase-config.js';
import { appConfig } from './app-config.js';
import { parseInviteCode } from './invite-link.js';

const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
export const RECENT_DAYS = 14;
export const isLocal = !firebaseConfig.apiKey;

export async function createStore() {
  return isLocal ? localStore() : firebaseStore();
}

function localStore() {
  const listeners = new Set(), setListeners = new Set(), babyListeners = new Set(), healthListeners = new Set();
  const readBabies = () => JSON.parse(localStorage.getItem('bt-babies') || '[{"id":"b1","name":""}]');
  const writeBabies = (bs) => { localStorage.setItem('bt-babies', JSON.stringify(bs)); babyListeners.forEach(cb => cb(bs)); };
  let bid = localStorage.getItem('bt-bid') || 'b1';
  // the first child keeps the original keys so earlier local data still shows
  const KEY = () => bid === 'b1' ? 'bt-events' : 'bt-events-' + bid, SKEY = () => bid === 'b1' ? 'bt-settings' : 'bt-settings-' + bid;
  const HKEY = () => bid === 'b1' ? 'bt-health' : 'bt-health-' + bid;
  const read = () => JSON.parse(localStorage.getItem(KEY()) || '[]');
  const write = (evs) => { localStorage.setItem(KEY(), JSON.stringify(evs)); emit(); };
  const emit = () => { const evs = read().sort((a, b) => b.start - a.start); listeners.forEach(cb => cb(evs)); };
  const shiftListeners = new Set(), emitShifts = () => shiftListeners.forEach((cb) => cb(JSON.parse(localStorage.getItem('bt-shifts') || 'null')));
  const readSet = () => JSON.parse(localStorage.getItem(SKEY()) || '{}');
  window.addEventListener('storage', (e) => { if (e.key === KEY()) emit(); if (e.key === 'bt-shifts') emitShifts(); if (e.key === SKEY()) setListeners.forEach(cb => cb(readSet())); });
  return {
    user: { email: 'local', name: 'Test', verified: true },
    // tests set 'bt-new' to walk through the first steps as a new person: signed out, then no family yet
    onAuth(cb) { this._auth = cb; cb(localStorage.getItem('bt-new') === '1' ? null : this.user); },
    async login() { if (localStorage.getItem('bt-new') === '1') localStorage.setItem('bt-new', '2'); this._auth?.(this.user); }, async loginApple() {}, async logout() {},
    subscribe(cb, onErr) { listeners.add(cb); emit(); return () => listeners.delete(cb); },
    async add(ev) { const id = crypto.randomUUID(); const evs = read(); evs.push({ ...ev, id, by: 'Test' }); write(evs); return id; },
    async update(id, patch) { write(read().map(e => e.id === id ? { ...e, ...patch } : e)); },
    async remove(id) { write(read().filter(e => e.id !== id)); },
    subscribeSettings(cb) { setListeners.add(cb); cb(readSet()); return () => setListeners.delete(cb); },
    // health log (growth, vaccines, temperature, medicines): a separate list per child, kept in full (not just the last 14 days)
    subscribeHealth(cb) {
      const hk = () => (bid === 'b1' ? 'bt-health' : 'bt-health-' + bid), cur = hk();
      const emitH = () => cb(JSON.parse(localStorage.getItem(cur) || '[]').sort((a, b) => b.at - a.at));
      healthListeners.add(emitH); emitH(); return () => healthListeners.delete(emitH);
    },
    async addHealth(r) { const k = HKEY(); const id = crypto.randomUUID(); localStorage.setItem(k, JSON.stringify([...JSON.parse(localStorage.getItem(k) || '[]'), { ...r, id, by: 'Test' }])); healthListeners.forEach((f) => f()); return id; },
    async updateHealth(id, patch) { const k = HKEY(); localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k) || '[]').map((x) => (x.id === id ? { ...x, ...patch } : x)))); healthListeners.forEach((f) => f()); },
    async removeHealth(id) { const k = HKEY(); localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k) || '[]').filter((x) => x.id !== id))); healthListeners.forEach((f) => f()); },
    async saveSettings(s) {
      const v = { ...readSet(), ...s }; localStorage.setItem(SKEY(), JSON.stringify(v)); setListeners.forEach(cb => cb(v));
      if (s.babyName !== undefined) writeBabies(readBabies().map(x => x.id === bid ? { ...x, name: s.babyName } : x));
    },
    onSync() {},
    // children
    subscribeBabies(cb) { babyListeners.add(cb); cb(readBabies()); return () => babyListeners.delete(cb); },
    get babyId() { return bid; },
    setBaby(id) { bid = id; localStorage.setItem('bt-bid', id); },
    async addBaby(name, extra = {}) { const id = crypto.randomUUID().slice(0, 8); writeBabies([...readBabies(), { id, name }]); localStorage.setItem('bt-settings-' + id, JSON.stringify({ babyName: name, ...extra })); return id; },
    async babyInfo(id) { return JSON.parse(localStorage.getItem(id === 'b1' ? 'bt-settings' : 'bt-settings-' + id) || '{}'); },
    // Removes one child with everything logged for them. The caller switches to another child first.
    async deleteBaby(id) {
      localStorage.removeItem(id === 'b1' ? 'bt-events' : 'bt-events-' + id); localStorage.removeItem(id === 'b1' ? 'bt-settings' : 'bt-settings-' + id); localStorage.removeItem(id === 'b1' ? 'bt-health' : 'bt-health-' + id);
      writeBabies(readBabies().filter((x) => x.id !== id));
    },
    async loadFamily() { return localStorage.getItem('bt-new') === '2' ? null : { id: 'local' }; },
    async createFamily(babyName, role, extra = {}) { localStorage.removeItem('bt-new'); localStorage.setItem('bt-role', role); await this.saveSettings({ babyName, ...extra }); },
    async joinFamily() { localStorage.removeItem('bt-new'); },
    async inviteCode() { return 'LOCAL000'; }, async newInviteCode() { return 'LOCAL000'; },
    async members() { // tests set 'bt-partner' (a name) to have both parents
      const mine = this.role(), other = localStorage.getItem('bt-partner');
      return [{ uid: 'local', name: 'Test', role: mine }, ...(other ? [{ uid: 'local2', name: other, role: mine === 'mama' ? 'papa' : 'mama' }] : [])];
    },
    subscribeShifts(cb) { shiftListeners.add(cb); cb(JSON.parse(localStorage.getItem('bt-shifts') || 'null')); return () => shiftListeners.delete(cb); },
    async saveShifts(patch) { localStorage.setItem('bt-shifts', JSON.stringify({ ...JSON.parse(localStorage.getItem('bt-shifts') || '{}'), ...patch })); emitShifts(); },
    role() { return localStorage.getItem('bt-role') || 'papa'; }, // tests set 'cuidador' to see the caregiver screens
    async careCode() { return 'CARE000000'; }, async removeCaregiver() {}, async myFamilies() { return []; }, async switchFamily() {}, async peekInvite() { return null; },
    async plan() { return { plan: 'free' }; },
    async trialUsed() { return false; },
    subscribePlan(cb) { cb({ plan: 'free' }); return () => {}; },
    familyId() { return 'local'; },
    async loginEmail() {}, async signUpEmail() {}, async resendVerification() {}, async refreshUser() { return this.user; }, async controls() { return {}; }, async resetPassword() {}, async saveConsent() {},
    async allEvents() { return read().sort((a, b) => b.start - a.start); },
    async eventsBefore(ms) { return read().filter((e) => e.start < ms).sort((a, b) => b.start - a.start).slice(0, 100); },
    async leaveFamily() {}, async deleteAccount() {},
    async hasLegacy() { return false; }, async importLegacy() {},
    async loadRewards() { return JSON.parse(localStorage.getItem('bt-rewards') || '{"days":{},"bonus":{},"owned":[]}'); },
    subscribeWallet(cb) { cb(Number(localStorage.getItem('bt-wallet') || 0)); return () => {}; },
    async saveRewards(patch) { const v = JSON.parse(localStorage.getItem('bt-rewards') || '{"days":{},"bonus":{},"owned":[]}'); localStorage.setItem('bt-rewards', JSON.stringify({ days: { ...v.days, ...patch.days }, bonus: { ...v.bonus, ...patch.bonus }, owned: [...new Set([...v.owned, ...patch.owned])] })); },
  };
}

const fire = (p) => p.catch((e) => window.dispatchEvent(new CustomEvent('store-error', { detail: e })));

async function firebaseStore() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(firebaseConfig);
  // App Check (web): off until appCheckSiteKey (reCAPTCHA Enterprise) is set in app-config.js. Native apps need their own provider.
  if (appConfig.appCheckSiteKey && !window.Capacitor?.isNativePlatform?.()) {
    try {
      const AC = await import(FB + 'firebase-app-check.js');
      AC.initializeAppCheck(app, { provider: new AC.ReCaptchaEnterpriseProvider(appConfig.appCheckSiteKey), isTokenAutoRefreshEnabled: true });
    } catch (e) { console.warn('App Check', e); }
  }
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, {
    localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
  });
  // Data lives in families/{fid}/events and families/{fid}/meta/settings; a user points at their family via users/{uid}.
  let fid = null;
  const me = () => auth.currentUser;
  const fam = (...p) => F.doc(db, 'families', fid, ...p);
  let myRole = 'papa'; // 'papa' | 'mama' | 'cuidador' (grandmother, nanny)
  let bid = null; // the child being looked at; each child has its own events and settings
  const babyDoc = (id = bid) => fam('babies', id);
  const eventsCol = () => F.collection(db, 'families', fid, 'babies', bid, 'events');
  const settingsDoc = () => fam('babies', bid, 'meta', 'settings');
  const healthCol = () => F.collection(db, 'families', fid, 'babies', bid, 'health');
  const shiftsDoc = () => fam('night', 'shifts'); // one per family: the night is split the same whatever child is open
  const babiesCol = () => F.collection(db, 'families', fid, 'babies');
  const pickBaby = (list) => { const saved = localStorage.getItem('bid:' + fid); bid = list.find((b) => b.id === saved)?.id || list[0].id; };
  const memberData = (extra = {}) => ({ email: me().email, name: (me().displayName || me().email).split(' ')[0], joinedAt: Date.now(), ...extra });
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  const batched = async (refs, fn) => { // Firestore batches hold up to 500 writes
    for (let i = 0; i < refs.length; i += 400) { const b = F.writeBatch(db); refs.slice(i, i + 400).forEach((r) => fn(b, r)); await b.commit(); }
  };

  const store = {
    user: null,
    onAuth(cb) {
      A.getRedirectResult(auth).catch(() => {});
      A.onAuthStateChanged(auth, (u) => {
        if (!u) fid = null;
        // Password accounts must prove they own the email (stops someone registering a password on another person's address first).
        const verified = !!u && (u.emailVerified || u.providerData.some((p) => p.providerId !== 'password'));
        store.user = u ? { email: u.email, name: (u.displayName || u.email).split(' ')[0], verified } : null;
        cb(store.user);
      });
    },
    // Inside the Android/iOS app Google blocks sign-in popups in a WebView, so use the native sign-in (Capacitor plugin) and hand its token to Firebase.
    async login() {
      const native = window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.FirebaseAuthentication;
      if (native) {
        const r = await native.signInWithGoogle();
        await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(r.credential?.idToken));
        return;
      }
      const p = new A.GoogleAuthProvider();
      try { await A.signInWithPopup(auth, p); }
      catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await A.signInWithRedirect(auth, p); else throw e; }
    },
    // Sign in with Apple: required by the App Store whenever another social login (Google) is offered.
    async loginApple() {
      const r = await window.Capacitor.Plugins.FirebaseAuthentication.signInWithApple();
      await A.signInWithCredential(auth, new A.OAuthProvider('apple.com').credential({ idToken: r.credential?.idToken, rawNonce: r.credential?.nonce }));
    },
    async logout() {
      await window.Capacitor?.Plugins?.FirebaseAuthentication?.signOut?.().catch(() => {});
      await A.signOut(auth);
    },

    // ----- family -----
    async loadFamily() {
      const u = await F.getDoc(F.doc(db, 'users', me().uid));
      let id = u.exists() ? u.data().familyId : null;
      if (!id) { // pointer missing (or never written): the member documents are the truth, so find our family by our email
        try {
          const q = await F.getDocs(F.query(F.collectionGroup(db, 'members'), F.where('email', '==', me().email)));
          const m = q.docs.find((d) => d.id === me().uid); // only our own member document counts
          id = m?.ref.parent.parent.id || null;
          if (id) await F.setDoc(F.doc(db, 'users', me().uid), { familyId: id });
        } catch (e) { console.error(e); }
      }
      if (!id) return null;
      try { await F.getDoc(F.doc(db, 'families', id)); } // fails with permission-denied if we are no longer a member
      catch (e) { if (e.code === 'permission-denied') { await F.deleteDoc(F.doc(db, 'users', me().uid)); return null; } throw e; }
      fid = id;
      try { myRole = (await F.getDoc(fam('members', me().uid))).data()?.role || 'papa'; } catch { myRole = 'papa'; }
      let babies = (await F.getDocs(babiesCol())).docs.map((d) => ({ id: d.id }));
      if (!babies.length && myRole === 'cuidador') return { id }; // a caregiver never creates children
      if (!babies.length) { const r = F.doc(babiesCol()); await F.setDoc(r, { name: '', createdAt: Date.now() }); babies = [{ id: r.id }]; }
      pickBaby(babies); return { id };
    },
    async createFamily(babyName, role, extra = {}) { // extra: first settings of the child (birthDate)
      const id = F.doc(F.collection(db, 'families')).id, uid = me().uid;
      const b = F.writeBatch(db);
      b.set(F.doc(db, 'families', id), { ownerUid: uid, createdAt: Date.now(), ...(appConfig.subscribeFirst ? { plan: 'pending' } : { plan: 'demo', trialEndsAt: Date.now() + (appConfig.demoDays || 7) * 864e5 }), schemaVersion: 1 });
      b.set(F.doc(db, 'families', id, 'roles', role), { uid });
      b.set(F.doc(db, 'families', id, 'members', uid), memberData({ role }));
      b.set(F.doc(db, 'users', uid), { familyId: id });
      await b.commit(); // exists() in rules sees the state before a batch, so settings go in a second write
      fid = id; myRole = role;
      const r = F.doc(babiesCol()); bid = r.id;
      await F.setDoc(r, { name: babyName || '', createdAt: Date.now() });
      await F.setDoc(settingsDoc(), { babyName: babyName || '', ...extra }, { merge: true });
      localStorage.setItem('bid:' + fid, bid);
    },
    async joinFamily(code) {
      code = parseInviteCode(code);
      let inv;
      try { inv = await F.getDoc(F.doc(db, 'invites', code)); }
      catch (e) { if (e.code === 'permission-denied' || e.code === 'not-found') inv = null; else throw e; } // no connection must not read as "that code does not exist"
      if (!code || !inv?.exists()) throw Object.assign(new Error('invalid-code'), { code: 'invalid-code' });
      const id = inv.data().familyId, uid = me().uid;
      const asCare = inv.data().role === 'cuidador'; // grandmother / nanny invite: no parent seat, at most 2 caregivers
      const role = asCare ? 'cuidador' : inv.data().role === 'papa' ? 'mama' : 'papa'; // the invite carries the creator's seat; we take the other
      // Already a member (same account on another phone, or a double tap whose first attempt worked): just re-enter.
      const already = async () => { try { return (await F.getDoc(F.doc(db, 'families', id, 'members', uid))).exists(); } catch { return false; } };
      const enter = async () => {
        await F.setDoc(F.doc(db, 'users', uid), { familyId: id });
        fid = id;
        try { myRole = (await F.getDoc(fam('members', uid))).data()?.role || 'papa'; } catch { myRole = 'papa'; }
        const babies = (await F.getDocs(babiesCol())).docs.map((d) => ({ id: d.id }));
        if (babies.length) pickBaby(babies);
      };
      if (await already()) return enter();
      const attempt = async (seat) => {
        const b = F.writeBatch(db);
        b.set(F.doc(db, 'families', id, 'roles', seat), { uid });
        b.set(F.doc(db, 'families', id, 'members', uid), memberData(asCare ? { code, role, seat } : { code, role }));
        b.set(F.doc(db, 'users', uid), { familyId: id });
        if (asCare) b.delete(F.doc(db, 'invites', code)); // a caregiver invite works once
        await b.commit();
      };
      try {
        if (!asCare) await attempt(role);
        else { try { await attempt('care1'); } catch (e) { if (e.code !== 'permission-denied') throw e; await attempt('care2'); } } // seat 1 taken: try seat 2
      }
      catch (e) { if (e.code === 'permission-denied') { if (await already()) return enter(); throw Object.assign(new Error('family-full'), { code: 'family-full' }); } throw e; }
      fid = id; myRole = role;
      const babies = (await F.getDocs(babiesCol())).docs.map((d) => ({ id: d.id }));
      if (babies.length) pickBaby(babies);
    },
    role() { return myRole; },
    // A person can belong to more than one family (a nanny with two families): the member documents carrying our own verified email are the list.
    async myFamilies() {
      const q = await F.getDocs(F.query(F.collectionGroup(db, 'members'), F.where('email', '==', me().email)));
      const out = [];
      for (const d of q.docs.filter((x) => x.id === me().uid)) {
        const id = d.ref.parent.parent.id; let names = '';
        try { names = (await F.getDocs(F.collection(db, 'families', id, 'babies'))).docs.map((x) => x.data().name).filter(Boolean).join(', '); } catch {}
        out.push({ id, role: d.data().role || 'papa', names, current: id === fid });
      }
      return out;
    },
    async switchFamily(id) { await F.setDoc(F.doc(db, 'users', me().uid), { familyId: id }); },
    async peekInvite(code) { // what kind of invitation is this, without joining
      try { const d = await F.getDoc(F.doc(db, 'invites', parseInviteCode(code))); return d.exists() ? { role: d.data().role, familyId: d.data().familyId } : null; } catch { return null; }
    },
    // Invite for a grandmother or nanny: valid 24 hours, works once, only a parent can make it. A new one replaces the old.
    async careCode() {
      const f = await F.getDoc(fam()), old = f.data().careCode, code = makeCode();
      const b = F.writeBatch(db), expiresAt = Date.now() + 864e5;
      b.set(F.doc(db, 'invites', code), { familyId: fid, createdBy: me().uid, role: 'cuidador', expiresAt });
      b.update(fam(), { careCode: code, careExpiresAt: expiresAt });
      if (old) b.delete(F.doc(db, 'invites', old));
      await b.commit();
      return code;
    },
    async removeCaregiver(m) { // a parent takes a caregiver out and frees the seat
      const b = F.writeBatch(db);
      b.delete(fam('members', m.uid));
      if (m.seat) b.delete(fam('roles', m.seat));
      await b.commit();
    },
    async inviteCode() {
      const f = (await F.getDoc(fam())).data();
      if (f.inviteCode && f.inviteCode.length === 10 && (f.inviteExpiresAt || 0) > Date.now() + 864e5) return f.inviteCode; // still good for 24h+
      return store.newInviteCode();
    },
    async newInviteCode() {
      const f = await F.getDoc(fam()), old = f.data().inviteCode, code = makeCode();
      const mine = (await store.members()).find((m) => m.uid === me().uid);
      const b = F.writeBatch(db);
      const expiresAt = Date.now() + 7 * 864e5; // one week
      b.set(F.doc(db, 'invites', code), { familyId: fid, createdBy: me().uid, role: mine?.role || 'papa', expiresAt });
      b.update(fam(), { inviteCode: code, inviteExpiresAt: expiresAt });
      if (old) b.delete(F.doc(db, 'invites', old));
      await b.commit();
      return code;
    },
    // The free trial is once per person: the server records it on the family and on every member (trialsUsed/{uid}) when the store trial starts.
    async trialUsed() {
      try { if ((await F.getDoc(fam())).data()?.trialUsedAt) return true; } catch {}
      try { return (await F.getDoc(F.doc(db, 'trialsUsed', me().uid))).exists(); } catch { return false; }
    },
    async plan() { const f = (await F.getDoc(fam())).data(); return { plan: f.plan || 'pending', trialEndsAt: f.trialEndsAt || null, planEndsAt: f.planEndsAt || null }; },
    // Live: the server (RevenueCat webhook) changes the plan while the app is open.
    subscribePlan(cb) { return F.onSnapshot(fam(), (d) => { const f = d.data(); if (f) cb({ plan: f.plan || 'pending', trialEndsAt: f.trialEndsAt || null, planEndsAt: f.planEndsAt || null }); }, () => {}); },
    familyId() { return fid; },
    async eventsBefore(ms) { // next 100 older entries, whatever the gap
      const q = F.query(eventsCol(), F.where('start', '<', ms), F.orderBy('start', 'desc'), F.limit(100));
      return (await F.getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async allEvents() { return (await F.getDocs(F.query(eventsCol(), F.orderBy('start', 'desc')))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async controls() { try { return (await F.getDoc(F.doc(db, 'config', 'app'))).data() || {}; } catch { return {}; } }, // {minBuild, readOnly}
    async saveConsent() { await F.setDoc(F.doc(db, 'users', me().uid), { consentAt: Date.now() }, { merge: true }); },
    async loginEmail(email, pw) { await A.signInWithEmailAndPassword(auth, email, pw); },
    async signUpEmail(email, pw) { const c = await A.createUserWithEmailAndPassword(auth, email, pw); await A.sendEmailVerification(c.user); },
    async resendVerification() { await A.sendEmailVerification(me()); },
    async refreshUser() { await me().reload(); await me().getIdToken(true); store.user = { ...store.user, verified: me().emailVerified || me().providerData.some((p) => p.providerId !== 'password') }; return store.user; },
    async resetPassword(email) { await A.sendPasswordResetEmail(auth, email); },
    async members() {
      const snap = await F.getDocs(F.collection(db, 'families', fid, 'members'));
      return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    },
    // Leave the family. The last one out takes the baby's data with them (nothing is left orphaned).
    async leaveFamily() {
      const uid = me().uid;
      if (myRole === 'cuidador') { // a caregiver just steps out (cannot list the family)
        const mineDoc = (await F.getDoc(fam('members', uid))).data();
        await F.deleteDoc(fam('members', uid));
        if (mineDoc?.seat) await F.deleteDoc(fam('roles', mineDoc.seat));
        await F.deleteDoc(F.doc(db, 'users', uid));
        fid = null; return;
      }
      const ms = await store.members();
      if (ms.filter((m) => m.role !== 'cuidador').length <= 1) { // the last parent takes the family with them, caregivers included
        for (const c of ms.filter((m) => m.role === 'cuidador')) { await F.deleteDoc(fam('members', c.uid)); if (c.seat) await F.deleteDoc(fam('roles', c.seat)); }
        for (const bb of (await F.getDocs(babiesCol())).docs) {
          const evs = await F.getDocs(F.collection(db, 'families', fid, 'babies', bb.id, 'events'));
          await batched(evs.docs.map((d) => d.ref), (b, r) => b.delete(r));
          const hl = await F.getDocs(F.collection(db, 'families', fid, 'babies', bb.id, 'health'));
          await batched(hl.docs.map((d) => d.ref), (b, r) => b.delete(r));
          await F.deleteDoc(fam('babies', bb.id, 'meta', 'settings'));
          await F.deleteDoc(bb.ref);
        }
        const f = await F.getDoc(fam());
        if (f.data()?.inviteCode) await F.deleteDoc(F.doc(db, 'invites', f.data().inviteCode));
        if (f.data()?.careCode) await F.deleteDoc(F.doc(db, 'invites', f.data().careCode));
        await F.deleteDoc(shiftsDoc()).catch(() => {}); // before the new rules are published this is denied, and there is nothing there
        await F.deleteDoc(fam()); // the family doc goes before our membership, which the rule depends on
      }
      const mine = ms.find((m) => m.uid === uid);
      await F.deleteDoc(fam('members', uid));
      if (mine?.role) await F.deleteDoc(fam('roles', mine.role));
      await F.deleteDoc(F.doc(db, 'users', uid));
      fid = null;
    },
    async deleteAccount() {
      if (appConfig.useServerFunctions) { // complete server-side delete (functions/index.js), also removes the sign-in itself
        const { getFunctions, httpsCallable } = await import(FB + 'firebase-functions.js');
        const call = () => httpsCallable(getFunctions(app, 'southamerica-west1'), 'deleteAccount')();
        try { await call(); }
        catch (e) { // needs a fresh sign-in: ask for it once, then retry
          if (!String(e.message).includes('recent-login-required')) throw e;
          await A.reauthenticateWithPopup(me(), new A.GoogleAuthProvider()); await me().getIdToken(true); await call();
        }
        fid = null; await A.signOut(auth).catch(() => {}); return;
      }
      if (fid) await store.leaveFamily();
      const u = me();
      try { await A.deleteUser(u); }
      catch (e) {
        if (e.code !== 'auth/requires-recent-login') throw e;
        await A.reauthenticateWithPopup(u, new A.GoogleAuthProvider());
        await A.deleteUser(u);
      }
    },

    // ----- one-time import of the v1 data (only the original two accounts can read it) -----
    async hasLegacy() {
      try { return !(await F.getDocs(F.query(F.collection(db, 'events'), F.limit(1)))).empty; } catch { return false; }
    },
    async importLegacy() {
      const evs = await F.getDocs(F.collection(db, 'events'));
      const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])); // the rules only accept known fields
      await batched(evs.docs, (b, d) => b.set(F.doc(eventsCol(), d.id), pick(d.data(), ['type', 'start', 'end', 'side', 'ml', 'kind', 'how', 'by', 'mins', 'item']))); // into the first child
      const s = await F.getDoc(F.doc(db, 'meta', 'settings'));
      if (s.exists()) await F.setDoc(settingsDoc(), pick(s.data(), ['babyName', 'birthDate', 'nightFrom', 'nightTo', 'dimNight', 'dailyItems', 'screenTime', 'sex']), { merge: true });
    },

    // ----- data -----
    // Only the last 14 days are kept live (Home, Resumen); older entries are fetched in pages from History. Keeps reads (and cost) small.
    subscribe(cb, onErr) {
      const q = F.query(eventsCol(), F.where('start', '>=', Date.now() - RECENT_DAYS * 864e5), F.orderBy('start', 'desc'));
      return F.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
        store._pending = snap.metadata.hasPendingWrites || snap.metadata.fromCache;
        store._syncCb?.(!store._pending);
        cb(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }, onErr);
    },
    // Writes apply locally at once and sync in the background (also offline), so don't wait for the server.
    async add(ev) { const ref = F.doc(eventsCol()); fire(F.setDoc(ref, { ...ev, by: store.user?.name || '' })); return ref.id; },
    async update(id, patch) { fire(F.updateDoc(F.doc(eventsCol(), id), patch.how === null ? { ...patch, how: F.deleteField() } : patch)); }, // how: null removes the field
    async remove(id) { fire(F.deleteDoc(F.doc(eventsCol(), id))); },
    subscribeSettings(cb) { return F.onSnapshot(settingsDoc(), (s) => cb(s.data() || {}), () => {}); },
    // Health log per child (families/{fid}/babies/{bid}/health): growth, vaccines, temperature, medicines. Small, so the whole list stays live.
    subscribeHealth(cb, onErr) { return F.onSnapshot(F.query(healthCol(), F.orderBy('at', 'desc')), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr || (() => {})); },
    async addHealth(r) { const ref = F.doc(healthCol()); fire(F.setDoc(ref, { ...r, by: store.user?.name || '' })); return ref.id; },
    async updateHealth(id, patch) { fire(F.updateDoc(F.doc(healthCol(), id), patch)); },
    async removeHealth(id) { fire(F.deleteDoc(F.doc(healthCol(), id))); },
    // Night shifts of the two parents: families/{fid}/night/shifts = { on, from, slots, last } (see shifts.js)
    subscribeShifts(cb, onErr) { return F.onSnapshot(shiftsDoc(), (s) => cb(s.data() || null), onErr || (() => {})); },
    async saveShifts(patch) { fire(F.setDoc(shiftsDoc(), patch, { mergeFields: Object.keys(patch) })); },
    // Puntadas live per family (not per child): families/{fid}/rewards/state. Fields only grow, so writes merge safely.
    async loadRewards() { const d = (await F.getDoc(fam('rewards', 'state'))).data() || {}; return { days: d.days || {}, bonus: d.bonus || {}, owned: d.owned || [], paidSpent: d.paidSpent || {} }; },
    // Bought Puntadas: written only by the server (webhook and redeemGuide); the phone can only read it.
    subscribeWallet(cb) { return F.onSnapshot(fam('wallet', 'paid'), (s) => cb(s.data()?.coins || 0), () => cb(0)); },
    async redeemGuide(id, fromEarned) { const { getFunctions, httpsCallable } = await import(FB + 'firebase-functions.js'); return (await httpsCallable(getFunctions(app, 'southamerica-west1'), 'redeemGuide')({ id, fromEarned })).data; },
    async saveRewards(patch) {
      const data = { days: patch.days, bonus: patch.bonus };
      if (patch.owned?.length) data.owned = F.arrayUnion(...patch.owned);
      await F.setDoc(fam('rewards', 'state'), data, { merge: true });
    },
    async saveSettings(s) {
      await F.setDoc(settingsDoc(), s, { merge: true });
      if (s.babyName !== undefined) await F.setDoc(babyDoc(), { name: s.babyName }, { merge: true }); // keeps the child switcher label in step
    },
    // ----- children -----
    subscribeBabies(cb) { return F.onSnapshot(F.query(babiesCol(), F.orderBy('createdAt')), (snap) => cb(snap.docs.map((d) => ({ id: d.id, name: d.data().name || '' }))), () => {}); },
    get babyId() { return bid; },
    setBaby(id) { bid = id; localStorage.setItem('bid:' + fid, id); },
    async addBaby(name, extra = {}) {
      const r = F.doc(babiesCol());
      await F.setDoc(r, { name, createdAt: Date.now() });
      await F.setDoc(fam('babies', r.id, 'meta', 'settings'), { babyName: name, ...extra });
      return r.id;
    },
    async babyInfo(id) { return (await F.getDoc(fam('babies', id, 'meta', 'settings'))).data() || {}; },
    // Removes one child with every event and setting (members may delete, see firestore.rules). The caller switches to another child first.
    async deleteBaby(id) {
      const evs = await F.getDocs(F.collection(db, 'families', fid, 'babies', id, 'events'));
      await batched(evs.docs.map((d) => d.ref), (b, r) => b.delete(r));
      const hl = await F.getDocs(F.collection(db, 'families', fid, 'babies', id, 'health'));
      await batched(hl.docs.map((d) => d.ref), (b, r) => b.delete(r));
      const meta = await F.getDocs(F.collection(db, 'families', fid, 'babies', id, 'meta'));
      await batched(meta.docs.map((d) => d.ref), (b, r) => b.delete(r));
      await F.deleteDoc(fam('babies', id));
    },
    onSync(cb) { store._syncCb = cb; },
  };
  return store;
}
