// Your own room, from a file made on the Mac by phone/save-room.mjs. The file
// lists what to draw. It is kept in this phone's storage and never sent anywhere.
import { builder } from './shapes.js';
import { ORDER } from './sample.js';

const SAVED = 'home-lights-room';
const GROUPS = ['base', 'north', 'south', 'east', 'west', 'hung', 'blades', 'shades'];
const SOLIDS = ['group', 'box', 'tube', 'soft', 'leaf', 'lamp', 'blocker'];
const PAINTS = ['save', 'restore', 'beginPath', 'rect', 'clip', 'translate', 'fillRect', 'strokeRect', 'ellipse', 'fill', 'stroke', 'fillText'];
const STYLES = ['fillStyle', 'strokeStyle', 'lineWidth', 'font', 'globalAlpha'];

const spot = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const steps = (list, names) => Array.isArray(list) && list.length < 50000 && list.every(s => Array.isArray(s) && names.includes(s[0]));

// Reads the text of a room file, and refuses anything that is not one.
export function readRoom(text) {
  let r;
  try { r = JSON.parse(text); } catch { /* Reported below */ }
  const ok = r?.kind === 'home-lights-room' && r.version === 1
    && ['w', 'd', 'h'].every(k => r.room?.[k] > 0 && r.room[k] < 30)
    && ORDER.every(k => spot(r.lamps?.[k]?.a) && spot(r.lamps[k].b) && Number.isFinite(r.lamps[k].power) && Number.isFinite(r.lamps[k].glow))
    && r.tex && Object.values(r.tex).every(t => Array.isArray(t) && t.length === 4 && t.every(Number.isFinite))
    && steps(r.solids, SOLIDS) && steps(r.paint, [...PAINTS, '='])
    && r.solids[0]?.[0] === 'group' && r.solids.every(s => s[0] !== 'group' || GROUPS.includes(s[1])) && GROUPS.every(g => r.solids.some(s => s[0] === 'group' && s[1] === g))
    && r.solids.every(s => s[0] !== 'blocker' || (spot(s[1]?.[0]) && spot(s[1][1]))) && r.paint.every(s => s[0] !== '=' || STYLES.includes(s[1]));
  if (!ok) throw new Error('That file is not a room for this app. Choose my-room.json from your Mac.');
  return r;
}

export function buildRoom(r) {
  const b = builder(r.tex);
  for (const [name, ...args] of r.solids) {
    if (name === 'group') b.group(args[0], () => {});
    else if (name === 'blocker') b.blockers.push(args[0]);
    else b[name](...args);
  }
  return { groups: b.groups, blockers: b.blockers };
}

export function paintRoom(r) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 2048;
  const g = cv.getContext('2d');
  for (const [name, ...args] of r.paint) {
    if (name === '=') g[args[0]] = args[1];
    else g[name](...args);
  }
  return cv;
}

export function savedRoom() {
  try {
    const text = localStorage.getItem(SAVED);
    return text ? readRoom(text) : null;
  } catch (e) {
    console.error(e);
    return null; // Shows the sample room
  }
}
export function saveRoom(text) {
  const room = readRoom(text);
  buildRoom(room); // Shows that it can be drawn before keeping it
  localStorage.setItem(SAVED, JSON.stringify(room));
  navigator.storage?.persist?.().catch(() => {});
}
export const removeRoom = () => localStorage.removeItem(SAVED);
