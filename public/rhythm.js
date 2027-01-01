// What probably comes next, from HER OWN pattern ("Su patrón"). Pure functions, no DOM.
// Only used to draw the day clock and to explain alerts; it is a guess from what was logged, never a diagnosis.
import { nightOverlap } from './stats.js';
const MIN = 60000, HOUR = 60 * MIN;
const dayStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

// Returns [{ kind: 'feed' | 'nap' | 'bed', at, late }] sorted by time, for the next HORIZON hours.
// late = the usual time already passed and it has not happened yet (the marker then sits at "now").
export const HORIZON = 14 * HOUR;
export function upcoming(events, now, night, pat) {
  const out = [];
  const isNight = (ts) => nightOverlap(ts, ts + MIN, night) > 0;
  const byNew = [...events].sort((a, b) => b.start - a.start);
  const sleepRun = byNew.find((e) => e.type === 'sleep' && e.end == null);
  const lastSleep = byNew.find((e) => e.type === 'sleep' && e.end != null);
  const put = (kind, at) => {
    if (at - now > HORIZON) return;
    out.push({ kind, at: Math.max(at, now), late: at < now - 5 * MIN });
  };

  // Feeds: last feed + her usual gap, then one more. Feeds that land in the night window are left out after the first.
  if (pat.feedMs && !byNew.some((e) => e.type === 'nursing' && e.end == null)) {
    const last = byNew.find((e) => e.type === 'nursing' || e.type === 'bottle');
    if (last) {
      let at = last.start + pat.feedMs;
      put('feed', at);
      at = Math.max(at, now) + pat.feedMs;
      if (!isNight(at)) put('feed', at);
    }
  }
  // Naps and bedtime need the full pattern.
  // While she is asleep no next nap is announced: it counts from when she wakes, and that has not happened yet.
  if (pat.ready && pat.wakeMs && !sleepRun && lastSleep) {
    const at = lastSleep.end + pat.wakeMs;
    if (!isNight(at)) put('nap', at);
  }
  if ((pat.ready || pat.planned) && pat.bedMin != null && !(sleepRun && isNight(sleepRun.start))) {
    let bed = dayStart(now) + pat.bedMin * MIN;
    if (bed < now - HOUR) bed += 24 * HOUR;
    put('bed', bed);
  }
  // Morning wake-up from a running bedtime plan: only while she sleeps through the night.
  if (pat.planWakeMin != null && sleepRun && isNight(sleepRun.start)) {
    let w = dayStart(now) + pat.planWakeMin * MIN;
    while (w <= sleepRun.start) w += 24 * HOUR;
    put('wake', w);
  }
  return out.sort((a, b) => a.at - b.at);
}

// While she sleeps, "feed: due now" alone leaves the family wondering whether to wake her. This says it.
// Newborns (first month) with 4 h or more since the last feed: waking to feed is reasonable (Mayo Clinic, until birth weight
// is regained; the app does not know weight, so it stays a "you can"). Older: feeding can wait until she wakes.
// A nap past its suggested length (nap timer) can be ended gently; a night sleep has no nap timer.
// During the night sleep (older than a month) a feed countdown reads as "wake her then", so it says there is no need to.
export const NEWBORN_DAYS = 30;
export const NEWBORN_FEED_GAP = 4 * HOUR;
export function sleepAdvice({ now, napDue = null, lastFeedAt = null, feedLate = false, ageDays = null, atNight = false }) {
  const napOver = napDue != null && now >= napDue;
  const newborn = ageDays != null && ageDays <= NEWBORN_DAYS && lastFeedAt != null && now - lastFeedAt >= NEWBORN_FEED_GAP;
  if (napOver) return feedLate || newborn ? 'wakeNapFeed' : 'wakeNap';
  if (newborn) return 'wakeFeed';
  if (atNight && ageDays != null && ageDays > NEWBORN_DAYS) return 'night';
  return feedLate ? 'feedOnWake' : null;
}
