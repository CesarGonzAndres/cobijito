// App-level settings that are safe to be public. Fill these in as the accounts get created (see docs/native-setup.md).
export const appConfig = {
  webVersion: 'dev',                 // stamped with the commit by the Pages deploy; the running code compares it with version.txt to know it is out of date
  appBuild: 1,                       // bump with every store release; config/app.minBuild in Firestore can force an update
  sentryLoaderKey: '71bbab33c51b386d9ff2b236a2361f9a',               // Sentry project loader key (errors without personal data); off while empty
  appCheckSiteKey: '6LfcxEwuAAAAAI99F5pXEoNbpm5tDXtP4O_fYRyS',               // reCAPTCHA Enterprise site key for web App Check; off while empty
  supportEmail: 'cesargonzandres@gmail.com',// shown in Settings > Help when set
  revenueCatKeys: { ios: '', android: 'goog_XgUSAAcSrZkPhEUMpFMTNeHpUWJ' }, // public SDK keys from RevenueCat; purchases stay off while empty
  demoDays: 30,                      // length of the in-app demo while subscribeFirst is off (rules allow up to 31). Rules published 2026-12-26.
  subscribeFirst: false,             // true once the store products + RevenueCat keys + webhook work: new families must subscribe (7 days free) before using the app. While false, new families get a 7-day in-app demo.
  health: true,                      // Salud tab (growth + WHO percentiles, vaccines, temperature, medicines, pediatrician PDF). Needs the `health` rules in firestore.rules deployed first. Preview before that: open the app with ?health=1 once (?health=0 clears it).
  caregivers: true,                  // grandmother/nanny invitations in Settings. Turn on only after the new firestore.rules are published (the invitation fails without them).
  nightWakings: true,                // one-tap night waking button (+ how she settled). Rules with event type 'waking' were published 2026-12-26. Preview: ?wakings=1 once.
  handover: false,                   // night shifts and hand-over between the two parents. Needs the `night` rules in firestore.rules published first. Preview: ?relevo=1 once (?relevo=0 clears it).
  rewards: false,                    // Puntadas tab (coins, streak, shop). Off for families until it is ready; add ?rewards=1 once (or localStorage rewards=1) to preview.
  buyCoins: false,                   // sell Puntadas packs (needs Cloud Functions deployed incl. redeemGuide, the 3 coin products in both stores and RevenueCat). Keep false until then: no buy button is shown.
  useServerFunctions: false,         // true once the Cloud Functions in functions/ are deployed (server-side account deletion)
  storeLinks: {
    ios: 'https://apps.apple.com/account/subscriptions',
    android: 'https://play.google.com/store/account/subscriptions',
  },
};
