// Everything the browser sends is checked here before it is stored or sent on.
export class BadInput extends Error {}
const need = (ok, message) => { if (!ok) throw new BadInput(message); };
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

export function name(v) {
  need(typeof v === 'string' && v.trim() && v.trim().length <= 60, 'Enter a name of up to 60 characters.');
  return v.trim();
}

export function color(v) {
  need(/^#[0-9a-f]{6}$/i.test(v.hex), 'Choose a color.');
  return { name: name(v.name), hex: v.hex.toLowerCase() };
}

export function ids(v) {
  need(Array.isArray(v) && v.length && v.length <= 100 && v.every(x => typeof x === 'string'), 'Choose at least one light.');
  return [...new Set(v)];
}

export function setting(v) {
  need(v && typeof v === 'object', 'Choose what the lights should do.');
  if (v.power === false) return { power: false };
  const out = { power: true };
  if (v.brightness !== undefined) {
    need(int(v.brightness, 1, 100), 'Brightness must be from 1 to 100.');
    out.brightness = v.brightness;
  }
  if (v.mode === 'white') {
    need(int(v.kelvin, 1000, 12000), 'Choose a white temperature.');
    Object.assign(out, { mode: 'white', kelvin: v.kelvin });
  } else if (v.mode === 'color') {
    need(/^#[0-9a-f]{6}$/i.test(v.color), 'Choose a color.');
    Object.assign(out, { mode: 'color', color: v.color.toLowerCase() });
  } else if (v.mode === 'sunrise') {
    need(int(v.kelvin, 2000, 6500), 'Choose the white a sunrise ends on.');
    Object.assign(out, { mode: 'sunrise', kelvin: v.kelvin });
  } else if (v.mode === 'scene') {
    need(typeof v.scene === 'string' && v.scene, 'Choose a scene.');
    Object.assign(out, { mode: 'scene', scene: v.scene });
  }
  return out;
}

const clock = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export function automation(v) {
  const t = v.trigger ?? {}, a = v.action ?? {};
  need(['time', 'sunrise', 'sunset'].includes(t.type), 'Choose when this should run.');
  need(Array.isArray(t.days) && t.days.length && t.days.every(d => int(d, 0, 6)), 'Choose at least one day.');
  const trigger = { type: t.type, days: [...new Set(t.days)].sort() };
  if (t.type === 'time') {
    need(clock(t.time), 'Enter a time.');
    trigger.time = t.time;
    const times = Object.entries(t.times ?? {}).filter(([, at]) => at !== t.time);
    need(times.every(([d, at]) => /^[0-6]$/.test(d) && clock(at)), 'Enter a time for each day.');
    if (times.length) trigger.times = Object.fromEntries(times);
  } else {
    need(int(t.offset, -180, 180), 'The sunrise or sunset offset must be within 180 minutes.');
    trigger.offset = t.offset;
  }
  let action;
  if (a.kind === 'look') {
    need(typeof a.lookId === 'string' && a.lookId, 'Choose a look.');
    action = { kind: 'look', lookId: a.lookId };
    if (a.sunrise) {
      need(int(a.fadeMinutes, 5, 120), 'A sunrise lasts from 5 to 120 minutes.');
      Object.assign(action, { sunrise: true, fadeMinutes: a.fadeMinutes });
    }
  } else {
    action = { kind: 'set', deviceIds: ids(a.deviceIds), setting: setting(a.setting) };
    const fade = a.fadeMinutes ?? 0;
    need(int(fade, 0, 120), 'A fade can last up to 120 minutes.');
    need(action.setting.mode !== 'sunrise' || fade >= 5, 'A sunrise lasts at least 5 minutes.');
    if (fade) action.fadeMinutes = fade;
  }
  return { name: name(v.name), enabled: v.enabled !== false, trigger, action };
}

export function settings(v) {
  need(Number.isFinite(v.lat) && Math.abs(v.lat) <= 90, 'Latitude must be from -90 to 90.');
  need(Number.isFinite(v.lon) && Math.abs(v.lon) <= 180, 'Longitude must be from -180 to 180.');
  try { new Intl.DateTimeFormat('en-US', { timeZone: v.tz }); need(v.tz, ''); } catch {
    throw new BadInput('Choose a valid time zone, such as America/New_York.');
  }
  return { lat: v.lat, lon: v.lon, tz: v.tz };
}
