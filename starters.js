// Looks to start from. Change the lights and save your own over time.
const white = (kelvin, brightness) => ({ power: true, brightness, mode: 'white', kelvin });
const off = { power: false };
export const STARTERS = [
  { name: 'Getting ready', desk: white(2800, 60), side: white(2800, 60), floor: white(2800, 60), ceiling: white(2800, 100) },
  { name: 'Cozy TV', desk: off, side: white(1600, 15), floor: white(1800, 25), ceiling: off },
  { name: 'Reading', desk: white(2700, 100), side: white(2700, 80), floor: white(2700, 90), ceiling: white(2700, 25) },
];
