import { createRoom } from './room.js';
import { drawQr } from './qr.js';
import { api, myRoom } from './backend.js';
import { how, installed } from './install.js';

const $ = id => document.getElementById(id);
const solo = document.body.classList.contains('solo'); // The phone app: no Mac. The online scheduler runs its automations.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let data = null;
let selected = null;   // Set of light ids; null until the first load
let placingAll = false; // Editing places from Settings
let editingColors = false;
let tab = null;        // The mode the user is looking at, if not the light's own

// Small DOM builder. Text always goes in as text, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 5000);
}

let latest = 0;
async function act(method, path, body, done) {
  const mine = ++latest;
  try {
    const view = await api(method, path, body);
    // Ignore an answer that a newer action has overtaken.
    if (mine === latest) show(view);
    if (done) toast(done);
    return true;
  } catch (e) {
    toast(e.message);
    load();
    return false;
  }
}
async function load() {
  const mine = latest;
  try {
    const view = await api('GET', '/home');
    if (mine === latest) show(view);
  } catch (e) {
    $('problem').textContent = e.message;
    $('problem').hidden = false;
  }
}

// ---- Color and wording ----
function kelvinToHex(k) {
  const t = k / 100, clamp = x => Math.round(Math.min(255, Math.max(0, x)));
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return '#' + [r, g, b].map(x => clamp(x).toString(16).padStart(2, '0')).join('');
}
const colorOf = s => !s || s.power === false ? '#51666b'
  : s.mode === 'white' ? kelvinToHex(s.kelvin) : s.mode === 'sunrise' ? kelvinToHex(1900) : s.mode === 'color' ? s.color : s.mode === 'scene' ? '#b99cf0' : '#ffd9a0';
const whiteName = k => k < 1500 ? 'ember glow' : k < 2000 ? 'candle glow' : k < 3000 ? 'warm white' : k < 4500 ? 'soft white' : k < 5800 ? 'neutral white' : 'cool white';
const colorName = hex => data.colors.find(c => c.hex === hex)?.name;
function describe(s) {
  if (!s) return 'No reading yet';
  if (s.online === false) return 'Offline';
  if (!s.power) return 'Off';
  const look = s.mode === 'scene' ? s.scene : s.mode === 'white' ? whiteName(s.kelvin) : s.mode === 'sunrise' ? `sunrise to ${whiteName(s.kelvin)}` : s.mode === 'color' ? colorName(s.color) ?? 'custom color' : null;
  return [s.brightness ? `${s.brightness}%` : 'On', look].filter(Boolean).join(', ');
}
const homeTime = (ms, opts = { hour: 'numeric', minute: '2-digit' }) =>
  new Intl.DateTimeFormat('en-US', { timeZone: data.settings.tz, ...opts }).format(ms);
function clock(hhmm) {
  const [hh, mm] = hhmm.split(':').map(Number);
  return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
}
function whenText(t) {
  if (t.type === 'time') return clock(t.time);
  const name = t.type === 'sunrise' ? 'Sunrise' : 'Sunset';
  return t.offset ? `${Math.abs(t.offset)} min ${t.offset > 0 ? 'after' : 'before'} ${t.type}` : name;
}
// Each time an automation runs, with its days.
function whenGroups(t) {
  if (!t.times) return [[whenText(t), daysText(t.days)]];
  const groups = Map.groupBy(t.days, d => t.times[d] ?? t.time);
  return [...groups].sort(([a], [b]) => a < b ? -1 : 1).map(([at, days]) => [clock(at), daysText(days)]);
}
function daysText(days) {
  const key = days.join('');
  return { '0123456': 'Every day', '12345': 'Weekdays', '06': 'Weekends' }[key] ?? days.map(d => DAYS[d]).join(', ');
}
function lightNames(ids) {
  const all = ceiling().map(l => l.id), whole = all.length > 1 && all.every(id => ids.includes(id));
  return [...(whole ? ['Ceiling'] : []), ...ids.filter(id => !whole || !all.includes(id))
    .map(id => (data.lights.find(l => l.id === id)?.name ?? data.names[id] ?? 'Unknown light') + (data.lights.some(l => l.id === id) ? '' : ' (not connected)'))].join(', ');
}
// A look made on another phone comes with the automation that uses it.
const lookFor = a => data.looks.find(l => l.id === a.lookId) ?? a.look;
function actionText(a) {
  if (a.sunrise) return `Sunrise over ${a.fadeMinutes} min, ending on ${lookFor(a)?.name ?? 'a deleted look'}`;
  if (a.kind === 'look') return `Look: ${lookFor(a)?.name ?? 'deleted'}`;
  return `${lightNames(a.deviceIds)}: ${describe(a.setting).toLowerCase()}${a.fadeMinutes ? `, over ${a.fadeMinutes} min` : ''}`;
}
const actionColor = a => a.sunrise ? kelvinToHex(1900) : a.kind === 'set' ? colorOf(a.setting)
  : colorOf(Object.values(lookFor(a)?.lights ?? {}).find(s => s.power));

// ---- Rendering: each section redraws only when its own data changed ----
const drawn = {};
function section(id, key, draw) {
  const k = JSON.stringify(key);
  if (drawn[id] === k) return;
  drawn[id] = k;
  // Keep keyboard focus on the same control across a redraw.
  const box = $(id), focus = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  box.replaceChildren(...[draw()].flat().filter(Boolean));
  if (focus) [...box.querySelectorAll('[data-key]')].find(x => x.dataset.key === focus)?.focus();
}

