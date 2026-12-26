// A made-up bedroom, in meters: x runs west to east, z north to south, y up.
import { builder, painter } from './shapes.js';

export const ROOM = { w: 4, d: 4, h: 2.5 };
export const ORDER = ['desk', 'side', 'ceiling-1', 'ceiling-2', 'ceiling-3', 'ceiling-4', 'floor'];
const bulb = i => { const a = Math.PI / 4 + i * Math.PI / 2; return [1.9 + .2 * Math.cos(a), 2.05, 2 + .2 * Math.sin(a)]; };
// Each lamp is a line from a to b; for bulbs both ends are the same point.
export const LAMPS = {
  desk: { a: [.55, 1.08, .32], b: [.55, 1.08, .32], power: .8, glow: .42 },
  side: { a: [3.72, .86, 3.2], b: [3.72, .86, 3.2], power: .8, glow: .42 },
  ...Object.fromEntries([0, 1, 2, 3].map(i => [`ceiling-${i + 1}`, { a: bulb(i), b: bulb(i), power: .62, glow: .26 }])),
  floor: { a: [3.62, 1.5, .4], b: [3.62, 1.5, .4], power: .9, glow: .5 },
};
const TEX = { floor: [0, 0, 1024, 1024], rug: [1024, 0, 800, 1000] };

export function build() {
  const { groups, blockers, group, box, tube, soft, lamp } = builder(TEX);
  const { w, d, h } = ROOM, WALL = '#e6e2d8', T = .07;
  group('base', () => {
    box(-T, -.09, -T, w + T, 0, d + T, '#a98a68', { tex: 'floor' });
    box(.75, 0, 1, 2.75, .012, 3.4, '#7f9298', { tex: 'rug' });

    // Bed, with its head on the east wall
    box(1.95, 0, 1.3, 3.9, .28, 2.8, '#8a6b4d'); blockers.push([[1.93, 0, 1.28], [3.95, .5, 2.82]]);
    soft(2.93, .38, 2.05, .99, .19, .76, '#eceae3', .22);
    soft(2.62, .4, 2.05, .7, .2, .79, '#5f8290', .22);
    box(3.92, 0, 1.24, 3.99, .98, 2.86, '#8a6b4d', { block: true });
    soft(3.66, .63, 1.7, .15, .1, .3, '#f4f1ea'); soft(3.66, .63, 2.4, .15, .1, .3, '#f4f1ea');

    // Side table and its lamp
    box(3.5, 0, 2.98, 3.95, .5, 3.42, '#8a6b4d', { block: true });
    tube(3.72, 3.2, .5, .52, .08, .08, '#d8d4ca'); tube(3.72, 3.2, .52, .78, .015, .015, '#d8d4ca');

    // Desk, its lamp and a chair, on the north wall
    box(.3, .7, .05, 1.8, .74, .68, '#a5835e', { block: true });
    for (const [x, z] of [[.32, .08], [1.73, .08], [.32, .6], [1.73, .6]]) box(x, 0, z, x + .05, .7, z + .05, '#6e5339');
    tube(.55, .32, .74, .76, .08, .08, '#d8d4ca'); tube(.55, .32, .76, 1, .015, .015, '#d8d4ca');
    box(1, .74, .2, 1.4, .76, .48, '#c3c8c8');
    box(.88, .42, .86, 1.3, .47, 1.28, '#5f8290', { block: true }); box(.88, .47, 1.24, 1.3, .92, 1.28, '#5f8290');
    for (const [x, z] of [[.9, .88], [1.24, .88], [.9, 1.22], [1.24, 1.22]]) box(x, 0, z, x + .04, .42, z + .04, '#6e5339');

    tube(3.62, .4, 0, .025, .15, .15, '#33393a'); tube(3.62, .4, .025, 1.4, .014, .014, '#33393a');
  });
  group('north', () => {
    box(-T, 0, -T, w + T, h, 0, WALL);
    box(2.12, 1, 0, 3.12, 2.05, .02, '#f5f3ec'); box(2.18, 1.06, .02, 2.59, 1.99, .024, '#3d5561'); box(2.65, 1.06, .02, 3.06, 1.99, .024, '#3d5561');
  });
  group('south', () => box(-T, 0, d, w + T, h, d + T, WALL));
  group('east', () => {
    box(w, 0, 0, w + T, h, d, WALL);
    box(w - .02, 1.3, 1.6, w, 1.95, 2.5, '#6e5339'); box(w - .024, 1.35, 1.65, w - .02, 1.9, 2.45, '#c9d3d0');
  });
  group('west', () => box(-T, 0, 0, 0, h, d, WALL));
  group('hung', () => { // Ceiling light with four bulbs
    tube(1.9, 2, 2.46, h, .12, .12, '#8b8f8c'); tube(1.9, 2, 2.2, 2.46, .015, .015, '#8b8f8c');
  });
  group('blades', () => { box(1.7, 2.18, 1.985, 2.1, 2.21, 2.015, '#8b8f8c', { turn: Math.PI / 4 }); box(1.7, 2.18, 1.985, 2.1, 2.21, 2.015, '#8b8f8c', { turn: -Math.PI / 4 }); });
  group('shades', () => {
    lamp(1); tube(.55, .32, .95, 1.2, .15, .1, '#cfcbc0');
    lamp(2); tube(3.72, 3.2, .74, .98, .14, .1, '#cfcbc0');
    for (let i = 0; i < 4; i++) { lamp(3 + i); const [x, , z] = bulb(i); tube(x, z, 1.98, 2.18, .085, .04, '#c9c8c0', 16); }
    lamp(7); tube(3.62, .4, 1.36, 1.66, .2, .14, '#cfcbc0');
    lamp(0);
  });
  return { groups, blockers };
}

export const paintTexture = () => painter(TEX, ({ area, fill, rnd }) => {
  area('floor', (w, h) => {
    const row = h / 22;
    for (let i = 0; i < 22; i++) for (let x = -rnd() * 300; x < w; x += 300) {
      fill(`hsl(${29 + rnd() * 4} ${26 + rnd() * 6}% ${43 + rnd() * 7}%)`, x, i * row, 298, row - 1.5);
    }
  });
  area('rug', (w, h) => {
    fill('#d9d6cb', 0, 0, w, h); fill('#7f9298', 26, 26, w - 52, h - 52); fill('#d9d6cb', 60, 60, w - 120, 8);
    fill('#d9d6cb', 60, h - 68, w - 120, 8); fill('#d9d6cb', 60, 60, 8, h - 120); fill('#d9d6cb', w - 68, 60, 8, h - 120);
  });
});
