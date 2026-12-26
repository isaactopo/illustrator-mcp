// Converts SVG path data to absolute cubic subpaths: [{closed, points:[{x,y,in?,out?}]}].
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function arc(x1, y1, rx, ry, rotation, large, sweep, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  if (x1 === x2 && y1 === y2) return [];
  const phi = rotation * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy, py = cos * dy - sin * dx;
  const grow = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2);
  if (grow > 1) { rx *= grow; ry *= grow; }
  const den = (rx * py) ** 2 + (ry * px) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - den) / den));
  const ux = k * rx * py / ry, uy = -k * ry * px / rx;
  const cx = cos * ux - sin * uy + (x1 + x2) / 2, cy = sin * ux + cos * uy + (y1 + y2) / 2;
  const start = Math.atan2((py - uy) / ry, (px - ux) / rx);
  let delta = Math.atan2((-py - uy) / ry, (-px - ux) / rx) - start;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  const count = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9)), step = delta / count, t = 4 / 3 * Math.tan(step / 4);
  const at = (a, b) => [cx + cos * rx * a - sin * ry * b, cy + sin * rx * a + cos * ry * b];
  return Array.from({ length: count }, (_, i) => {
    const a = start + i * step, b = a + step;
    const end = i === count - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b));
    return [...at(Math.cos(a) - t * Math.sin(a), Math.sin(a) + t * Math.cos(a)), ...at(Math.cos(b) + t * Math.sin(b), Math.sin(b) - t * Math.cos(b)), ...end];
  });
}

export function parsePath(d) {
  const out = [];
  let path, x = 0, y = 0, sx = 0, sy = 0, control, previous = '';
  const pieces = d.match(/[a-z][^a-z]*(?:e[-+]?\d+[^a-z]*)*/gi) || [];
  if (!pieces.length || d.slice(0, d.search(/[a-z]/i)).trim() || !/^m/i.test(pieces[0])) throw new Error('SVG path data must start with M.');
  const open = () => { if (!path) { path = { closed: false, points: [{ x, y }] }; out.push(path); } };
  const line = (nx, ny) => { open(); path.points.push({ x: nx, y: ny }); x = nx; y = ny; };
  const curve = (a, b, c, e, nx, ny) => { open(); path.points.at(-1).out = [a, b]; path.points.push({ x: nx, y: ny, in: [c, e] }); x = nx; y = ny; };
  for (const piece of pieces) {
    const letter = piece[0], command = letter.toUpperCase(), relative = letter !== command, size = ARGS[command];
    if (size === undefined) throw new Error(`Unsupported SVG path command: ${letter}`);
    const numbers = [];
    let rest = piece.slice(1);
    while ((rest = rest.replace(/^[\s,]+/, ''))) {
      // Arc flags may be written without separators, e.g. "a1 1 0 0110 10".
      const flag = command === 'A' && [3, 4].includes(numbers.length % 7);
      const match = rest.match(flag ? /^[01]/ : /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i);
      if (!match) throw new Error(`Invalid SVG path data near "${rest.slice(0, 20)}"`);
      numbers.push(Number(match[0])); rest = rest.slice(match[0].length);
    }
    if (size ? !numbers.length || numbers.length % size : numbers.length) throw new Error(`Wrong number of values for SVG path command ${letter}`);
    if (command === 'Z') { if (path) path.closed = true; path = undefined; x = sx; y = sy; previous = 'Z'; continue; }
    for (let i = 0; i < numbers.length; i += size) {
      const n = numbers.slice(i, i + size), ox = relative ? x : 0, oy = relative ? y : 0;
      if (command === 'M') {
        if (i) line(n[0] + ox, n[1] + oy);
        else { x = sx = n[0] + ox; y = sy = n[1] + oy; path = undefined; }
      } else if (command === 'L') line(n[0] + ox, n[1] + oy);
      else if (command === 'H') line(n[0] + ox, y);
      else if (command === 'V') line(x, n[0] + oy);
      else if (command === 'C') { control = [n[2] + ox, n[3] + oy]; curve(n[0] + ox, n[1] + oy, ...control, n[4] + ox, n[5] + oy); }
      else if (command === 'S') {
        const first = 'CS'.includes(previous) && previous ? [2 * x - control[0], 2 * y - control[1]] : [x, y];
        control = [n[0] + ox, n[1] + oy]; curve(...first, ...control, n[2] + ox, n[3] + oy);
      } else if (command === 'Q' || command === 'T') {
        const end = command === 'Q' ? [n[2] + ox, n[3] + oy] : [n[0] + ox, n[1] + oy];
        const q = command === 'Q' ? [n[0] + ox, n[1] + oy] : 'QT'.includes(previous) && previous ? [2 * x - control[0], 2 * y - control[1]] : [x, y];
        control = q;
        curve(x + 2 / 3 * (q[0] - x), y + 2 / 3 * (q[1] - y), end[0] + 2 / 3 * (q[0] - end[0]), end[1] + 2 / 3 * (q[1] - end[1]), ...end);
      } else for (const c of arc(x, y, n[0], n[1], n[2], n[3], n[4], n[5] + ox, n[6] + oy)) curve(...c);
      previous = command;
    }
  }
  // A closing segment that returns to the start would leave two stacked anchors.
  for (const p of out) {
    const first = p.points[0], last = p.points.at(-1);
    if (p.closed && p.points.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) { p.points.pop(); if (last.in) first.in = last.in; }
  }
  if (!out.length) throw new Error('SVG path data draws nothing.');
  return out;
}
