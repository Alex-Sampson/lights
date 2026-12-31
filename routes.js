// What the dashboard can ask for. The Mac server and the phone app share these.
import * as check from './validate.js';

export const COLORS = [
  // Standard web values. Voice assistants may use slightly different ones.
  ['Chocolate', '#d2691e'], ['Sienna', '#a0522d'], ['Amber', '#ffbf00'], ['Peach', '#ffb07c'], ['Coral', '#ff7f50'], ['Brick', '#b22222'],
  ['Rose', '#ff5c8a'], ['Plum', '#8e4585'], ['Indigo', '#4b0082'], ['Deep sea', '#006994'], ['Sage', '#77a06b'], ['Forest', '#228b22'],
].map(([name, hex]) => ({ name, hex }));

const find = (list, id) => {
  const i = list.findIndex(x => x.id === id);
  if (i < 0) throw new check.BadInput('That item no longer exists.');
  return i;
};

export function checkKey(key) {
  if (!key || !/^[\w-]{8,100}$/.test(key)) throw new check.BadInput('That does not look like a Govee API key.');
  return key;
}

// A route that returns nothing is answered with the whole view.
export const routes = (home, store) => ({
  'GET /home': () => {},
  'GET /scenes': async (_, __, query) => ({ scenes: (await home.listScenes(query.get('light'))).map(s => s.name) }),
  'POST /refresh': async () => { home.devices = []; await home.refresh(true); },
  'POST /lights': body => home.applyMany(check.ids(body.deviceIds).map(id => [id, check.setting(body.setting)])),
  'POST /looks': body => { home.captureLook(check.name(body.name)); },
  'POST /looks/starters': body => { home.addStarters(body?.name); },
  'POST /looks/:id/apply': (_, id) => home.applyLook(id),
  'DELETE /looks/:id': (_, id) => {
    const user = store.automations.find(a => a.action.lookId === id);
    if (user) throw new check.BadInput(`“${user.name}” uses this look. Change that automation first.`);
    store.looks.splice(find(store.looks, id), 1);
    store.save();
  },
  // Saving under a name that exists updates that color.
  'POST /colors': body => {
    const color = check.color(body), same = c => c.name.toLowerCase() === color.name.toLowerCase();
    if (store.colors.some(same)) store.colors = store.colors.map(c => same(c) ? color : c);
    else store.colors = [color, ...store.colors].slice(0, 60);
    store.save();
  },
  'POST /colors/remove': body => { store.colors = store.colors.filter(c => c.name !== body.name); store.save(); },
  'POST /automations': body => {
    store.automations.push({ id: crypto.randomUUID(), ...check.automation(body) });
    store.save();
  },
  'PUT /automations/:id': (body, id) => {
    store.automations[find(store.automations, id)] = { id, ...check.automation(body) };
    store.save();
  },
  'DELETE /automations/:id': (_, id) => { store.automations.splice(find(store.automations, id), 1); store.save(); },
  'POST /automations/:id/run': (_, id) => home.run(store.automations[find(store.automations, id)]),
  'PUT /settings': body => { Object.assign(store.settings, check.settings(body)); store.save(); },
  'PUT /places': body => { home.setPlaces(body.places ?? {}); },
  'POST /identify': body => home.identify(String(body.id)),
});

export function match(table, method, path) {
  const direct = Object.hasOwn(table, `${method} ${path}`) && table[`${method} ${path}`];
  if (direct) return [direct];
  const m = /^(\/\w+)\/([\w-]+)(\/\w+)?$/.exec(path);
  return m ? [table[`${method} ${m[1]}/:id${m[3] ?? ''}`], m[2]] : [];
}
