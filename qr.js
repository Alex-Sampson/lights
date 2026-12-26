// QR code for a short web address: byte mode, low error correction, versions 1-5.
const SIZES = [[19, 7], [34, 10], [55, 15], [80, 20], [108, 26]]; // Data and check bytes
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x << 1 ^ (x > 127 ? 0x11d : 0); }
const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;

function checkBytes(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((g, j) => g ^ (j ? mul(gen[j - 1], EXP[i]) : 0));
  const rem = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rem[i]; gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); }); }
  return rem.slice(-n);
}

export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)], v = SIZES.findIndex(([d]) => bytes.length <= d - 2) + 1;
  if (!v) return null;
  const [room, extra] = SIZES[v - 1], n = 17 + 4 * v;
  const bits = [];
  const put = (value, len) => { for (let i = len - 1; i >= 0; i--) bits.push(value >> i & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8)); put(0, 4);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join('').padEnd(8, '0'), 2));
  for (let pad = 0xec; data.length < room; pad ^= 0xfd) data.push(pad);
  const all = [...data, ...checkBytes(data, extra)];

  const grid = Array.from({ length: n }, () => Array(n).fill(null)); // grid[y][x]
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) grid[y][x] = Boolean(on); };
  const square = (cx, cy, r, on) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) set(cx + x, cy + y, on(Math.max(Math.abs(x), Math.abs(y)))); };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [x, y] of [[3, 3], [n - 4, 3], [3, n - 4]]) square(x, y, 4, d => d !== 2 && d !== 4);
  if (v > 1) square(n - 7, n - 7, 2, d => d !== 1);
  const format = 0b111011111000100, f = i => format >> i & 1; // Low correction, mask 0
  for (let i = 0; i < 6; i++) set(8, i, f(i));
  set(8, 7, f(6)); set(8, 8, f(7)); set(7, 8, f(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, f(i));
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, f(i));
  for (let i = 8; i < 15; i++) set(8, n - 15 + i, f(i));
  set(8, n - 8, true);

  let k = 0;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) for (const x of [right, right - 1]) {
      const y = (right + 1 & 2) === 0 ? n - 1 - step : step;
      if (grid[y][x] !== null) continue;
      const bit = k < all.length * 8 ? all[k >> 3] >> (7 - (k & 7)) & 1 : 0;
      k++;
      grid[y][x] = Boolean(bit ^ ((x + y) % 2 === 0));
    }
  }
  return grid;
}

export function drawQr(canvas, text) {
  const grid = qr(text);
  if (!grid) return false;
  const px = 6, quiet = 4, g = canvas.getContext('2d');
  canvas.width = canvas.height = (grid.length + quiet * 2) * px;
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#000';
  grid.forEach((row, y) => row.forEach((on, x) => { if (on) g.fillRect((x + quiet) * px, (y + quiet) * px, px, px); }));
  return true;
}
