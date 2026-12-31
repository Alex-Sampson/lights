// Holds the lights, looks and automations, whichever backend is connected.
import { commands } from './govee.js';
import { chosen, glow, kindOf, sunriseAt, toBulb, whiteFrom } from './bulbs.js';
import { BadInput } from './validate.js';
import { PLACES, PRACTICE, guessPlaces, offerPlaces } from './places.js';
import { STARTERS } from './starters.js';
import { addDays, nextOccurrence, occurrence, sunTimes, zoneParts } from './time.js';

// Reading state costs one Govee request per light. Once a minute, and only
// while the dashboard is open, keeps all-day use modest.
const STATE_TTL = 60000;
const RETRY = 10000; // When Govee could not be reached at all
const OTHER_ROOMS_TTL = 10 * 60000; // Lights outside this room are checked less often
// If the Mac was asleep, an automation still runs when it wakes this soon after.
export const GRACE = 10 * 60000;
const FADE_STEP = 5000;

// A light in a look that a wake-up rises to.
export const rising = s => s.power && s.mode === 'white' ? { ...s, mode: 'sunrise' } : s;

export class Home {
  constructor(store, backend, { now = Date.now, fadeStep = FADE_STEP } = {}) {
    Object.assign(this, { store, now, fadeStep });
    this.lastTick = now();
    this.use(backend, []);
  }

  use(backend, devices) {
    for (const f of this.fades?.values() ?? []) clearTimeout(f.timer);
    this.backend = backend;
    this.devices = devices;
    this.states = new Map();
    this.scenes = new Map();
    this.sent = new Map();
    this.fades = new Map();
    this.error = null;
    this.refreshedAt = 0;
    for (const d of devices) this.store.knownDevices[d.id] = d.name;
    this.store.save();
  }

  placeOf(id) {
    return id.startsWith(PRACTICE) ? id.slice(PRACTICE.length) : this.store.places[id] ?? null;
  }

  kind(d) {
    return kindOf(d.sku, this.placeOf(d.id));
  }

  inRoom(d) {
    return Boolean(PLACES[this.placeOf(d.id)]);
  }

  nameOf(id) {
    return PLACES[this.placeOf(id)] ?? this.devices.find(d => d.id === id)?.name ?? this.store.knownDevices[id] ?? 'Unknown light';
  }

  // The connected light an id stands for: itself, or what now sits in its place.
  resolve(id) {
    if (this.devices.some(d => d.id === id)) return id;
    const place = this.placeOf(id);
    return (PLACES[place] && this.devices.find(d => this.placeOf(d.id) === place)?.id) ?? id;
  }

  setPlaces(map) {
    for (const [id, place] of Object.entries(map)) {
      if (this.device(id).id.startsWith(PRACTICE)) throw new BadInput('Practice lights cannot be moved.');
      if (place !== 'other' && !PLACES[place]) throw new BadInput('Choose where each light is.');
    }
    const next = { ...this.store.places, ...map };
    const used = this.devices.map(d => next[d.id]).filter(p => PLACES[p]);
    const twice = used.find((p, i) => used.indexOf(p) !== i);
    if (twice) throw new BadInput(`Two lights are set to ${PLACES[twice]}. Choose a different place for one of them.`);
    this.store.places = next;
    this.store.save();
  }

  // Flash one light, then put it back as it was.
  async identify(id) {
    const d = this.device(id);
    const { power } = await this.backend.getState(d);
    for (const on of [!power, power, !power, power]) {
      await this.backend.control(d, commands.power(on));
      await new Promise(r => setTimeout(r, 900));
    }
  }

  device(id) {
    const d = this.devices.find(x => x.id === this.resolve(id));
    if (!d) throw new BadInput('That light is not connected.');
    return d;
  }

  async refresh(force = false) {
    if (!force && this.now() - this.refreshedAt < STATE_TTL) return;
    this.refreshedAt = this.now();
    const { backend } = this;
    try {
      if (!this.devices.length) this.use(backend, await backend.listDevices());
      this.refreshedAt = this.now();
      const asked = this.now();
      const due = this.devices.filter(d => force || this.inRoom(d) || !(asked - this.states.get(d.id)?.readAt < OTHER_ROOMS_TTL));
      const results = await Promise.allSettled(due.map(async d => {
        const s = await backend.getState(d);
        const old = this.states.get(d.id);
        // A command sent just before or during this request is newer than its answer.
        if (this.backend !== backend || old?.changedAt > asked - 5000) return;
        const last = this.sent.get(d.id);
        if (s.mode === 'color') Object.assign(s, last?.sent === s.color ? last.patch : chosen(d, s.color, this.store.colors ?? [], this.kind(d)));
        // Govee reports a scene only as a color, so remember the one we set.
        if (old?.mode === 'scene' && s.power) Object.assign(s, { mode: 'scene', scene: old.scene });
        this.states.set(d.id, { ...s, readAt: asked });
      }));
      this.error = results.find(r => r.status === 'rejected')?.reason.message ?? null;
    } catch (e) {
      this.error = e.message;
      this.refreshedAt = this.now() - STATE_TTL + RETRY;
    }
  }