function show(view) {
  data = view;
  if (!selected) selected = new Set(view.lights.filter(l => l.place === 'side').map(l => l.id));
  selected = new Set([...selected].filter(id => view.lights.some(l => l.id === id)));
  $('connection').textContent = view.connected ? 'Connected to Govee' : 'Connect Govee';
  $('connection').className = view.connected ? 'quiet' : '';
  $('practice').hidden = view.connected;
  $('connection').hidden = view.remote || (solo && view.connected);
  $('open-phone').hidden = solo || view.remote;
  $('install').hidden = !solo || installed || view.connected;
  section('install', 0, () => [h('h2', {}, 'First, add this to your Home Screen'), h('p', {}, how), h('p', {}, 'Then open Lights from your Home Screen and connect Govee there. You can try the practice lights here first.')]);
  if ($('phone').open) section('phone', view.phone, drawPhone);
  $('problem').hidden = !view.error;
  $('problem').textContent = view.error ?? '';
  updateRoom(view.lights.map(l => ({ id: l.id, place: l.place, on: isOn(l), color: colorOf(l.state), level: (l.state?.brightness ?? 100) / 100 })), selected);
  section('labels', [view.lights, [...selected], view.error, view.colors, view.offers], drawLabels);
  drawControls();
  section('looks', [view.looks, view.scheduler?.connected, view.starters, view.lights.filter(inRoom).length], drawLooks);
  const { scheduler } = view, ready = !solo || scheduler.ready; // The Mac runs its own
  $('new-automation').hidden = $('day').hidden = $('activity').hidden = !ready;
  if (ready) section('day', [view.automations, view.sun, view.today, view.looks, view.settings], drawDay);
  section('automations', [view.automations, view.looks, view.names, view.colors, scheduler], ready ? drawAutomations : drawScheduler);
  section('log', view.log, () => view.log.length ? view.log.map(l => h('li', {},
    h('time', {}, homeTime(l.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
    h('span', { class: l.ok ? '' : 'bad' }, l.text))) : h('li', {}, 'Nothing has run yet.'));
  const placing = view.connected && (placingAll || view.lights.some(l => !l.place));
  $('placing').hidden = !placing;
  section('placing', placing && [placingAll, view.lights.map(l => [l.id, l.place])], () => placing ? drawPlacing() : null);
}

// Lights that sit together share one label. Any others are listed after them.
const GROUPS = [['Desk', p => p === 'desk'], ['Ceiling', p => p?.startsWith('ceiling')], ['Side table', p => p === 'side'], ['Floor lamp', p => p === 'floor']];
const byPlace = (a, b) => (a.place ?? 'z').localeCompare(b.place ?? 'z');
const ceiling = () => data.lights.filter(l => l.place?.startsWith('ceiling')).sort(byPlace);
const inRoom = l => Boolean(data.places[l.place]);
let othersOpen = false;
const isOn = l => Boolean(l.state?.power && l.state.online !== false);

function toggle(ids) {
  const all = ids.every(id => selected.has(id));
  for (const id of ids) all ? selected.delete(id) : selected.add(id);
  tab = null;
  show(data);
}
const updateRoom = createRoom($('room'), place => {
  const l = data?.lights.find(x => x.place === place);
  if (l) toggle([l.id]);
});

function groupText(lights) {
  const fade = lights.find(l => l.fade)?.fade;
  const texts = [...new Set(lights.map(l => describe(l.state)))];
  const on = lights.filter(isOn).length;
  return (texts.length === 1 ? texts[0] : on === lights.length ? 'All on, mixed' : `${on} of ${lights.length} on`) + (fade ? `, fading to ${fade.to}%` : '');
}
function drawLabels() {
  if (!data.lights.length) return h('p', { class: 'empty' }, data.error ? 'Your lights will appear here once Govee responds.' : 'No lights found. Add them in the Govee Home app, then choose Find lights again in Settings.');
  const label = (name, lights) => h('button', {
    class: 'label', 'data-key': name, 'aria-pressed': String(lights.every(l => selected.has(l.id))), onclick: () => toggle(lights.map(l => l.id)),
  }, h('b', {}, name), h('span', {}, groupText(lights)));
  const others = data.lights.filter(l => !inRoom(l));
  return [
    ...GROUPS.map(([name, test]) => {
      const lights = data.lights.filter(l => test(l.place));
      const place = Object.keys(data.offers).find(test), offer = data.lights.find(l => l.id === data.offers[place]);
      if (!lights.length && offer) return h('button', { class: 'label', 'data-key': name, onclick: async () => {
        if (await act('PUT', '/places', { places: { [offer.id]: place } }, `${offer.goveeName} is now in the ${name} spot.`)) { selected = new Set([offer.id]); tab = null; show(data); }
      } }, h('b', {}, name), h('span', { class: 'offer' }, `Use “${offer.goveeName}”`));
      return lights.length ? label(name, lights) : h('div', { class: 'label' }, h('b', {}, name), h('span', {}, data.lights.some(l => !l.place) ? 'Not placed yet' : 'No smart bulb yet'));
    }),
    others.length > 0 && h('details', { class: 'others', open: othersOpen, ontoggle: e => { othersOpen = e.target.open; } },
      h('summary', { 'data-key': 'others' }, `Lights in other rooms (${others.length})`), h('div', {}, others.map(l => label(l.name, [l])))),
  ];
}

// Asks where each newly found light is; the ceiling bulbs all look alike, so each can blink.
function drawPlacing() {
  const lights = placingAll ? data.lights : data.lights.filter(l => !l.place);
  const form = h('form', { onsubmit: e => {
    e.preventDefault();
    const places = Object.fromEntries(new FormData(form));
    act('PUT', '/places', { places }, 'Places saved.').then(ok => { if (ok) { placingAll = false; show(data); } });
  } },
  h('h2', {}, 'Where are these lights?'),
  h('p', {}, `${solo && !data.scheduler.connected ? 'Looks follow' : 'Looks and automations follow'} the place, so ones you made with practice lights will use these. Blink flashes a light so you can tell which it is.`),
  lights.map(l => {
    const select = h('select', { name: l.id, 'aria-label': `Place for ${l.goveeName}` },
      Object.entries(data.places).map(([v, text]) => h('option', { value: v }, text)), h('option', { value: 'other' }, 'Somewhere else'));
    select.value = l.place ?? data.suggested[l.id];
    return h('div', { class: 'place' }, h('span', {}, l.goveeName), select,
      h('button', { type: 'button', 'aria-label': `Blink ${l.goveeName}`, onclick: async e => {
        const b = e.currentTarget;
        b.disabled = true;
        await act('POST', '/identify', { id: l.id });
        b.disabled = false;
      } }, 'Blink'));
  }),
  h('div', { class: 'foot' }, placingAll && h('button', { type: 'button', onclick: () => { placingAll = false; show(data); } }, 'Cancel'), h('button', { class: 'primary' }, 'Save places')));
  return form;
}

// Controls shared by the live panel and the automation editor.
function slider(label, props, format, onchange, cls = '') {
  const out = h('output', {}, format(props.value));
  const input = h('input', {
    type: 'range', 'aria-label': label, 'aria-valuetext': format(props.value), 'data-key': label, class: cls, ...props,
    oninput: e => { out.textContent = format(+e.target.value); e.target.setAttribute('aria-valuetext', out.textContent); },
    onchange: e => onchange(+e.target.value),
  });
  input.value = props.value; // After min and max are in place
  return h('div', { class: 'slider' }, h('span', {}, label), input, out);
}
const segments = (label, options, value, onpick) => h('div', { class: 'segments', role: 'group', 'aria-label': label },
  options.map(([v, text]) => h('button', { type: 'button', 'data-key': `${label}-${v}`, 'aria-pressed': String(v === value), onclick: () => onpick(v) }, text)));

const sceneCache = new Map();
async function commonScenes(ids) {
  const lists = await Promise.all(ids.map(async id => {
    const key = data.connected + id;
    if (!sceneCache.has(key)) sceneCache.set(key, (await api('GET', '/scenes?light=' + encodeURIComponent(id))).scenes);
    return sceneCache.get(key);
  }));
  return lists.length ? lists.reduce((a, b) => a.filter(x => b.includes(x))) : [];
}
function modesFor(lights) {
  const all = f => lights.length && lights.every(f);
  return [
    all(l => l.supports.white) && ['white', 'White'],
    all(l => l.supports.color) && ['color', 'Color'],
    all(l => l.supports.scenes) && ['scene', 'Scene'],
  ].filter(Boolean);
}
// The part that differs by mode: temperature, color or scene.
function modeControl(mode, setting, lights, pick, live = false) {
  if (mode === 'white') {
    const min = Math.max(...lights.map(l => l.supports.white.min)), max = Math.min(...lights.map(l => l.supports.white.max));
    const value = Math.min(max, Math.max(min, setting.kelvin ?? 2700));
    // Evenly spaced to the eye, which gives the warm end the room it needs.
    const at = k => -1e6 / k, kelvin = x => Math.min(max, Math.max(min, Math.round(-1e6 / x / 50) * 50));
    return slider('Temperature', { min: at(min), max: at(max), step: 'any', value: at(value) }, x => `${kelvin(x)} K`, x => pick({ mode, kelvin: kelvin(x) }), 'white');
  }
  if (mode === 'sunrise') {
    return h('div', { class: 'sunrise' }, slider('Ends at', { min: 2000, max: 5000, step: 100, value: setting.kelvin }, k => `${k} K`, kelvin => pick({ mode, kelvin }), 'day'),
      h('p', { class: 'hint' }, 'Starts as a faint ember glow, then slowly brightens to this. Lower is warmer.'));
  }
  if (mode === 'color') {
    const now = setting.mode === 'color' ? setting.color : null, editing = live && editingColors;
    return h('div', { class: 'colors' },
      h('div', { class: 'swatches' },
        data.colors.map(c => h('button', {
          type: 'button', class: 'hue', 'data-key': 'hue' + c.name, 'aria-pressed': editing ? null : String(c.hex === now), 'aria-label': editing ? `Remove ${c.name}` : null,
          onclick: () => editing ? act('POST', '/colors/remove', { name: c.name }, `${c.name} removed.`) : pick({ mode, color: c.hex }),
        }, h('i', { style: { '--c': c.hex } }), c.name, editing && ' ×')),
        h('label', { class: 'hue' }, h('input', { type: 'color', 'data-key': 'custom', value: now ?? '#d2691e', onchange: e => pick({ mode, color: e.target.value }) }), 'Custom'),
        live && data.colors.length > 0 && h('button', { type: 'button', class: 'quiet', 'data-key': 'edit-colors', onclick: () => { editingColors = !editingColors; drawControls(); } }, editing ? 'Done' : 'Remove colors')),
      live && now && !colorName(now) && h('form', { class: 'row', onsubmit: e => {
        e.preventDefault();
        const { value } = e.target.elements.name;
        act('POST', '/colors', { name: value, hex: now }, `${value} saved.`);
      } }, h('span', { class: 'swatch', style: { '--c': now } }), h('input', { name: 'name', required: true, maxlength: 60, 'aria-label': 'Name for this color', placeholder: 'Name this color' }), h('button', {}, 'Save this color')));
  }
  const box = h('div', { class: 'chips' }, h('span', { class: 'hint' }, 'Loading scenes…'));
  commonScenes(lights.map(l => l.id)).then(names => {
    if (!names.length) return box.replaceChildren(h('span', { class: 'hint' }, 'These lights have no scenes in common. Select one light.'));
    const select = h('select', { 'aria-label': 'Scene', 'data-key': 'scene', onchange: e => pick({ mode, scene: e.target.value }) },
      h('option', { value: '', disabled: true }, 'Choose a scene'), names.map(n => h('option', { value: n }, n)));
    select.value = names.includes(setting.scene) ? setting.scene : '';
    box.replaceChildren(select);
  }).catch(e => box.replaceChildren(h('span', { class: 'error' }, e.message)));
  return box;
}

let dragging = false;
$('controls').addEventListener('pointerdown', e => { dragging = e.target.type === 'range'; });
addEventListener('pointerup', () => { dragging = false; });

function drawControls() {
  if (dragging) return;
  const lights = data.lights.filter(l => selected.has(l.id));
  section('controls', [lights, data.lights.length, tab, data.connected, data.colors, editingColors], () => {
    if (!lights.length) return h('p', { class: 'empty' }, data.lights.length ? 'Select a light above to control it. You can select more than one.' : '');
    const ids = lights.map(l => l.id), s = lights.find(l => l.state?.power)?.state ?? lights[0].state ?? {};
    const set = setting => act('POST', '/lights', { deviceIds: ids, setting });
    const anyOn = lights.some(l => l.state?.power), modes = modesFor(lights);
    const own = modes.some(([m]) => m === s.mode) ? s.mode : modes[0]?.[0], mode = tab ?? own;
    const room = data.lights.filter(inRoom), others = room.some(l => !selected.has(l.id));
    return [
      h('div', { class: 'row' }, h('strong', {}, lightNames(ids)),
        others && h('button', { class: 'quiet', 'data-key': 'all', onclick: () => { selected = new Set(room.map(l => l.id)); tab = null; show(data); } }, 'Select all'),
        segments('Power', [[true, 'On'], [false, 'Off']], anyOn, power => set({ power }))),
      lights.some(l => ceiling().includes(l)) && ceiling().length > 1 && h('div', { class: 'row' }, h('span', {}, 'Ceiling bulbs'), h('div', { class: 'chips', role: 'group', 'aria-label': 'Ceiling bulbs' },
        ceiling().map(l => h('button', { class: 'pick', 'data-key': 'c' + l.id, 'aria-label': l.name, 'aria-pressed': String(selected.has(l.id)), onclick: () => toggle([l.id]) }, l.name.replace('Ceiling ', ''))))),
      h('div', { class: 'row' }, lights.every(l => l.supports.brightness)
        && slider('Brightness', { min: 1, max: 100, value: s.brightness ?? 100 }, b => `${b}%`, brightness => set({ brightness }))),
      modes.length > 0 && h('div', { class: 'row' },
        segments('Light type', modes, mode, m => { tab = m; drawControls(); }),
        modeControl(mode, s, lights, async v => { if (await set(v)) { tab = null; drawControls(); } }, true)),
    ];
  });
}

function drawLooks() {
  const starters = data.starters.length > 1 && data.lights.some(inRoom) && h('button', { 'data-key': 'starters', onclick: () => act('POST', '/looks/starters', {}, 'Looks added.') }, `Add ${data.starters.join(', ')}`);
  if (!data.looks.length) return [h('p', { class: 'empty' }, 'Set your lights how you like them, ' + `then save that as a look you can bring back${solo && !data.scheduler.connected ? '' : ' or schedule'}.`), starters];
  return [starters, ...data.looks.map(l => h('div', { class: 'look' },
    h('button', { 'data-key': l.id, onclick: () => act('POST', `/looks/${l.id}/apply`, {}, `${l.name} is on.`) },
      h('span', { class: 'dots', 'aria-hidden': 'true' }, Object.values(l.lights).map(s => h('i', { style: { '--c': colorOf(s) } }))), l.name),
    h('button', { class: 'quiet', 'aria-label': `Delete ${l.name}`, onclick: e => confirmClick(e.currentTarget, 'Delete?', () => act('DELETE', `/looks/${l.id}`, {}, `${l.name} deleted.`)) }, '×')))];
}
// First click asks, second click does it.
function confirmClick(button, question, go) {
  if (button.dataset.sure) return go();
  const before = button.textContent;
  button.dataset.sure = '1';
  button.textContent = question;
  button.classList.add('danger');
  setTimeout(() => { delete button.dataset.sure; button.textContent = before; if (before === '×') button.classList.remove('danger'); }, 4000);
}

function minutesOf(ms) {
  const [hh, mm] = new Intl.DateTimeFormat('en-GB', { timeZone: data.settings.tz, hour: '2-digit', minute: '2-digit' }).format(ms).split(':');
  return +hh * 60 + +mm;
}
const zoneName = () => data.settings.tz.split('/').pop().replaceAll('_', ' ');
const awayFromHome = () => homeTime(Date.now()) !== new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function drawScheduler() {
  const { connected, error } = data.scheduler;
  if (!connected) return [h('p', { class: 'empty' }, 'Turn lights on, off or down at set times, even while your phone is asleep. This needs your online scheduler.'),
    h('button', { class: 'primary', 'data-key': 'scheduler', onclick: openScheduler }, 'Connect scheduler')];
  return h('p', { class: error ? 'error' : 'empty' }, error ?? 'Reading your automations…');
}
function openScheduler() {
  const error = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary' }, 'Connect');
  const input = h('input', { type: 'password', autocomplete: 'off', required: true });
  openDialog('connect', 'Connect your scheduler', h('form', { onsubmit: async e => {
    e.preventDefault();
    go.disabled = true; error.textContent = '';
    try {
      latest++;
      show(await api('POST', '/scheduler', { link: input.value }));
      $('connect').close();
      toast('Scheduler connected.');
    } catch (err) { error.textContent = err.message; }
    go.disabled = false;
  } },
  h('p', {}, 'Paste the scheduler link that your Mac made. The link is private: anyone who has it can change your automations.'),
  h('label', { class: 'field' }, h('span', {}, 'Scheduler link'), input, h('span', { class: 'hint' }, 'Saved only on this phone.')),
  error, h('div', { class: 'foot' }, closeButton('connect'), go)));
}

function drawDay() {
  const pct = m => `${m / 14.4}%`;
  const { sunrise, sunset } = data.sun;
  const night = '#2b3560', day = '#8fb7c4', dusk = '#d98e6a';
  const sky = !sunrise ? night : (([r, s]) => `linear-gradient(90deg, ${night} ${pct(r - 60)}, ${dusk} ${pct(r)}, ${day} ${pct(r + 60)}, ${day} ${pct(s - 60)}, ${dusk} ${pct(s)}, ${night} ${pct(s + 60)})`)([minutesOf(sunrise), minutesOf(sunset)]);
  return [
    h('div', { class: 'track', style: { '--sky': sky } },
      data.automations.filter(a => a.today !== null).map(a => h('button', {
        class: 'mark' + (a.enabled ? '' : ' off'), 'data-key': a.id, title: `${homeTime(a.today)}  ${a.name}`, 'aria-label': `Edit ${a.name}, ${homeTime(a.today)}`,
        style: { left: pct(minutesOf(a.today)), '--c': actionColor(a.action) }, onclick: () => edit(a),
      })),
      h('div', { class: 'now', style: { left: pct(data.today.minutes) } })),
    h('div', { class: 'hours' }, ['12 AM', '6 AM', 'Noon', '6 PM', '12 AM'].map((t, i) => h('span', { style: { left: `${i * 25}%`, translate: `${i * -25}% 0` } }, t))),
    sunrise && h('p', { class: 'hint' }, `Today at home: sunrise ${homeTime(sunrise)}, sunset ${homeTime(sunset)}.`),
    awayFromHome() && h('p', { class: 'hint' }, `Automations use the time at home, which is ${homeTime(Date.now())} now (${zoneName()}). You can change this in Settings.`),
  ];
}

function drawAutomations() {
  const trouble = data.scheduler?.error && h('p', { class: 'error' }, `${data.scheduler.error} Your automations still run.`);
  const wake = !data.automations.some(a => a.action.sunrise) && h('button', { class: 'wake', 'data-key': 'wake', onclick: () => editWake() }, 'Set up a wake-up');
  if (!data.automations.length) return [trouble, h('p', { class: 'empty' }, 'No automations yet. Try lamps on at sunset, or a wake-up that brightens like a sunrise.'), wake];
  return [trouble, wake, ...data.automations.map(a => h('div', { class: 'auto' + (a.enabled ? '' : ' paused') },
    h('div', { class: 'when' }, whenGroups(a.trigger).flatMap(([at, days]) => [at, h('small', {}, days)])),
    h('div', { class: 'what' }, h('b', {}, a.name), h('small', {}, actionText(a.action)),
      h('small', {}, a.next ? `Next: ${homeTime(a.next, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Paused')),
    h('div', { class: 'actions' },
      h('button', { 'data-key': 'run' + a.id, onclick: () => act('POST', `/automations/${a.id}/run`, {}, `${a.name} started.`) }, 'Run now'),
      h('button', { 'data-key': 'edit' + a.id, onclick: () => edit(a) }, 'Edit'),
      h('input', {
        type: 'checkbox', class: 'switch', role: 'switch', 'data-key': 'on' + a.id, checked: a.enabled, 'aria-label': `${a.name} enabled`,
        onchange: e => act('PUT', `/automations/${a.id}`, { ...a, enabled: e.target.checked }),
      }))))];
}

// ---- Dialogs ----
function openDialog(id, title, ...body) {
  const d = $(id);
  d.replaceChildren(h('h2', { id: `${id}-title` }, title), ...body.flat().filter(Boolean));
  if (!d.open) d.showModal();
  return d;
}
const closeButton = id => h('button', { type: 'button', onclick: () => $(id).close() }, 'Cancel');

const edit = a => a.action.sunrise ? editWake(a) : editAutomation(a);

// What a look comes to, so two with the same name can be told apart.
function lookText(l) {
  const on = Object.values(l.lights).filter(s => s.power), white = on.filter(s => s.mode === 'white').map(s => s.kelvin);
  const span = (v, unit) => `${[...new Set([Math.min(...v), Math.max(...v)])].join('–')}${unit}`;
  return `${l.name} (${white.length === on.length ? span(white, ' K') : 'colors'}, ${span(on.map(s => s.brightness ?? 100), '%')})`;
}

// A wake-up: a time for each day, and the look it slowly rises to.
function editWake(existing) {
  const START = 'Getting ready', a = existing?.action, t = existing?.trigger ?? { time: '07:30', days: [0, 1, 2, 3, 4, 5, 6] };
  let usual = t.time;
  const looks = [...data.looks, ...(a?.look && !data.looks.some(l => l.id === a.lookId) ? [a.look] : [])].filter(l => Object.values(l.lights).some(s => s.power));
  const error = h('p', { class: 'error', role: 'alert' }), save = h('button', { class: 'primary' }, 'Save');
  const lasts = h('select', { onchange: () => tell() }, [...new Set([5, 10, 15, 20, 30, 45, 60, a?.fadeMinutes ?? 30])].sort((x, y) => x - y)
    .map(m => h('option', { value: m, selected: m === (a?.fadeMinutes ?? 30) }, `${m} min`)));
  const ends = h('select', {}, looks.map(l => h('option', { value: l.id }, lookText(l))), data.starters.includes(START) && h('option', { value: '' }, `${START} (2800 K, 60–100%)`));
  ends.value = a?.lookId ?? looks.find(l => l.name === START)?.id ?? '';
  const full = h('p', { class: 'hint' }), tell = () => { full.textContent = `Your lights are fully up ${lasts.value} minutes after each start.`; };
  tell();
  // Changed in place: redrawing would close the iPhone's time picker.
  const rows = DAYS.map((name, d) => {
    const on = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: t.days.includes(d), 'aria-label': `Wake up on ${name}`, onchange: () => row.show() });
    const at = h('input', { type: 'time', required: true, value: t.times?.[d] ?? t.time, 'aria-label': `${name} time` });
    const row = { d, on, at, box: h('div', { class: 'wake-day' }, on, h('b', {}, name), at), show() { at.disabled = !on.checked; } };
    row.show();
    return row;
  });
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    save.disabled = true;
    try {
      latest++;
      let lookId = ends.value;
      if (!lookId) lookId = (await api('POST', '/looks/starters', { name: START })).looks.find(l => l.name === START).id;
      show(await api(existing ? 'PUT' : 'POST', '/automations' + (existing ? `/${existing.id}` : ''), {
        name: existing?.name ?? 'Wake up', enabled: existing?.enabled ?? true,
        trigger: { type: 'time', time: usual, days: rows.filter(r => r.on.checked).map(r => r.d), times: Object.fromEntries(rows.map(r => [r.d, r.at.value || usual])) },
        action: { kind: 'look', lookId, sunrise: true, fadeMinutes: +lasts.value },
      }));
      $('editor').close();
      toast('Wake-up saved.');
    } catch (err) { error.textContent = err.message; }
    save.disabled = false;
  } },
  h('p', { class: 'hint' }, 'Starts as a faint ember glow, then slowly brightens and whitens to the look you choose.'),
  h('fieldset', {}, h('legend', {}, 'Starts at'),
    h('div', { class: 'row' }, h('label', {}, 'Usual time ', h('input', { type: 'time', required: true, value: usual, onchange: e => {
      if (!e.target.value) return;
      for (const r of rows) if (r.at.value === usual) r.at.value = e.target.value;
      usual = e.target.value;
    } }))),
    h('div', { class: 'wake-days' }, rows.map(r => r.box)), full),
  h('fieldset', {}, h('legend', {}, 'Sunrise'),
    h('div', { class: 'row' }, h('label', {}, 'Lasts ', lasts)), h('div', { class: 'row' }, h('label', { class: 'ends' }, 'Ends on ', ends))), error,
  h('div', { class: 'foot' },
    existing && h('button', { type: 'button', class: 'danger', onclick: e => confirmClick(e.currentTarget, 'Confirm delete', async () => {
      if (await act('DELETE', `/automations/${existing.id}`, {}, `${existing.name} deleted.`)) $('editor').close();
    }) }, 'Delete'),
    closeButton('editor'), save));
  openDialog('editor', 'Wake up', form);
}

function editAutomation(existing) {
  const first = data.lights.filter(l => selected.has(l.id));
  const draft = existing ? structuredClone(existing) : {
    name: '', enabled: true, trigger: { type: 'time', time: '18:00', days: [0, 1, 2, 3, 4, 5, 6] },
    action: { kind: 'set', deviceIds: first.map(l => l.id), setting: { power: true, brightness: 70, mode: 'white', kelvin: 2700 } },
  };
  // Lights that no longer exist cannot be shown, so they are dropped on save.
  if (draft.action.deviceIds) draft.action.deviceIds = draft.action.deviceIds.filter(id => data.lights.some(l => l.id === id));
  const t = draft.trigger, when = h('div'), what = h('div'), error = h('p', { class: 'error', role: 'alert' });

  const keepFocus = (box, ...kids) => {
    const key = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    box.replaceChildren(...kids.flat().filter(Boolean));
    if (key) [...box.querySelectorAll('[data-key]')].find(x => x.dataset.key === key)?.focus();
  };
  const drawWhen = () => keepFocus(when, h('div', { class: 'row' },
    segments('When', [['time', 'Time'], ['sunrise', 'Sunrise'], ['sunset', 'Sunset']], t.type, type => {
      t.type = type; t.time ??= '18:00'; t.offset ??= 0; drawWhen();
    }),
    t.type === 'time'
      ? h('input', { type: 'time', 'aria-label': 'Time', value: t.time, required: true, onchange: e => { t.time = e.target.value; } })
      : h('select', { 'aria-label': 'Offset', onchange: e => { t.offset = +e.target.value; } },
        [...new Set([-120, -90, -60, -45, -30, -15, 0, 15, 30, 45, 60, 90, 120, t.offset])].sort((a, b) => a - b).map(m =>
          h('option', { value: m, selected: m === t.offset }, m === 0 ? `At ${t.type}` : `${Math.abs(m)} min ${m < 0 ? 'before' : 'after'}`)))));

  const elsewhere = data.lights.filter(l => !inRoom(l));
  let elsewhereOpen = false;
  const pickLight = (a, l) => h('label', {}, h('input', {
    type: 'checkbox', 'data-key': 'pick' + l.id, checked: a.deviceIds.includes(l.id),
    onchange: e => { a.deviceIds = e.target.checked ? [...a.deviceIds, l.id] : a.deviceIds.filter(x => x !== l.id); drawWhat(); },
  }), l.name);
  const wholeCeiling = a => {
    const all = ceiling().map(l => l.id), n = all.filter(id => a.deviceIds.includes(id)).length;
    if (all.length < 2) return null;
    const box = h('input', { type: 'checkbox', 'data-key': 'pick-ceiling', checked: n === all.length, onchange: e => {
      a.deviceIds = a.deviceIds.filter(id => !all.includes(id)).concat(e.target.checked ? all : []);
      drawWhat();
    } });
    box.indeterminate = n > 0 && n < all.length;
    return h('label', {}, box, 'Whole ceiling');
  };
  const drawWhat = () => {
    const a = draft.action;
    const kind = (data.looks.length > 0 || a.kind === 'look') && h('div', { class: 'row' }, segments('Action', [['set', 'Set lights'], ['look', 'Use a look']], a.kind, k => {
      draft.action = k === 'look' ? { kind: 'look', lookId: (data.looks[0] ?? existing.action.look)?.id }
        : { kind: 'set', deviceIds: first.map(l => l.id), setting: { power: true, brightness: 70, mode: 'white', kelvin: 2700 } };
      drawWhat();
    }));
    if (a.kind === 'look') {
      const select = h('select', { 'aria-label': 'Look', onchange: e => { a.lookId = e.target.value; } }, [...data.looks, ...(a.look && !data.looks.some(l => l.id === a.lookId) ? [a.look] : [])].map(l => h('option', { value: l.id }, l.name)));
      select.value = a.lookId;
      return keepFocus(what, kind, h('div', { class: 'row' }, select));
    }
    const s = a.setting, lights = data.lights.filter(l => a.deviceIds.includes(l.id)), modes = [...modesFor(lights), ...(s.mode === 'sunrise' ? [['sunrise', 'Sunrise']] : []), [undefined, 'Keep color']];
    if (s.power && !modes.some(([m]) => m === s.mode)) s.mode = modes[0][0];
    if (s.mode === 'white') s.kelvin ??= 2700;
    if (s.mode === 'sunrise') {
      if (!(s.kelvin >= 2000 && s.kelvin <= 5000)) s.kelvin = 2700;
      if (!(a.fadeMinutes >= 5)) a.fadeMinutes = 30;
    }
    if (s.mode === 'color') s.color ??= '#ff9d2e';
    const pick = v => { if (v.mode === 'sunrise' && s.mode !== 'sunrise') Object.assign(s, { kelvin: 2700, brightness: 60 }); Object.assign(s, v); drawWhat(); };
    const sample = s.mode === 'color' && h('span', { class: 'swatch', style: { '--c': s.color }, title: 'Chosen color' });
    keepFocus(what, kind,
      h('div', { class: 'row checks' }, wholeCeiling(a), data.lights.filter(inRoom).sort(byPlace).map(l => pickLight(a, l))),
      elsewhere.length > 0 && h('details', { class: 'others', open: elsewhereOpen || elsewhere.some(l => a.deviceIds.includes(l.id)), ontoggle: e => { elsewhereOpen = e.target.open; } },
        h('summary', {}, 'Lights in other rooms'), h('div', { class: 'checks' }, elsewhere.map(l => pickLight(a, l)))),
      h('div', { class: 'row' }, segments('Turn', [[true, 'On'], [false, 'Off']], s.power, power => {
        a.setting = power ? { power, brightness: 70, mode: 'white', kelvin: 2700 } : { power }; drawWhat();
      })),
      s.power && lights.length > 0 && [
        h('div', { class: 'row' }, slider('Brightness', { min: 1, max: 100, value: s.brightness ?? 100 }, b => `${b}%`, v => { s.brightness = v; })),
        h('div', { class: 'row' }, segments('Light type', modes, s.mode, mode => pick({ mode })), sample, s.mode && modeControl(s.mode, s, lights, pick)),
      ],
      h('div', { class: 'row' }, h('label', {}, s.mode === 'sunrise' ? 'Sunrise lasts ' : s.power ? 'Fade over ' : 'Fade out over ', h('select', { 'data-key': 'fade', onchange: e => { a.fadeMinutes = +e.target.value; } },
        [...new Set([0, 1, 5, 10, 15, 20, 30, 45, 60, a.fadeMinutes ?? 0])].filter(m => s.mode !== 'sunrise' || m >= 5).sort((x, y) => x - y).map(m =>
          h('option', { value: m, selected: m === (a.fadeMinutes ?? 0) }, m ? `${m} min` : 'No fade'))))));
  };
  drawWhen(); drawWhat();

  const save = h('button', { class: 'primary' }, 'Save');
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    save.disabled = true;
    try {
      latest++;
      show(await api(existing ? 'PUT' : 'POST', '/automations' + (existing ? `/${existing.id}` : ''), draft));
      $('editor').close();
      toast(`${draft.name} saved.`);
    } catch (err) { error.textContent = err.message; }
    save.disabled = false;
  } },
  h('label', { class: 'field' }, h('span', {}, 'Name'), h('input', { value: draft.name, required: true, maxlength: 60, placeholder: 'Evening lamps', oninput: e => { draft.name = e.target.value; } })),
  h('fieldset', {}, h('legend', {}, 'When'), when),
  h('fieldset', {}, h('legend', {}, 'Days'), h('div', { class: 'checks' }, DAYS.map((name, i) => h('label', {}, h('input', {
    type: 'checkbox', checked: t.days.includes(i),
    onchange: e => { t.days = (e.target.checked ? [...t.days, i] : t.days.filter(d => d !== i)).sort(); },
  }), name)))),
  h('fieldset', {}, h('legend', {}, 'What happens'), what), error,
  h('div', { class: 'foot' },
    existing && h('button', { type: 'button', class: 'danger', onclick: e => confirmClick(e.currentTarget, 'Confirm delete', async () => {
      if (await act('DELETE', `/automations/${existing.id}`, {}, `${existing.name} deleted.`)) $('editor').close();
    }) }, 'Delete'),
    closeButton('editor'), save));
  openDialog('editor', existing ? 'Edit automation' : 'New automation', form);
}

function openConnect() {
  if (data.connected) {
    return openDialog('connect', 'Connected to Govee',
      h('p', {}, `The dashboard found ${data.lights.length} light${data.lights.length === 1 ? '' : 's'} in your Govee account.`),
      h('div', { class: 'foot' }, h('button', { type: 'button', onclick: async () => { if (await act('POST', '/practice', {}, 'Using practice lights.')) $('connect').close(); } }, 'Use practice lights'),
        h('button', { class: 'primary', type: 'button', onclick: () => $('connect').close() }, 'Done')));
  }
  const error = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary' }, 'Connect');
  const connect = async key => {
    go.disabled = true; error.textContent = '';
    try {
      latest++;
      selected = null;
      show(await api('POST', '/connect', key ? { key } : {}));
      $('connect').close();
      toast(`Connected. Found ${data.lights.length} light${data.lights.length === 1 ? '' : 's'}.`);
    } catch (e) { error.textContent = e.message; }
    go.disabled = false;
  };
  const input = h('input', { type: 'password', autocomplete: 'off', required: true });
  openDialog('connect', 'Connect your Govee lights', data.hasKey
    ? [h('p', {}, 'Your API key is already saved on this Mac.'), error, h('div', { class: 'foot' }, closeButton('connect'), h('button', { class: 'primary', onclick: () => connect() }, 'Use my real lights'))]
    : h('form', { onsubmit: e => { e.preventDefault(); connect(input.value); } },
      h('p', {}, 'This works from anywhere. You do not need to be on your home wifi.'),
      h('ol', {}, h('li', {}, 'In the Govee Home app, open your profile, then Settings.'), h('li', {}, 'Choose Apply for API Key and submit the short form.'), h('li', {}, 'Paste the key Govee sends you here.')),
      h('label', { class: 'field' }, h('span', {}, 'Govee API key'), input, h('span', { class: 'hint' }, `Saved only on this ${solo ? 'phone' : 'Mac'}, and sent only to Govee.`)),
      error, h('div', { class: 'foot' }, closeButton('connect'), go)));
}

function drawPhone() {
  const p = data.phone, close = h('button', { type: 'button', onclick: () => $('phone').close() }, 'Close');
  const title = h('h2', { id: 'phone-title' }, 'Use Home Lights on your phone');
  if (!p.on) return [title,
    h('p', {}, 'This lets phones on the same wifi open the dashboard after they enter a code. Your Mac needs to be awake and running the dashboard.'),
    h('p', { class: 'hint' }, 'Use it on wifi you trust, such as home. Phones cannot see or change your Govee key.'),
    h('div', { class: 'foot' }, close, h('button', { class: 'primary', type: 'button', 'data-key': 'on', onclick: async () => {
      if (await act('POST', '/phone', { on: true })) act('POST', '/phone/code');
    } }, 'Turn on phone access'))];
  const picture = h('canvas', { role: 'img', 'aria-label': `QR code for ${p.url}` });
  const fits = drawQr(picture, p.url);
  return [title, h('div', { class: 'phone-steps' }, fits && picture, h('ol', {},
    h('li', {}, 'Scan this with your phone’s camera, or go to ', h('b', {}, p.url), p.backup && h('span', { class: 'hint' }, ` (if that does not open, try ${p.backup})`)),
    h('li', {}, 'Add the page to your Home Screen, then open it from there.'),
    h('li', {}, 'Enter this code:', p.code
      ? [h('div', { class: 'code' }, p.code.value.replace(/(...)/, '$1 ')), h('span', { class: 'hint' }, `Works until ${new Date(p.code.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)]
      : [' ', h('button', { type: 'button', 'data-key': 'code', onclick: () => act('POST', '/phone/code') }, 'Get a code')]))),
  p.devices.length > 0 && [h('h3', {}, 'Paired phones'), p.devices.map(d => h('div', { class: 'row paired' },
    h('span', {}, `${d.name}, paired ${new Date(d.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`),
    h('button', { type: 'button', 'data-key': d.id, onclick: e => confirmClick(e.currentTarget, 'Confirm remove', () => act('POST', '/phone/forget', { id: d.id }, `${d.name} removed.`)) }, 'Remove')))],
  h('div', { class: 'foot' }, h('button', { type: 'button', class: 'danger', 'data-key': 'off', onclick: () => act('POST', '/phone', { on: false }, 'Phone access is off.') }, 'Turn off phone access'), close)].flat(2);
}
function openPhone() {
  $('phone').showModal();
  delete drawn.phone;
  section('phone', data.phone, drawPhone);
  if (data.phone.on && !data.phone.code) act('POST', '/phone/code');
}

// Loads the room file made on the Mac into the phone app.
function chooseRoom() {
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Room file', onchange: async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      myRoom.save(await file.text());
      location.reload(); // Draws the new room
    } catch (e) { $('room-error').textContent = e.message; }
    input.value = '';
  } });
  return [input, h('button', { type: 'button', onclick: () => { $('room-error').textContent = ''; input.click(); } }, myRoom.loaded ? 'Update my room' : 'Use my room'),
    h('p', { class: 'hint' }, myRoom.loaded ? 'Your room is saved only on this phone.' : 'Choose my-room.json, the file made on your Mac. Your room is saved only on this phone.'),
    h('p', { id: 'room-error', class: 'error', role: 'alert' }),
    myRoom.loaded && h('button', { type: 'button', onclick: e => confirmClick(e.currentTarget, 'Confirm remove room', () => { myRoom.remove(); location.reload(); }) }, 'Go back to the sample room')];
}

