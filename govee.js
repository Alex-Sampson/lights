// Govee's cloud API: https://developer.govee.com/reference

import { EMBER } from './bulbs.js';

const BASE = 'https://openapi.api.govee.com/router/api/v1';
const CAP = 'devices.capabilities.';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const hexToInt = hex => parseInt(hex.slice(1), 16);
export const intToHex = n => '#' + Number(n).toString(16).padStart(6, '0');

// One vocabulary for the app; each entry is a Govee capability.
export const commands = {
  power: on => ({ type: CAP + 'on_off', instance: 'powerSwitch', value: on ? 1 : 0 }),
  brightness: n => ({ type: CAP + 'range', instance: 'brightness', value: n }),
  color: hex => ({ type: CAP + 'color_setting', instance: 'colorRgb', value: hexToInt(hex) }),
  kelvin: k => ({ type: CAP + 'color_setting', instance: 'colorTemperatureK', value: k }),
  scene: s => ({ type: CAP + 'dynamic_scene', instance: 'lightScene', value: s.value }),
};

export function toDevice(raw) {
  const caps = raw.capabilities ?? [];
  const find = instance => caps.find(c => c.instance === instance);
  const isLight = raw.type === 'devices.types.light' || find('colorRgb') || find('colorTemperatureK');
  // App-made groups cannot report state; the dashboard selects several lights instead.
  if (!isLight || /Group$/.test(raw.sku)) return null;
  const range = find('colorTemperatureK')?.parameters?.range;
  return {
    id: String(raw.device), sku: raw.sku, name: raw.deviceName || raw.sku,
    supports: {
      brightness: Boolean(find('brightness')),
      color: Boolean(find('colorRgb')),
      // Below what the bulb calls white, its colors carry on down to an ember glow.
      white: range ? { min: find('colorRgb') ? Math.min(EMBER, range.min) : range.min, max: range.max, bulb: range.min } : null,
      scenes: Boolean(find('lightScene')),
    },
  };
}

export function toState(capabilities) {
  const get = instance => capabilities.find(c => c.instance === instance)?.state?.value;
  const kelvin = Number(get('colorTemperatureK')) || null;
  const rgb = Number(get('colorRgb'));
  const state = { online: get('online') !== false, power: Number(get('powerSwitch')) === 1 };
  const brightness = Number(get('brightness'));
  if (brightness) state.brightness = brightness;
  if (kelvin) Object.assign(state, { mode: 'white', kelvin });
  else if (rgb) Object.assign(state, { mode: 'color', color: intToHex(rgb) });
  return state;
}

export class GoveeError extends Error {}

export class Govee {
  constructor(key, fetcher = (...args) => fetch(...args)) {
    this.key = key;
    this.fetch = fetcher;
    this.buckets = new Map();
  }

  async call(method, path, payload, retry = true) {
    let res;
    try {
      res = await this.fetch(BASE + path, {
        method,
        headers: { 'Govee-API-Key': this.key, 'Content-Type': 'application/json' },
        body: payload && JSON.stringify({ requestId: crypto.randomUUID(), payload }),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw new GoveeError('Could not reach Govee. Check your internet connection.');
    }
    const body = await res.json().catch(() => ({}));
    const code = res.ok ? body.code ?? 200 : res.status;
    if (code === 200) return body;
    if (code === 429 && retry) {
      await sleep(2500);
      return this.call(method, path, payload, false);
    }
    if (code === 401) throw new GoveeError('Govee did not accept that API key.');
    if (code === 429) throw new GoveeError('Govee is limiting requests. Wait a minute, then try again.');
    throw new GoveeError(`Govee returned an error: ${body.message || body.msg || code}`);
  }

  // Govee allows 2 commands a second per light, with bursts of 6.
  async throttle(id) {
    const b = this.buckets.get(id) ?? { tokens: 5, at: Date.now() };
    this.buckets.set(id, b);
    const now = Date.now();
    b.tokens = Math.min(5, b.tokens + (now - b.at) / 550) - 1;
    b.at = now;
    if (b.tokens < 0) await sleep(-b.tokens * 550);
  }

  async listDevices() {
    const body = await this.call('GET', '/user/devices');
    return (body.data ?? []).map(toDevice).filter(Boolean);
  }

  async getState(d) {
    const body = await this.call('POST', '/device/state', { sku: d.sku, device: d.id });
    return toState(body.payload?.capabilities ?? []);
  }

  async listScenes(d) {
    const body = await this.call('POST', '/device/scenes', { sku: d.sku, device: d.id });
    const cap = body.payload?.capabilities?.find(c => c.instance === 'lightScene');
    return (cap?.parameters?.options ?? []).map(({ name, value }) => ({ name, value }));
  }

  async control(d, capability) {
    await this.throttle(d.id);
    await this.call('POST', '/device/control', { sku: d.sku, device: d.id, capability });
  }
}
