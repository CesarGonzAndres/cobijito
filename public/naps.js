// Names for sleeps and awake windows: "Siesta 1, Siesta 2..." per day, "Noche" for the night block.
// A sleep that mostly falls inside the night hours is the night sleep; the day (and the numbering) restarts when it ends.
import { nightOverlap } from './stats.js';

export const isNightSleep = (s, night, now = Date.now()) => {
  const end = s.end ?? now;
  return end > s.start && nightOverlap(s.start, end, night) * 2 >= end - s.start;
};

// sleeps: any order. Returns Map(id -> { kind: 'night' } | { kind: 'nap', n }).
export function sleepLabels(sleeps, night, now = Date.now()) {
  const out = new Map();
  let n = 0;
  for (const s of [...sleeps].sort((a, b) => a.start - b.start)) {
    if (isNightSleep(s, night, now)) { out.set(s.id, { kind: 'night' }); n = 0; } else out.set(s.id, { kind: 'nap', n: ++n });
  }
  return out;
}

// The awake window that starts when `sleep` ends is window (nap number + 1); after the night sleep it is window 1.
export const windowNumber = (label) => (label && label.kind === 'nap' ? label.n + 1 : 1);

// First wake-up of the day: the end of the latest night sleep, if she is not asleep now and it ended within 18 h.
export function morningWake(sleeps, night, now = Date.now()) {
  if (sleeps.some((s) => s.end == null)) return null;
  const last = sleeps.filter((s) => isNightSleep(s, night, now)).sort((a, b) => b.end - a.end)[0];
  return last && now - last.end < 18 * 3600000 && last.end <= now ? last.end : null;
}
