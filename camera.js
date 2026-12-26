// Where the room is seen from, and how fingers move that.
export const VIEWS = { '3d': { yaw: -.66, pitch: .62 }, above: { yaw: 0, pitch: Math.PI / 2 } };
export const MAX_ZOOM = 4;
const LENS = 1 / Math.tan(.24);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function axes(yaw, pitch) {
  const s = Math.sin(yaw), c = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  return { fwd: [-s * cp, -sp, -c * cp], right: [c, 0, -s], up: [-s * sp, cp, -c * sp] };
}

export class Camera {
  constructor(room) {
    this.half = [room.w / 2, room.h / 2, room.d / 2];
    this.center = [room.w / 2, .95, room.d / 2];
    this.corners = [0, room.w].flatMap(x => [0, room.h].flatMap(y => [0, room.d].map(z => [x, y, z].map((v, i) => v - this.center[i]))));
    Object.assign(this, { ...VIEWS['3d'], zoom: 1, at: [...this.center], w: 1, h: 1 });
  }

  // Distance at which the whole room fits.
  fit(yaw) {
    const a = axes(yaw, this.pitch), aspect = this.w / this.h;
    return Math.max(...this.corners.map(p => Math.max(Math.abs(dot(p, a.right)) * LENS / aspect, Math.abs(dot(p, a.up)) * LENS) / .95 - dot(p, a.fwd)));
  }

  lens() {
    const a = axes(this.yaw, this.pitch), top = smooth(1.1, 1.5, this.pitch), scale = LENS * this.zoom;
    const dist = this.fit(Math.PI / 4) * (1 - top) + this.fit(this.yaw) * top;
    // unit: how far one pixel is, at the point being looked at
    return { ...a, top, zoom: [scale * this.h / this.w, scale], eye: this.at.map((v, i) => v - a.fwd[i] * dist), unit: 2 * dist / (this.h * scale) };
  }

  project(p, lens = this.lens()) {
    const q = p.map((v, i) => v - lens.eye[i]), z = dot(q, lens.fwd);
    return [(dot(q, lens.right) * lens.zoom[0] / z + 1) / 2 * this.w, (1 - dot(q, lens.up) * lens.zoom[1] / z) / 2 * this.h];
  }

  turn(yaw, pitch) {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, .16, Math.PI / 2);
  }

  // Two fingers go from one pair of points to another. What was between them stays between them.
  pinch([a0, b0], [a1, b1]) {
    const middle = (a, b) => [(a[0] + b[0]) / 2 - this.w / 2, (a[1] + b[1]) / 2 - this.h / 2];
    const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]), gap = (a, b) => Math.max(20, Math.hypot(b[0] - a[0], b[1] - a[1]));
    const m0 = middle(a0, b0), m1 = middle(a1, b1), before = this.lens();
    const held = this.at.map((v, i) => v + (before.right[i] * m0[0] - before.up[i] * m0[1]) * before.unit);
    const twist = angle(a1, b1) - angle(a0, b0);
    this.yaw += Math.atan2(Math.sin(twist), Math.cos(twist));
    this.zoom = clamp(this.zoom * gap(a1, b1) / gap(a0, b0), 1, MAX_ZOOM);
    const after = this.lens();
    this.at = held.map((v, i) => v - (after.right[i] * m1[0] - after.up[i] * m1[1]) * after.unit);
    this.keepInRoom();
  }

  // The closer in, the further from the middle you can look.
  keepInRoom() {
    const reach = 1 - 1 / this.zoom;
    this.at = this.at.map((v, i) => clamp(v, this.center[i] - this.half[i] * reach, this.center[i] + this.half[i] * reach));
  }

  // Moves part of the way to another view. True once there.
  toward(goal, part) {
    const near = (a, b) => Math.abs(a - b) < .002;
    for (const k of ['yaw', 'pitch', 'zoom']) this[k] += (goal[k] - this[k]) * part;
    this.at = this.at.map((v, i) => v + (goal.at[i] - v) * part);
    if (!['yaw', 'pitch', 'zoom'].every(k => near(this[k], goal[k])) || !this.at.every((v, i) => near(v, goal.at[i]))) return false;
    Object.assign(this, goal, { at: [...goal.at] });
    return true;
  }
}
