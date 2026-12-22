// In-app subscriptions through RevenueCat (Apple and Google billing). Native app only: inside the website/PWA there is nothing to buy.
// The family id is the RevenueCat app user id, so the server webhook knows which family a purchase belongs to.
import { appConfig } from './app-config.js';

const cap = () => window.Capacitor;
const plugin = () => cap()?.Plugins?.Purchases;
export const platform = () => cap()?.getPlatform?.() || 'web';
export const canBuy = () => !!(cap()?.isNativePlatform?.() && plugin() && appConfig.revenueCatKeys[platform()]);

let configuredFor = null;
export async function setup(familyId) {
  if (!canBuy() || configuredFor === familyId) return;
  await plugin().configure({ apiKey: appConfig.revenueCatKeys[platform()], appUserID: familyId });
  configuredFor = familyId;
}
// -> [{ id, kind: 'monthly'|'annual', price: '$4.99', trial: bool, raw }]
// `trial` = the store says THIS Google/Apple account can still get the free trial (new subscribers only):
// Android: Google only offers the free phase to eligible accounts; iOS: ask RevenueCat for the intro-offer eligibility.
export async function packages() {
  const { current } = await plugin().getOfferings();
  const list = current?.availablePackages || [];
  let elig = {};
  if (platform() === 'ios') {
    try { elig = await plugin().checkTrialOrIntroductoryPriceEligibility({ productIdentifiers: list.map((p) => p.product.identifier) }); } catch { elig = {}; }
  }
  return list.map((p) => ({
    id: p.identifier,
    kind: p.packageType === 'ANNUAL' ? 'annual' : 'monthly',
    price: p.product.priceString,
    trial: platform() === 'ios' ? elig[p.product.identifier]?.status === 2 && !!p.product.introPrice : !!p.product.defaultOption?.freePhase,
    raw: p,
  }));
}
export async function buy(pkg) {
  try { await plugin().purchasePackage({ aPackage: pkg.raw }); return true; }
  catch (e) { if (e.userCancelled) return false; throw e; }
}
export const restore = () => plugin().restorePurchases();

// Puntadas packs: consumable products in the RevenueCat offering named 'coins'. -> [{ id, coins, price, raw }]
export async function coinPacks() {
  const { all } = await plugin().getOfferings();
  return (all?.coins?.availablePackages || []).map((p) => ({ id: p.identifier, coins: Number(/(\d+)/.exec(p.product.identifier)?.[1] || 0), price: p.product.priceString, raw: p }))
    .filter((p) => p.coins > 0).sort((a, b) => a.coins - b.coins);
}