function openSettings() {
  if (solo) return openDialog('settings', 'Settings',
    data.connected && h('p', { class: 'hint' }, data.scheduler.connected ? 'This phone and your scheduler each keep a copy of your Govee key.' : 'Your Govee key is saved only on this phone.'),
    h('div', { class: 'stack' },
      h('button', { type: 'button', onclick: async () => { if (await act('POST', '/refresh', {}, 'Lights updated.')) $('settings').close(); } }, 'Find lights again'),
      data.connected && h('button', { type: 'button', onclick: () => { placingAll = true; $('settings').close(); show(data); scrollTo(0, 0); } }, 'Change places'),
      chooseRoom(),
      data.scheduler.ready && h('button', { type: 'button', onclick: () => openHome('Home time and place') }, 'Home time and place'),
      data.scheduler.connected && h('button', { type: 'button', onclick: e => confirmClick(e.currentTarget, 'Confirm disconnect', async () => {
        if (await act('POST', '/scheduler/forget', {}, 'Disconnected. Your automations still run.')) $('settings').close();
      }) }, 'Disconnect scheduler'),
      data.connected && h('button', { type: 'button', class: 'danger', onclick: e => confirmClick(e.currentTarget, 'Confirm remove key', async () => {
        selected = null;
        if (await act('POST', '/forget-key', {}, 'Key removed from this phone.')) $('settings').close();
      }) }, 'Remove Govee key')),
    h('div', { class: 'foot' }, h('button', { type: 'button', class: 'primary', onclick: () => $('settings').close() }, 'Done')));
  openHome('Settings', [h('button', { type: 'button', style: { 'margin-right': 'auto' }, onclick: async () => { if (await act('POST', '/refresh', {}, 'Lights updated.')) $('settings').close(); } }, 'Find lights again'),
    data.connected && h('button', { type: 'button', onclick: () => { placingAll = true; $('settings').close(); show(data); scrollTo(0, 0); } }, 'Change places')]);
}
function openHome(title, buttons = []) {
  const s = data.settings, error = h('p', { class: 'error', role: 'alert' });
  const num = (name, value) => h('input', { name, type: 'number', step: 'any', required: true, value });
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    const f = new FormData(form);
    try {
      latest++;
      show(await api('PUT', '/settings', { lat: Number(f.get('lat')), lon: Number(f.get('lon')), tz: f.get('tz') }));
      $('settings').close();
      toast('Settings saved.');
    } catch (err) { error.textContent = err.message; }
  } },
  h('p', { class: 'hint' }, 'Your home location sets sunrise, sunset and the clock for automations. City-level is close enough.'),
  h('label', { class: 'field' }, h('span', {}, 'Latitude'), num('lat', s.lat)),
  h('label', { class: 'field' }, h('span', {}, 'Longitude'), num('lon', s.lon)),
  h('label', { class: 'field' }, h('span', {}, 'Time zone'), h('select', { name: 'tz' }, Intl.supportedValuesOf('timeZone').map(z => h('option', { value: z, selected: z === s.tz }, z)))),
  error,
  h('div', { class: 'foot' }, buttons, closeButton('settings'), h('button', { class: 'primary' }, 'Save settings')));
  openDialog('settings', title, form);
}

$('connection').onclick = openConnect;
$('open-settings').onclick = openSettings;
$('open-phone').onclick = openPhone;
$('new-automation').onclick = () => editAutomation();
$('save-look').onsubmit = async e => {
  e.preventDefault();
  const input = e.target.elements.name;
  if (await act('POST', '/looks', { name: input.value }, `${input.value} saved.`)) input.value = '';
};

load();
addEventListener('schedule', load); // The phone app has heard from the scheduler
setInterval(() => { if (!document.hidden) load(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
