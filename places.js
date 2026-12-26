// Where lights sit in the room. Looks and automations follow the place, so a
// practice light or a replaced bulb hands over to whatever is there now.
export const PLACES = {
  desk: 'Desk', side: 'Side table',
  'ceiling-1': 'Ceiling 1', 'ceiling-2': 'Ceiling 2', 'ceiling-3': 'Ceiling 3', 'ceiling-4': 'Ceiling 4',
  floor: 'Floor lamp',
};
export const PRACTICE = 'practice-';

// First guess from the names in the Govee app; the user confirms it.
export function guessPlaces(devices, taken = []) {
  const free = Object.keys(PLACES).filter(p => !taken.includes(p));
  const take = (p, number) => { const exact = free.indexOf(`${p}-${number}`), i = exact >= 0 ? exact : free.findIndex(x => x.startsWith(p)); return i < 0 ? null : free.splice(i, 1)[0]; };
  const out = {};
  for (const d of devices) {
    const hint = /floor/i.test(d.name) || /^H607/i.test(d.sku) ? 'floor'
      : /desk/i.test(d.name) ? 'desk' : /side|table|night/i.test(d.name) ? 'side' : /ceil|fan/i.test(d.name) ? 'ceiling' : null;
    out[d.id] = hint && take(hint, /(\d)\s*$/.exec(d.name)?.[1]);
  }
  for (const d of devices) out[d.id] ??= take('ceiling') ?? take('side') ?? 'other';
  return out;
}
