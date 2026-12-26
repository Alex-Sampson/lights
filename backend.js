// The phone app's engine: runs here, and talks straight to Govee.
import { Govee, GoveeError } from './govee.js';
import { Home } from './home.js';
import { removeRoom, saveRoom, savedRoom } from './my-room.js';
import { COLORS, checkKey, match, routes } from './routes.js';
import { Simulator } from './simulator.js';
import { BadInput } from './validate.js';

const KEY = 'home-lights-key', SAVED = 'home-lights';

class Store {
  constructor() {
    let saved = {};
    const text = localStorage.getItem(SAVED);
    try {
      saved = JSON.parse(text) ?? {};
    } catch {
      localStorage.setItem(`${SAVED}-unreadable`, text); // Keep it rather than overwriting it
    }
    Object.assign(this, { looks: [], automations: [], log: [], knownDevices: {}, places: {}, colors: COLORS }, saved);
    // Only used to fill in parts of the view that this app does not show.
    this.settings = { lat: 0, lon: 0, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
  }
  save() {
    const { looks, knownDevices, places, colors } = this;
    localStorage.setItem(SAVED, JSON.stringify({ looks, knownDevices, places, colors }));
  }
  note() {}
}

const store = new Store(), key = localStorage.getItem(KEY);
const home = new Home(store, key ? new Govee(key) : new Simulator());

export const myRoom = { loaded: Boolean(savedRoom()), save: saveRoom, remove: removeRoom };

const table = {
  ...routes(home, store),
  'POST /connect': async body => {
    const next = checkKey(String(body.key ?? '').trim()), govee = new Govee(next);
    const devices = await govee.listDevices(); // Proves the key works before saving it.
    localStorage.setItem(KEY, next);
    navigator.storage?.persist?.().catch(() => {}); // Asks the phone not to clear it
    home.use(govee, devices);
  },
  'POST /forget-key': async () => {
    localStorage.removeItem(KEY);
    const practice = new Simulator();
    home.use(practice, await practice.listDevices());
  },
};

export async function api(method, path, body = {}) {
  try {
    const url = new URL(path, location.origin), [route, id] = match(table, method, url.pathname);
    if (!route) throw new BadInput('This app cannot do that.');
    const result = await route(structuredClone(body), id, url.searchParams);
    if (!result) await home.refresh();
    return structuredClone(result ?? { connected: home.backend instanceof Govee, hasKey: false, ...home.view() });
  } catch (e) {
    if (e instanceof BadInput || e instanceof GoveeError) throw e;
    console.error(e);
    throw new Error('Something went wrong in the app. Close it, then open it again.');
  }
}
