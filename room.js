// Draws the room with WebGL. Every lamp lights the walls and furniture in its
// real color, with shadows from the larger furniture.
import { LAMPS, ORDER, ROOM, build, paintTexture } from './model.js';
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

const VIEWS = { '3d': { yaw: -.66, pitch: .62 }, above: { yaw: 0, pitch: Math.PI / 2 } };
const TARGET = [ROOM.w / 2, .95, ROOM.d / 2], LENS = 1 / Math.tan(.24);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function axes(yaw, pitch) {
  const s = Math.sin(yaw), c = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  return { fwd: [-s * cp, -sp, -c * cp], right: [c, 0, -s], up: [-s * sp, cp, -c * sp] };
}
const CORNERS = [0, ROOM.w].flatMap(x => [0, ROOM.h].flatMap(y => [0, ROOM.d].map(z => [x - TARGET[0], y - TARGET[1], z - TARGET[2]])));
// Distance at which the whole room fits.
function fit(yaw, pitch, aspect) {
  const a = axes(yaw, pitch);
  return Math.max(...CORNERS.map(p => Math.max(Math.abs(dot(p, a.right)) * LENS / aspect, Math.abs(dot(p, a.up)) * LENS) / .95 - dot(p, a.fwd)));
}

export function createRoom(box, onpick) {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '3D view of your room. Drag or use the arrow keys to turn it. Choose lights with the buttons below.');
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

  const cam = { ...VIEWS['3d'] };
  let goal = null, lens = null, queued = false, before = 0;
  const lamps = ORDER.map(place => ({ place, ...LAMPS[place], now: [0, 0, 0], want: [0, 0, 0], id: null, selected: false }));

  function project(p) {
    const q = p.map((v, i) => v - lens.eye[i]), z = dot(q, lens.fwd);
    return [(dot(q, lens.right) * lens.zoom[0] / z + 1) / 2 * canvas.clientWidth, (1 - dot(q, lens.up) * lens.zoom[1] / z) / 2 * canvas.clientHeight];
  }
  const middle = l => l.a.map((v, i) => (v + l.b[i]) / 2);

  function draw(time) {
    queued = false;
    const dt = Math.min(.05, (time - before) / 1000 || .016);
    before = time;
    let moving = false;
    if (goal) {
      const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 7);
      cam.yaw += (goal.yaw - cam.yaw) * k; cam.pitch += (goal.pitch - cam.pitch) * k;
      if (Math.abs(goal.yaw - cam.yaw) + Math.abs(goal.pitch - cam.pitch) < .002) { Object.assign(cam, goal); goal = null; } else moving = true;
    }
    for (const l of lamps) l.now = l.now.map((v, i) => {
      const next = reduced.matches ? l.want[i] : v + (l.want[i] - v) * (1 - Math.exp(-dt * 8));
      if (Math.abs(next - l.want[i]) < .002) return l.want[i];
      moving = true;
      return next;
    });

    const ratio = Math.min(2, devicePixelRatio), W = Math.round(canvas.clientWidth * ratio), H = Math.round(canvas.clientHeight * ratio);
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const aspect = W / H, a = axes(cam.yaw, cam.pitch), top = smooth(1.1, 1.5, cam.pitch);
    const dist = fit(Math.PI / 4, cam.pitch, aspect) * (1 - top) + fit(cam.yaw, cam.pitch, aspect) * top;
    lens = { ...a, zoom: [LENS / aspect, LENS], eye: TARGET.map((v, i) => v - a.fwd[i] * dist) };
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
    goal = { yaw, pitch };
    try { localStorage.setItem('room-view', name); } catch { /* Only a convenience */ }
    before = performance.now();
    redraw();
  }
  for (const [name, text] of [['3d', '3D'], ['above', 'From above']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.dataset.view = name; b.onclick = () => go(name);
    tools.append(b);
  }
  function turn(dx, dy) {
    goal = null;
    cam.yaw -= dx;
    cam.pitch = Math.min(Math.PI / 2, Math.max(.16, cam.pitch + dy));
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
  let drag = null;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, far: 0 }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!drag) { if (lens) canvas.style.cursor = lampAt(e) ? 'pointer' : 'grab'; return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.far += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX; drag.y = e.clientY;
    if (drag.far > 5) { canvas.style.cursor = 'grabbing'; turn(dx * .008, dy * .006); }
  });
  canvas.addEventListener('pointerup', e => {
    const place = drag && drag.far <= 5 && lampAt(e);
    drag = null;
    if (place) onpick(place);
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] }[e.key];
    if (step) { e.preventDefault(); turn(...step); }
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
