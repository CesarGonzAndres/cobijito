// Pure logic for bought Puntadas (kept free of Firebase so it can be unit tested).
// Coins are a consumable in-app purchase. The balance of BOUGHT coins lives only on the server: families/{fid}/wallet/paid.
// Earned coins stay derived from the logged days (public/rewards.js) and never touch this wallet.
export const COIN_PACKS = { cobijito_coins_150: 150, cobijito_coins_400: 400, cobijito_coins_900: 900 };
export const GUIDE_PRICES = { 'primeros-sabores': 300, alergenos: 150, atragantamiento: 100, 'sueno-por-edad': 300, 'recetas-hierro': 300, 'juegos-por-etapa': 150 };
export const isCoinProduct = (id) => id in COIN_PACKS;

// -> { familyId, txId, delta } for a coin pack purchase (+) or refund (-), otherwise null.
export function coinEvent(event) {
  if (!event?.type || !isCoinProduct(event.product_id)) return null;
  const familyId = event.app_user_id && !String(event.app_user_id).startsWith('$RCAnonymousID') ? event.app_user_id : (event.aliases || []).find((a) => !String(a).startsWith('$RCAnonymousID'));
  const tx = event.transaction_id || event.original_transaction_id;
  if (!familyId || !tx) return null;
  const coins = COIN_PACKS[event.product_id];
  if (event.type === 'NON_RENEWING_PURCHASE') return { familyId, txId: String(tx), delta: coins };
  if (event.type === 'CANCELLATION') return { familyId, txId: `${tx}:refund`, delta: -coins }; // store refund
  return null;
}

// How a guide price splits between earned and bought coins. `fromEarned` is what the phone says it can pay from earned coins.
export function planSpend({ paid, price, fromEarned }) {
  if (!Number.isInteger(price) || price <= 0 || !Number.isInteger(fromEarned) || fromEarned < 0) return { ok: false, reason: 'bad-input' };
  const paidPart = price - Math.min(price, fromEarned);
  if (paidPart > paid) return { ok: false, reason: 'not-enough' };
  return { ok: true, paidPart };
}
