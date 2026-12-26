// Simple solids as triangles, in meters, for the 3D rooms.
export const linear = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

// Collects triangles into named groups. TEX gives each drawn surface its area of the texture.
export function builder(TEX) {
  const groups = {}, blockers = [];
  let out, lamp = 0;
  const group = (name, draw) => { out = groups[name] ??= []; draw(); };
  const vert = (p, n, c, uv = [-1, -1]) => out.push(...p, ...n, ...c, ...uv, lamp);
  const quad = (p, n, c, tex) => {
    const uv = tex && [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => [(tex[0] + 2 + u * (tex[2] - 4)) / 2048, (tex[1] + 2 + v * (tex[3] - 4)) / 2048]);
    for (const i of [0, 1, 2, 0, 2, 3]) vert(p[i], n, c, uv?.[i]);
  };
  // Axis-aligned box, optionally turned about its center. Corners run
  // top-left, top-right, bottom-right, bottom-left as seen from outside.
  function box(x0, y0, z0, x1, y1, z1, color, { tex, face = 'top', turn = 0, block = false } = {}) {
    const c = linear(color), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, s = Math.sin(turn), k = Math.cos(turn);
    const rot = ([x, y, z], o = 1) => [(x - cx * o) * k + (z - cz * o) * s + cx * o, y, -(x - cx * o) * s + (z - cz * o) * k + cz * o];
    const faces = {
      top: [[0, 1, 0], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
      bottom: [[0, -1, 0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]],
      south: [[0, 0, 1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]],
      north: [[0, 0, -1], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]],
      east: [[1, 0, 0], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]],
      west: [[-1, 0, 0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]],
    };
    for (const [name, [n, ...p]] of Object.entries(faces)) quad(p.map(q => rot(q)), rot(n, 0), c, tex && name === face ? TEX[tex] : null);
    if (block) blockers.push([[x0, y0, z0], [x1, y1, z1]]);
  }
  // Upright cylinder or cone with closed ends.
  function tube(x, z, y0, y1, r0, r1, color, n = 22) {
    const c = linear(color), slope = (r0 - r1) / (y1 - y0);
    const at = (i, r, y) => { const a = i / n * 2 * Math.PI; return [x + r * Math.cos(a), y, z + r * Math.sin(a)]; };
    const norm = i => { const a = i / n * 2 * Math.PI, m = Math.hypot(1, slope); return [Math.cos(a) / m, slope / m, Math.sin(a) / m]; };
    for (let i = 0; i < n; i++) {
      const [A, B, C, D] = [at(i, r1, y1), at(i + 1, r1, y1), at(i + 1, r0, y0), at(i, r0, y0)];
      vert(A, norm(i), c); vert(C, norm(i + 1), c); vert(B, norm(i + 1), c);
      vert(A, norm(i), c); vert(D, norm(i), c); vert(C, norm(i + 1), c);
      vert([x, y1, z], [0, 1, 0], c); vert(A, [0, 1, 0], c); vert(B, [0, 1, 0], c);
      vert([x, y0, z], [0, -1, 0], c); vert(C, [0, -1, 0], c); vert(D, [0, -1, 0], c);
    }
  }
  // Rounded box: e near 0 is square, 1 is an ellipsoid.
  function soft(cx, cy, cz, rx, ry, rz, color, e = .45, turn = 0) {
    const c = linear(color), pw = (v, m) => Math.sign(v) * Math.abs(v) ** m, U = 14, V = 28, s = Math.sin(turn), k = Math.cos(turn);
    const spin = ([x, y, z]) => [x * k + z * s, y, -x * s + z * k];
    const pt = (i, j) => {
      const u = (i / U - .5) * Math.PI, v = j / V * 2 * Math.PI;
      const cu = Math.cos(u), su = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v);
      const p = spin([rx * pw(cu, e) * pw(cv, e), ry * pw(su, e), rz * pw(cu, e) * pw(sv, e)]);
      const q = [pw(cu, 2 - e) * pw(cv, 2 - e) / rx, pw(su, 2 - e) / ry, pw(cu, 2 - e) * pw(sv, 2 - e) / rz], m = Math.hypot(...q) || 1;
      return [[p[0] + cx, p[1] + cy, p[2] + cz], spin(q.map(t => t / m))];
    };
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
      const [A, B, C, D] = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
      for (const [p, n] of [A, C, B, A, D, C]) vert(p, n, c);
    }
  }
  function leaf(x, y, z, angle, lift, size) {
    const c = linear('#3f7f42'), d = [Math.cos(angle), Math.sin(angle)];
    const P = (along, side, up) => [x + d[0] * along * size - d[1] * side * size, y + up * size, z + d[1] * along * size + d[0] * side * size];
    const rim = [P(0, 0, 0), P(.35, .42, lift * .5), P(.8, .34, lift * .7), P(1.15, 0, lift * .55), P(.8, -.34, lift * .7), P(.35, -.42, lift * .5)];
    for (let i = 1; i < 5; i++) for (const [a, b, n] of [[i, i + 1, 1], [i + 1, i, -1]]) { const N = [0, -n, 0]; vert(rim[0], N, c); vert(rim[a], N, c); vert(rim[b], N, c); }
  }

  return { groups, blockers, group, box, tube, soft, leaf, lamp: n => { lamp = n; } };
}

// Draws every surface onto one 2048 square canvas.
export function painter(TEX, draw) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 2048;
  const g = cv.getContext('2d');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const area = (name, draw) => { const [x, y, w, h] = TEX[name]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore(); };
  const fill = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };

  draw({ area, fill, rnd, g });
  return cv;
}
