// The phone app's engine: runs here, and talks straight to Govee.
import { Govee, GoveeError } from './govee.js';
import { Home } from './home.js';
import { removeRoom, saveRoom, savedRoom } from './my-room.js';
import { COLORS, checkKey, match, routes } from './routes.js';
import { Scheduler } from './scheduler.js';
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
const scheduler = new Scheduler();

export const myRoom = { loaded: Boolean(savedRoom()), save: saveRoom, remove: removeRoom };

// Tells the scheduler to stop any fade on lights that were just set by hand.
function release(deviceIds) {
  if (scheduler.connected && deviceIds?.length) scheduler.change('POST', '/release', { deviceIds }).catch(() => {});
}
// The scheduler needs the look itself, and to know which light is where.
const complete = body => ({ ...body, look: store.looks.find(l => l.id === body.action?.lookId), places: store.places });

const local = routes(home, store);
const table = {
  ...local,
  'POST /lights': body => { release(body.deviceIds); return local['POST /lights'](body); },
  'POST /looks/:id/apply': (body, id) => { release(Object.keys(store.looks.find(l => l.id === id)?.lights ?? {})); return local['POST /looks/:id/apply'](body, id); },
  'DELETE /looks/:id': (body, id) => {
    const user = scheduler.view?.automations.find(a => a.action.lookId === id);
    if (user) throw new BadInput(`“${user.name}” uses this look. Change that automation first.`);
    return local['DELETE /looks/:id'](body, id);
  },
  'PUT /places': body => {
    local['PUT /places'](body);
    if (scheduler.connected) return scheduler.change('PUT', '/places', { places: store.places });
  },
  'POST /automations': body => scheduler.change('POST', '/automations', complete(body)),
  'PUT /automations/:id': (body, id) => scheduler.change('PUT', `/automations/${id}`, complete(body)),
  'DELETE /automations/:id': (_, id) => scheduler.change('DELETE', `/automations/${id}`),
  'POST /automations/:id/run': (_, id) => scheduler.change('POST', `/automations/${id}/run`),
  'PUT /settings': body => scheduler.change('PUT', '/settings', body),
  'POST /scheduler': body => scheduler.connect(body.link, store.places),
  'POST /scheduler/forget': () => scheduler.forget(),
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

function view() {
  const all = { connected: home.backend instanceof Govee, hasKey: false, ...home.view() };
  all.scheduler = { connected: scheduler.connected, ready: Boolean(scheduler.view), error: scheduler.error };
  if (scheduler.view) {
    const { automations, log, settings, sun, today, names, fades } = scheduler.view;
    Object.assign(all, { automations, log, settings, sun, today, names });
    for (const l of all.lights) if (fades[l.id]?.endsAt > Date.now()) l.fade = fades[l.id];
  }
  return structuredClone(all);
}

export async function api(method, path, body = {}) {
  try {
    const url = new URL(path, location.origin), [route, id] = match(table, method, url.pathname);
    if (!route) throw new BadInput('This app cannot do that.');
    const result = await route(structuredClone(body), id, url.searchParams);
    if (result) return structuredClone(result);
    // Not waited for, so it never holds up the lights. The page draws again when it arrives.
    scheduler.refresh().then(read => { if (read) dispatchEvent(new Event('schedule')); });
    await home.refresh();
    return view();
  } catch (e) {
    if (e instanceof BadInput || e instanceof GoveeError) throw e;
    console.error(e);
    throw new Error('Something went wrong in the app. Close it, then open it again.');
  }
}
