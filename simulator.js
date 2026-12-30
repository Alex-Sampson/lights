// Practice lights: same interface as Govee, no network.
import { intToHex } from './govee.js';
import { PLACES, PRACTICE } from './places.js';

const supports = { brightness: true, color: true, white: { min: 1200, max: 9000, bulb: 2000 }, scenes: true };
const SCENES = ['Sunrise', 'Sunset', 'Forest', 'Ocean', 'Aurora', 'Candlelight', 'Reading', 'Movie'];

export class Simulator {
  constructor() {
    // The desk lamp has no smart bulb yet.
    this.devices = Object.keys(PLACES).filter(p => p !== 'desk')
      .map(p => ({ id: PRACTICE + p, name: PLACES[p], sku: 'Practice', supports }));
    this.states = new Map(this.devices.map(d => [d.id, { online: true, power: false, brightness: 80, mode: 'white', kelvin: 2700 }]));
    Object.assign(this.states.get(PRACTICE + 'side'), { power: true, brightness: 60 });
    Object.assign(this.states.get(PRACTICE + 'floor'), { power: true, brightness: 70, mode: 'color', color: '#ff8a3c' });
  }
  async listDevices() { return this.devices; }
  async getState(d) { return { ...this.states.get(d.id) }; }
  async listScenes() { return SCENES.map((name, i) => ({ name, value: { paramId: i + 1, id: i + 1 } })); }
  async control(d, { instance, value }) {
    const s = this.states.get(d.id);
    if (instance === 'powerSwitch') s.power = value === 1;
    if (instance === 'brightness') s.brightness = value;
    if (instance === 'colorRgb') Object.assign(s, { mode: 'color', color: intToHex(value) });
    if (instance === 'colorTemperatureK') Object.assign(s, { mode: 'white', kelvin: value });
  }
}