  async listScenes(id) {
    const d = this.device(id);
    id = d.id;
    if (!d.supports.scenes) return [];
    if (!this.scenes.has(id)) this.scenes.set(id, await this.backend.listScenes(d));
    return this.scenes.get(id);
  }

  async send(d, patch, ...caps) {
    for (const cap of caps) await this.backend.control(d, cap);
    this.states.set(d.id, { online: true, ...this.states.get(d.id), ...patch, changedAt: this.now() });
  }

  // Corrected for this kind of bulb, and remembered so it reads back as what was chosen.
  async sendColor(d, patch, hex) {
    const sent = toBulb(this.kind(d), hex);
    await this.send(d, patch, commands.color(sent));
    this.sent.set(d.id, { sent, patch });
  }

  setWhite(d, kelvin) {
    if (d.supports.color && kelvin < whiteFrom(d)) return this.sendColor(d, { mode: 'white', kelvin }, glow(kelvin));
    return this.send(d, { mode: 'white', kelvin }, commands.kelvin(kelvin));
  }

  cancelFade(id) {
    clearTimeout(this.fades.get(id)?.timer);
    this.fades.delete(id);
  }

  async apply(id, setting, fadeMinutes = 0) {
    const d = this.device(id);
    id = d.id;
    this.cancelFade(id);
    let state = this.states.get(id);
    if (fadeMinutes && d.supports.brightness) {
      state = await this.backend.getState(d).catch(() => state);
    }
    if (setting.power === false) {
      if (fadeMinutes && state?.power && d.supports.brightness) {
        return this.fade(d, state.brightness ?? 100, 1, fadeMinutes, () => this.send(d, { power: false }, commands.power(false)));
      }
      return this.send(d, { power: false }, commands.power(false));
    }

    const fading = fadeMinutes && d.supports.brightness;
    const rise = setting.mode === 'sunrise' && { kelvin: setting.kelvin, brightness: setting.brightness ?? 100 };
    const from = state?.power && !rise ? state.brightness ?? 1 : 1;
    // Dimmed first: a light that is off comes on at that level, with no flash at its last one.
    if (fading) await this.send(d, { brightness: from }, commands.brightness(from));
    if (!state?.power) await this.send(d, { power: true }, commands.power(true));
    if (rise && fading) {
      const { kelvin } = sunriseAt(d, 0, rise);
      if (kelvin) await this.setWhite(d, kelvin);
      return this.fade(d, from, rise.brightness, fadeMinutes, null, rise);
    }
    if (rise) setting = { ...setting, mode: 'white' };

    if (setting.mode === 'white' && d.supports.white) {
      const { min, max } = d.supports.white;
      const kelvin = Math.min(max, Math.max(min, setting.kelvin));
      await this.setWhite(d, kelvin);
    } else if (setting.mode === 'color' && d.supports.color) {
      await this.sendColor(d, { mode: 'color', color: setting.color }, setting.color);
    } else if (setting.mode === 'scene') {
      const scene = (await this.listScenes(id)).find(s => s.name === setting.scene);
      if (!scene) throw new BadInput(`${this.nameOf(id)} does not have the scene “${setting.scene}”.`);
      await this.send(d, { mode: 'scene', scene: scene.name }, commands.scene(scene));
    }

    if (fading) return this.fade(d, from, setting.brightness ?? 100, fadeMinutes);
    if (setting.brightness && d.supports.brightness) {
      await this.send(d, { brightness: setting.brightness }, commands.brightness(setting.brightness));
    }
  }

  // Works from elapsed time, so a fade catches up after a delay.
  fade(d, from, to, minutes, done, rise) {
    const start = this.now(), length = minutes * 60000;
    const run = { to, endsAt: start + length };
    this.fades.set(d.id, run);
    let last = from, white = null;
    const step = async () => {
      const part = Math.min(1, (this.now() - start) / length);
      const { level, kelvin } = rise ? sunriseAt(d, part, rise) : { level: Math.round(from + (to - from) * part) };
      try {
        if (level !== last) await this.send(d, { brightness: level }, commands.brightness(level));
        last = level;
        if (kelvin && kelvin !== white && this.fades.get(d.id) === run) await this.setWhite(d, kelvin);
        white = kelvin;
        if (this.fades.get(d.id) !== run) return;
        if (part === 1) {
          this.fades.delete(d.id);
          await done?.();
          return;
        }
      } catch (e) {
        if (part === 1 || this.now() > start + length) {
          this.fades.delete(d.id);
          this.store.note(`${this.nameOf(d.id)}: fade did not finish. ${e.message}`, false);
          return;
        }
      }
      if (this.fades.get(d.id) === run) run.timer = setTimeout(step, this.fadeStep);
    };
    run.timer = setTimeout(step, this.fadeStep);
  }

