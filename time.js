// Clock and sun times in the home time zone, so automations stay on home time
// even when this Mac is travelling.
const DAY = 86400000;
const RAD = Math.PI / 180;

export function zoneParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  const p = Object.fromEntries(f.formatToParts(ms).map(x => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, hh: p.hour, mm: p.minute, ss: p.second };
}

function offset(ms, tz) {
  const p = zoneParts(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(ms / 1000) * 1000;
}

export function zonedToUtc({ y, m, d }, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - offset(guess, tz);
  return guess - offset(first, tz);
}

export function addDays({ y, m, d }, n) {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export const weekday = ({ y, m, d }) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

// Standard solar position approximation; good to about a minute or two.
// Returns nulls where the sun does not rise or set that day.
export function sunTimes(date, { lat, lon, tz }) {
  const noon = zonedToUtc(date, 12, 0, tz);
  const J1970 = 2440588, J2000 = 2451545;
  const lw = -lon * RAD, phi = lat * RAD;
  const days = noon / DAY - 0.5 + J1970 - J2000;
  const n = Math.round(days - 0.0009 - lw / (2 * Math.PI));
  const transit = w => 0.0009 + (w + lw) / (2 * Math.PI) + n;
  const M = RAD * (357.5291 + 0.98560028 * transit(0));
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(RAD * 23.4397) * Math.sin(L));
  const cosW = (Math.sin(-0.833 * RAD) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  if (Math.abs(cosW) > 1) return { sunrise: null, sunset: null };
  const julian = w => J2000 + transit(w) + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const w = Math.acos(cosW);
  const toMs = j => (j + 0.5 - J1970) * DAY;
  return { sunrise: toMs(julian(-w)), sunset: toMs(julian(w)) };
}

export function occurrence(automation, date, home) {
  const t = automation.trigger;
  if (!t.days.includes(weekday(date))) return null;
  if (t.type === 'time') {
    const [hh, mm] = (t.times?.[weekday(date)] ?? t.time).split(':').map(Number); // Some days may have their own time
    return zonedToUtc(date, hh, mm, home.tz);
  }
  const at = sunTimes(date, home)[t.type];
  return at === null ? null : at + t.offset * 60000;
}

export function nextOccurrence(automation, now, home) {
  const today = zoneParts(now, home.tz);
  for (let i = -1; i <= 8; i++) {
    const at = occurrence(automation, addDays(today, i), home);
    if (at !== null && at > now) return at;
  }
  return null;
}
