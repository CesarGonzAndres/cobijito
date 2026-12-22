// Age references used by the app (insights, the nap timer, alerts and the reference table in Settings).
// They are general guides from public health sources, never a diagnosis: every baby is different.
// All ranges are in minutes unless the name says otherwise.
const MIN = 60000;

// Each band: upToDays is the last day of the band. wake = awake time between sleeps; nap = length of ONE nap
// (range + the typical value the timer uses); feed = time between feeds (null = no interval reference).
export const BANDS = [
  { id: 'm0', upToDays: 30, wake: [30, 60], nap: { range: [60, 240], typical: 120 }, feed: [120, 180] },
  { id: 'm1', upToDays: 90, wake: [60, 120], nap: { range: [60, 240], typical: 120 }, feed: [120, 240] },
  { id: 'm3', upToDays: 150, wake: [75, 150], nap: { range: [45, 120], typical: 90 }, feed: [180, 240] },
  { id: 'm5', upToDays: 210, wake: [120, 240], nap: { range: [45, 120], typical: 90 }, feed: [180, 240] },
  { id: 'm7', upToDays: 300, wake: [150, 270], nap: { range: [45, 120], typical: 90 }, feed: [180, 240] },
  { id: 'm10', upToDays: 365, wake: [180, 360], nap: { range: [45, 120], typical: 90 }, feed: [180, 300] },
  { id: 'm12', upToDays: Infinity, wake: [240, 360], nap: { range: [60, 120], typical: 90 }, feed: null },
];
// Total sleep per 24 h in hours, naps included, by age in days.
export const SLEEP_REF = [[120, 14, 17], [365, 12, 15], [Infinity, 11, 14]];

export const bandFor = (days) => (days == null ? null : BANDS.find((b) => days <= b.upToDays));
export const sleepRef = (days) => (days == null ? null : SLEEP_REF.find(([u]) => days <= u));
export const wakeRange = (days) => { const b = bandFor(days); return b ? { min: b.wake[0] * MIN, max: b.wake[1] * MIN } : null; };
export const napRef = (days) => { const b = bandFor(days); return b ? { min: b.nap.range[0] * MIN, max: b.nap.range[1] * MIN, typical: b.nap.typical * MIN } : null; };
export const feedRef = (days) => { const b = bandFor(days); return b?.feed ? { min: b.feed[0] * MIN, max: b.feed[1] * MIN } : null; };
// Lower-case first band the table shows for each id: [from day, label key args] — the labels live in the locale files.
export const bandStart = (i) => (i === 0 ? 0 : BANDS[i - 1].upToDays + 1);

// Where the numbers come from (shown in the app). "what" says which column each one backs.
export const SOURCES = [
  { name: 'Cleveland Clinic', what: 'wake', url: 'https://health.clevelandclinic.org/wake-windows-by-age' },
  { name: 'Sleep Foundation', what: 'sleep', url: 'https://www.sleepfoundation.org/baby-sleep/how-much-sleep-do-babies-need' },
  { name: 'Mayo Clinic', what: 'nap', url: 'https://www.mayoclinic.org/healthy-lifestyle/infant-and-toddler-health/in-depth/baby-naps/art-20047421' },
  { name: 'AAP HealthyChildren', what: 'feed', url: 'https://www.healthychildren.org/English/ages-stages/baby/feeding-nutrition/Pages/How-often-and-how-much-should-your-baby-eat.aspx' },
  { name: 'CDC', what: 'feed', url: 'https://www.cdc.gov/infant-toddler-nutrition/breastfeeding/how-much-and-how-often.html' },
];