  // Applies to every light, then reports all failures together.
  async applyMany(pairs, fadeMinutes) {
    if (!this.devices.length) await this.refresh(true); // For example, offline at launch.
    const results = await Promise.allSettled(pairs.map(([id, s]) => this.apply(id, s, fadeMinutes)));
    const failed = results.flatMap((r, i) => r.status === 'rejected'
      ? [`${this.nameOf(pairs[i][0])}: ${r.reason.message}`] : []);
    if (failed.length) throw new BadInput(failed.join(' '));
  }

  applyLook(id, { sunrise, fadeMinutes } = {}) {
    const look = this.store.looks.find(l => l.id === id);
    if (!look) throw new BadInput('That look no longer exists.');
    return this.applyMany(Object.entries(look.lights).map(([l, s]) => [l, sunrise ? rising(s) : s]), fadeMinutes);
  }

  captureLook(name) {
    const lights = {};
    for (const d of this.devices.filter(x => this.inRoom(x))) {
      const s = this.states.get(d.id);
      if (!s) continue;
      const { power, brightness, mode, kelvin, color, scene } = s;
      lights[d.id] = !power ? { power }
        : { power, brightness, mode, ...(mode === 'white' ? { kelvin } : mode === 'color' ? { color } : mode === 'scene' ? { scene } : {}) };
    }
    if (!Object.keys(lights).length) throw new BadInput('There are no lights in this room to save yet.');
    const look = { id: crypto.randomUUID(), name, lights };
    this.store.looks.push(look);
    this.store.save();
    return look;
  }

  // Adds the looks to start from, or just one, for the lights in this room.
  addStarters(only) {
    const room = this.devices.filter(d => this.inRoom(d)), { looks } = this.store;
    if (!room.length) throw new BadInput('There are no lights in this room yet.');
    for (const { name, ...places } of STARTERS) {
      if (looks.some(l => l.name === name) || (only && only !== name)) continue;
      const lights = Object.fromEntries(room.map(d => [d.id, { ...places[this.placeOf(d.id).split('-')[0]] }]));
      looks.push({ id: crypto.randomUUID(), name, lights });
    }
    this.store.save();
  }

  async run(automation, late = false) {
    const { action } = automation;
    try {
      if (action.kind === 'look') await this.applyLook(action.lookId, action);
      else await this.applyMany(action.deviceIds.map(id => [id, action.setting]), action.fadeMinutes);
      this.store.note(`${automation.name} ran${late ? ' late, after the Mac woke' : ''}.`);
    } catch (e) {
      this.store.note(`${automation.name} had a problem. ${e.message}`, false);
      throw e;
    }
  }

  missed(automation) {
    this.store.note(`${automation.name} was missed because this Mac was asleep.`, false);
  }

  // Runs whatever came due since the last tick.
  async tick() {
    const from = Math.max(this.lastTick, this.now() - 2 * 86400000), now = this.now();
    this.lastTick = now;
    const home = this.store.settings;
    const due = [];
    for (const a of this.store.automations.filter(x => x.enabled)) {
      const first = zoneParts(from, home.tz);
      let latest = null;
      for (let i = -1; i <= 3; i++) {
        const at = occurrence(a, addDays(first, i), home);
        if (at !== null && at > from && at <= now) latest = at;
      }
      if (latest === null) continue;
      if (now - latest > GRACE) this.missed(a);
      else due.push({ a, at: latest });
    }
    // In time order, so the later of two automations wins.
    for (const { a, at } of due.sort((x, y) => x.at - y.at)) await this.run(a, now - at > 60000).catch(() => {});
  }

  view() {
    const { settings, automations, looks, log } = this.store;
    const now = this.now(), today = zoneParts(now, settings.tz);
    const ids = list => [...new Set(list.map(id => this.resolve(id)))];
    const taken = this.devices.map(d => this.placeOf(d.id)).filter(Boolean);
    const unplaced = this.devices.filter(d => !this.placeOf(d.id));
    const names = {};
    for (const a of automations) for (const id of ids(a.action.deviceIds ?? [])) names[id] = this.nameOf(id);
    return {
      now, today: { minutes: today.hh * 60 + today.mm }, settings,
      sun: sunTimes(today, settings), error: this.error, log, colors: this.store.colors, places: PLACES, names, suggested: guessPlaces(unplaced, taken), offers: offerPlaces(this.devices, id => this.placeOf(id)),
      starters: STARTERS.map(s => s.name).filter(n => !looks.some(l => l.name === n)),
      looks: looks.map(l => ({ ...l, lights: Object.fromEntries(Object.entries(l.lights).map(([id, s]) => [this.resolve(id), s])) })),
      lights: this.devices.map(d => ({
        ...d, name: this.nameOf(d.id), goveeName: d.name, place: this.placeOf(d.id), state: this.states.get(d.id) ?? null, fade: this.fades.has(d.id)
          ? { to: this.fades.get(d.id).to, endsAt: this.fades.get(d.id).endsAt } : null,
      })),
      automations: automations.map(a => ({
        ...a, action: a.action.deviceIds ? { ...a.action, deviceIds: ids(a.action.deviceIds) } : a.action,
        next: a.enabled ? nextOccurrence(a, now, settings) : null, today: occurrence(a, today, settings),
      })),
    };
  }
}
