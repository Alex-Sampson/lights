// What to send each kind of bulb so it looks like the color that was chosen.
// The measurements come from calibrate/match.mjs.
import { MEASURED } from './bulb-colors.js';

const E = .1; // Keeps nearly absent colors from swinging the result
export const toLinear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
export const toScreen = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
const read = hex => [1, 3, 5].map(i => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
const write = rgb => '#' + rgb.map(v => Math.round(toScreen(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('');
const full = rgb => { const m = Math.max(...rgb); return rgb.map(v => v / m); };

// Color without brightness: CIE 1976 u', v'.
export function hue([r, g, b]) {
  const X = .4124 * r + .3576 * g + .1805 * b, Y = .2126 * r + .7152 * g + .0722 * b, Z = .0193 * r + .1192 * g + .9505 * b, n = X + 15 * Y + 3 * Z;
  return [4 * X / n, 9 * Y / n];
}

const pairs = Object.fromEntries(Object.entries(MEASURED).map(([sku, list]) => [sku, list.map(p => p.map(hex => full(read(hex))))]));
// Moves a color the way the measured colors near it had to move.
function shift(color, list, from, to) {
  const at = hue(color), change = [0, 0, 0];
  let total = 0;
  for (const p of list) {
    const q = hue(p[from]), apart = Math.hypot(at[0] - q[0], at[1] - q[1]);
    if (apart < 5e-4) return p[to];
    const near = apart ** -4;
    total += near;
    p[to].forEach((v, i) => { change[i] += near * Math.log((v + E) / (p[from][i] + E)); });
  }
  return full(color.map((v, i) => Math.max(0, (v + E) * Math.exp(change[i] / total) - E)));
}

// Which measurements fit a light: its own place's, or those for its kind of bulb.
export const kindOf = (sku, place) => pairs[`${sku}/${place}`] ? `${sku}/${place}` : sku;

export function toBulb(kind, hex) {
  const color = read(hex), most = Math.max(...color);
  if (!pairs[kind] || !most) return hex;
  // These bulbs mix their light differently when a channel is exactly zero, so none ever is.
  return write(shift(full(color), pairs[kind], 0, 1).map(v => Math.max(.0007, v * most)));
}
// The color a bulb shows when sent this.
export function fromBulb(kind, hex) {
  const sent = read(hex), most = Math.max(...sent), goal = full(sent);
  if (!pairs[kind] || !most) return hex;
  let color = shift(goal, pairs[kind], 1, 0);
  for (let i = 0; i < 12; i++) {
    const got = shift(color, pairs[kind], 0, 1);
    color = full(color.map((v, k) => Math.max(0, (v + .01) * ((goal[k] + .01) / (got[k] + .01)) ** .7 - .01)));
  }
  return write(color.map(v => v * most));
}

// ---- Glow: whites warmer than a bulb's own white goes, down to embers ----
export const EMBER = 1200;
// Planck's law, seen through Wyman, Sloan and Shirley's fit to the CIE 1931 observer.
const bump = (w, mid, a, b) => Math.exp(-.5 * ((w - mid) * (w < mid ? a : b)) ** 2);
const eye = w => [
  1.056 * bump(w, 599.8, .0264, .0323) + .362 * bump(w, 442, .0624, .0374) - .065 * bump(w, 501.1, .049, .0382),
  .821 * bump(w, 568.8, .0213, .0247) + .286 * bump(w, 530.9, .0613, .0322),
  1.217 * bump(w, 437, .0845, .0278) + .681 * bump(w, 459, .0385, .0725),
];
const glows = new Map();
export function glow(kelvin) {
  if (!glows.has(kelvin)) {
    let X = 0, Y = 0, Z = 0;
    for (let w = 380; w <= 780; w += 5) {
      const power = 1e15 * w ** -5 / (Math.exp(1.4387769e7 / (w * kelvin)) - 1), [x, y, z] = eye(w);
      X += x * power; Y += y * power; Z += z * power;
    }
    glows.set(kelvin, write(full([3.2406 * X - 1.5372 * Y - .4986 * Z, -.9689 * X + 1.8758 * Y + .0415 * Z, .0557 * X - .204 * Y + 1.057 * Z])));
  }
  return glows.get(kelvin);
}

// Below this, a corrected color is truer than the bulb's own white. Above it, the white is as true and far brighter.
export const whiteFrom = d => pairs[d.sku] ? Math.max(2400, d.supports.white.bulb) : d.supports.white.bulb;

// ---- Sunrise: part runs from 0 to 1, from a faint ember glow to the white it ends on ----
// Color and brightness climb together, and both arrive at the very end.
export function sunriseAt(d, part, { kelvin, brightness }) {
  const { white, color } = d.supports;
  const between = (a, b, t) => 1e6 / (1e6 / a + (1e6 / b - 1e6 / a) * t); // Evenly spaced to the eye
  const start = Math.min(kelvin, Math.max(EMBER, white?.min ?? EMBER));
  // Colors are about a third as bright as a bulb's own white, so it changes over by the time they run out.
  const own = white && color && kelvin >= whiteFrom(d) && whiteFrom(d);
  const via = own && (kelvin >= 2700 ? Math.max(own, 2700) : own); // The same for every kind of bulb, so a room stays one color
  const turn = own ? Math.min(.7, (1 / start - 1 / via) / (1 / start - 1 / kelvin)) : 1;
  const exact = !own ? between(start, kelvin, part)
    : part < turn ? between(start, via, part / turn) : between(via, kelvin, (part - turn) / (1 - turn));
  const now = part >= 1 ? kelvin : Math.min(kelvin, Math.round(exact / 50) * 50);
  const light = 100 * part ** 3; // Looks like a steady climb
  const level = own && now < own ? Math.min(100, 3 * light) : light;
  return { level: Math.max(1, Math.round(level * brightness / 100)), kelvin: white ? now : null };
}

// Reads a bulb's color back as what was chosen: a glow, a named color, or the color it shows.
export function chosen(d, hex, named, kind = d.sku) {
  const { white } = d.supports, end = white && white.bulb > EMBER ? whiteFrom(d) : 0;
  for (let k = EMBER; k < end; k += 50) if (toBulb(kind, glow(k)) === hex) return { mode: 'white', kelvin: k };
  return { mode: 'color', color: named.find(c => toBulb(kind, c.hex) === hex)?.hex ?? fromBulb(kind, hex) };
}
