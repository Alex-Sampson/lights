// Talks to the online scheduler, which runs automations while the phone is
// asleep. The lights themselves are still controlled straight from the phone.
import { BadInput } from './validate.js';

const SAVED = 'home-lights-scheduler', FRESH = 20000;

// The link has the address, then the private code after the #.
function readLink(text) {
  let url;
  try { url = new URL(String(text).trim()); } catch { url = null; }
  const ours = url && (url.protocol === 'https:' && url.hostname.endsWith('.workers.dev') || url.hostname === 'localhost');
  const code = url?.hash.slice(1);
  if (!ours || !/^[\w-]{20,100}$/.test(code)) throw new BadInput('That is not a scheduler link. Copy the whole link from your Mac, then paste it here.');
  return { origin: url.origin, code };
}

export class Scheduler {
  constructor() {
    try { this.link = JSON.parse(localStorage.getItem(SAVED)); } catch { this.link = null; }
    Object.assign(this, { view: null, error: null, readAt: 0, latest: 0 });
  }

  get connected() { return Boolean(this.link); }

  async send(method, path, body, link = this.link) {
    let res, out;
    try {
      res = await fetch(link.origin + path, {
        method, headers: { Authorization: `Bearer ${link.code}`, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000), cache: 'no-store',
      });
      out = await res.json();
    } catch {
      throw new BadInput('Could not reach the scheduler. Check your internet connection, then try again.');
    }
    if (!res.ok) throw new BadInput(out.error ?? 'The scheduler had a problem. Try again.');
    return out;
  }

  // Saves a change, and shows the scheduler's own copy of the result.
  async change(method, path, body = {}) {
    if (!this.link) throw new BadInput('Connect the scheduler first.');
    const mine = ++this.latest, view = await this.send(method, path, body);
    if (mine === this.latest) Object.assign(this, { view, error: null, readAt: Date.now() });
  }

  // True if it asked, so there may be something new to show.
  async refresh() {
    if (!this.link || Date.now() - this.readAt < FRESH) return false;
    this.readAt = Date.now();
    const mine = this.latest;
    try {
      const view = await this.send('GET', '/schedule');
      if (mine === this.latest) Object.assign(this, { view, error: null });
    } catch (e) { if (mine === this.latest) this.error = e.message; }
    return true;
  }

  async connect(text, places) {
    const link = readLink(text), view = await this.send('POST', '/connect', { places }, link);
    localStorage.setItem(SAVED, JSON.stringify(link));
    this.latest++;
    Object.assign(this, { link, view, error: null, readAt: Date.now() });
  }

  forget() {
    localStorage.removeItem(SAVED);
    this.latest++;
    Object.assign(this, { link: null, view: null, error: null });
  }
}
