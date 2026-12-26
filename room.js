// Draws the room with WebGL. Every lamp lights the walls and furniture in its
// real color, with shadows from the larger furniture.
import { LAMPS, ORDER, ROOM, build, paintTexture } from './model.js';
import { Camera, VIEWS } from './camera.js';
import { linear } from './shapes.js';

const { groups, blockers } = build();
const FRAME = `uniform vec3 eye, right, up, fwd; uniform vec2 zoom;
vec4 view(vec3 p) { p -= eye; float z = dot(p, fwd); return vec4(dot(p, right) * zoom.x, dot(p, up) * zoom.y, (z * 40.5 - 40.) / 39.5, z); }`;

const SOLID_V = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in vec2 t; layout(location=4) in float l;
${FRAME}
out vec3 P, N, C; out vec2 T; flat out int L;
void main() { P = p; N = n; C = c; T = t; L = int(l + .5); gl_Position = view(p); }`;
const SOLID_F = `#version 300 es
precision highp float;
in vec3 P, N, C; in vec2 T; flat in int L; out vec4 o;
uniform vec3 la[7], lb[7], lc[7], le[7], fill, lo[${blockers.length}], hi[${blockers.length}];
uniform sampler2D tex; uniform float alpha;
float shade(vec3 from, vec3 dir, float far) {
  float s = 1.;
  for (int i = 0; i < ${blockers.length}; i++) {
    vec3 a = (lo[i] - from) / dir, b = (hi[i] - from) / dir, n = min(a, b), f = max(a, b);
    float t0 = max(max(max(n.x, n.y), n.z), 0.), t1 = min(min(min(f.x, f.y), f.z), far);
    // A grazing ray crosses little of the box, which softens the edge.
    s *= 1. - smoothstep(0., .14, t1 - t0);
  }
  return s;
}
void main() {
  vec3 n = normalize(N), base = T.x < 0. ? C : pow(texture(tex, T).rgb, vec3(2.2));
  vec3 light = mix(vec3(.05, .055, .07), vec3(.115, .13, .165), n.y * .5 + .5) + fill;
  for (int i = 0; i < 7; i++) {
    if (dot(lc[i], vec3(1)) < .002) continue;
    vec3 ab = lb[i] - la[i], q = la[i] + ab * clamp(dot(P - la[i], ab) / max(dot(ab, ab), 1e-5), 0., 1.) - P;
    float d = length(q); vec3 dir = q / d + 1e-5;
    float facing = max(dot(n, dir), 0.);
    if (facing > 0.) light += lc[i] * facing * shade(P + n * .012, dir, d - .05) / (.14 + d * d);
  }
  vec3 col = base * light;
  if (L > 0) col += le[L - 1];
  o = vec4(pow(1. - exp(-col * 1.7), vec3(1. / 2.2)), 1.) * alpha;
}`;
const GLOW_V = `#version 300 es
${FRAME}
uniform vec3 a, b; uniform float r; out vec2 q; out float h;
void main() {
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  h = length(b - a) * .5 * length(vec2(up.y, 0.));
  q = k * vec2(r, r + h);
  gl_Position = view((a + b) * .5 + right * q.x + up * q.y - fwd * .12);
}`;
const GLOW_F = `#version 300 es
precision highp float;
in vec2 q; in float h; uniform float r; uniform vec3 color; out vec4 o;
void main() { float d = length(vec2(q.x, max(abs(q.y) - h, 0.))) / r; o = vec4(color * pow(max(1. - d, 0.), 2.4), 0.); }`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const at = {};
  return { p, u: name => (name in at ? at[name] : at[name] = gl.getUniformLocation(p, name)) };
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export function createRoom(box, onpick) {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '3D view of your room. Drag or use the arrow keys to turn it. Pinch, or press plus or minus, to zoom. Choose lights with the buttons below.');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl) {
    box.textContent = 'This browser cannot show the 3D room. The controls below still work.';
    return () => {};
  }
  const rings = document.createElement('div'), tools = document.createElement('div');
  rings.className = 'rings'; tools.className = 'segments views';
  box.replaceChildren(canvas, rings, tools);

  const solid = program(gl, SOLID_V, SOLID_F), glow = program(gl, GLOW_V, GLOW_F);
  const meshes = Object.fromEntries(Object.entries(groups).map(([name, data]) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    let off = 0;
    [3, 3, 3, 2, 1].forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 48, off); off += n * 4; });
    return [name, { vao, count: data.length / 12 }];
  }));
  const empty = gl.createVertexArray();
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paintTexture());
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  gl.enable(gl.CULL_FACE);
  gl.frontFace(gl.CW); // Faces are listed clockwise from outside

  const cam = new Camera(ROOM);
  let goal = null, lens = null, queued = false, before = 0;
  let spin = null;            // Turning on after a flick: radians a second
  let quality = 1, slow = 0, settle; // Fewer pixels while moving, if this phone needs that
  const lamps = ORDER.map(place => ({ place, ...LAMPS[place], now: [0, 0, 0], want: [0, 0, 0], id: null, selected: false }));

  const project = p => cam.project(p, lens);
  const middle = l => l.a.map((v, i) => (v + l.b[i]) / 2);

  function draw(time) {
    queued = false;
    const gap = time - before, dt = Math.min(.05, gap / 1000 || .016);
    before = time;
    let moving = false;
    if (gap < 100 && quality > .55) {
      slow = Math.max(0, slow + (gap > 22 ? 1 : -1));
      if (slow > 6) { quality *= .8; slow = 0; }
    }
    clearTimeout(settle);
    if (quality < 1) settle = setTimeout(() => { quality = 1; slow = 0; before = 0; redraw(); }, 200);
    if (goal) {
      const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 7);
      if (cam.toward(goal, k)) goal = null; else moving = true;
    } else if (spin) {
      cam.turn(spin[0] * dt, spin[1] * dt);
      spin = spin.map(v => v * Math.exp(-dt * 4.5));
      if (Math.hypot(...spin) < .03) spin = null; else moving = true;
    }
    for (const l of lamps) l.now = l.now.map((v, i) => {
      const next = reduced.matches ? l.want[i] : v + (l.want[i] - v) * (1 - Math.exp(-dt * 8));
      if (Math.abs(next - l.want[i]) < .002) return l.want[i];
      moving = true;
      return next;
    });

    const ratio = Math.min(2, devicePixelRatio) * quality, W = Math.round(canvas.clientWidth * ratio), H = Math.round(canvas.clientHeight * ratio);
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    cam.w = canvas.clientWidth; cam.h = canvas.clientHeight;
    lens = cam.lens();
    const { top } = lens;
    const setView = pr => {
      gl.useProgram(pr.p);
      for (const k of ['eye', 'right', 'up', 'fwd']) gl.uniform3fv(pr.u(k), lens[k]);
      gl.uniform2fv(pr.u('zoom'), lens.zoom);
    };

    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    setView(solid);
    gl.uniform3fv(solid.u('la'), lamps.flatMap(l => l.a));
    gl.uniform3fv(solid.u('lb'), lamps.flatMap(l => l.b));
    gl.uniform3fv(solid.u('lc'), lamps.flatMap(l => l.now.map(v => v * l.power)));
    gl.uniform3fv(solid.u('le'), lamps.flatMap(l => { const m = Math.max(...l.now); return l.now.map(v => v * 1.1 + m * .3); }));
    gl.uniform3fv(solid.u('fill'), [0, 1, 2].map(i => lamps.reduce((s, l) => s + l.now[i] * l.power, 0) * .05));
    gl.uniform3fv(solid.u('lo'), blockers.flatMap(b => b[0]));
    gl.uniform3fv(solid.u('hi'), blockers.flatMap(b => b[1]));
    const part = (name, alpha = 1) => {
      gl.uniform1f(solid.u('alpha'), alpha);
      gl.bindVertexArray(meshes[name].vao);
      gl.drawArrays(gl.TRIANGLES, 0, meshes[name].count);
    };
    part('base');
    // Leave out the walls the camera is behind.
    const [x, , z] = lens.eye;
    if (z > 0) part('north');
    if (z < ROOM.d) part('south');
    if (x < ROOM.w) part('east');
    if (x > 0) part('west');
    part('shades');
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(top > 0 ? false : true);
    part('hung', 1 - .75 * top);
    part('blades', 1 - .82 * top);
    gl.depthMask(false);

    setView(glow);
    gl.bindVertexArray(empty);
    gl.disable(gl.CULL_FACE);
    for (const l of lamps) {
      if (Math.max(...l.now) < .004) continue;
      gl.uniform3fv(glow.u('a'), l.a); gl.uniform3fv(glow.u('b'), l.b);
      gl.uniform1f(glow.u('r'), l.glow);
      gl.uniform3fv(glow.u('color'), l.now.map(v => (v * .3) ** .6));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.enable(gl.CULL_FACE);

    rings.replaceChildren(...lamps.filter(l => l.selected).map(l => {
      const [px, py] = project(middle(l)), ends = [project(l.a), project(l.b)], pad = l.place.startsWith('ceiling') ? 9 : 24, el = document.createElement('i');
      const w = Math.abs(ends[0][0] - ends[1][0]) + pad * 2 - (l.place === 'floor' ? 18 : 0), h = Math.abs(ends[0][1] - ends[1][1]) + pad * 2;
      el.style.cssText = `left:${px - w / 2}px;top:${py - h / 2}px;width:${w}px;height:${h}px`;
      return el;
    }));
    const pressed = goal ? null : cam.pitch > 1.5 ? 'above' : '3d';
    if (pressed) for (const b of tools.children) b.setAttribute('aria-pressed', String(b.dataset.view === pressed));
    if (moving) redraw();
  }
  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  function go(name) {
    // Turn the short way round.
    const { yaw, pitch } = VIEWS[name], full = 2 * Math.PI;
    cam.yaw = yaw + ((cam.yaw - yaw + Math.PI) % full + full) % full - Math.PI;
    spin = null;
    goal = { yaw, pitch, zoom: 1, at: cam.center };
    try { localStorage.setItem('room-view', name); } catch { /* Only a convenience */ }
    before = performance.now();
    redraw();
  }
  for (const [name, text] of [['3d', '3D'], ['above', 'From above']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.dataset.view = name; b.onclick = () => go(name);
    tools.append(b);
  }
  // Zooms about the middle of the view.
  function zoomBy(by) {
    goal = spin = null;
    const x = cam.w / 2, y = cam.h / 2;
    cam.pinch([[x - 50, y], [x + 50, y]], [[x - 50 * by, y], [x + 50 * by, y]]);
    redraw();
  }

  function lampAt(e) {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const [near, d] = lamps.map(l => {
      const [a, b] = [project(l.a), project(l.b)], v = [b[0] - a[0], b[1] - a[1]];
      const t = Math.min(1, Math.max(0, ((x - a[0]) * v[0] + (y - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2 || 1)));
      return [l, Math.hypot(a[0] + v[0] * t - x, a[1] + v[1] * t - y)];
    }).sort((p, q) => p[1] - q[1])[0];
    return near.id && d < 26 ? near.place : null;
  }

  // One finger turns the room. Two zoom, twist and move it.
  const fingers = new Map();
  let far = 0, tap = false, pace = [0, 0], movedAt = 0;
  const spot = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    if (fingers.size === 2 || e.button) return;
    goal = spin = null;
    tap = !fingers.size;
    far = 0; pace = [0, 0];
    fingers.set(e.pointerId, spot(e));
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!fingers.size && lens) canvas.style.cursor = lampAt(e) ? 'pointer' : 'grab';
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = spot(e), from = [...fingers.values()];
    fingers.set(e.pointerId, now);
    if (from.length === 2) {
      cam.pinch(from, [...fingers.values()]);
      return redraw();
    }
    const dx = now[0] - was[0], dy = now[1] - was[1];
    far += Math.hypot(dx, dy);
    if (tap && far <= 6) return; // Still a tap
    tap = false;
    canvas.style.cursor = 'grabbing';
    const step = [-dx * .008, dy * .006], time = Math.max(1, e.timeStamp - movedAt) / 1000;
    pace = time > .1 ? [0, 0] : pace.map((v, i) => v * .6 + step[i] / time * .4);
    movedAt = e.timeStamp;
    cam.turn(...step);
    redraw();
  });
  function lift(e) {
    if (!fingers.delete(e.pointerId)) return;
    const place = e.type === 'pointerup' && tap && lampAt(e);
    if (place) onpick(place);
    // Keep turning after a flick, but not after a pause or a pinch.
    if (!fingers.size && !tap && e.timeStamp - movedAt < 60 && !reduced.matches) {
      const speed = Math.hypot(...pace);
      if (speed > .3) { spin = pace.map(v => v * Math.min(1, 6 / speed)); redraw(); }
    }
    tap = false; pace = [0, 0];
  }
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  // Pinching a trackpad arrives as a wheel with Control held.
  canvas.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * .01)); } }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const step = { ArrowLeft: [.15, 0], ArrowRight: [-.15, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] }[e.key];
    const by = { '+': 1.25, '=': 1.25, '-': .8 }[e.key];
    if (!step && (!by || e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    if (by) return zoomBy(by);
    goal = spin = null;
    cam.turn(...step);
    redraw();
  });
  new ResizeObserver(redraw).observe(canvas);
  try { if (localStorage.getItem('room-view') === 'above') Object.assign(cam, VIEWS.above); } catch { /* Start in 3D */ }

  return function update(lights, selected) {
    for (const l of lamps) {
      const light = lights.find(x => x.place === l.place);
      l.id = light?.id ?? null;
      l.selected = Boolean(light && selected.has(light.id));
      l.want = light?.on ? linear(light.color).map(v => v * (.12 + .88 * light.level)) : [0, 0, 0];
    }
    redraw();
  };
}
