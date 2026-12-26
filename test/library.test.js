import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../src/svgpath.js';
import { ascii, buildScript } from '../src/bridge.js';

test('scripts reach Illustrator as pure ASCII without changing string values', () => {
  for (const value of ['Ñandú café 漢字 😀', '\\ñ', '\\\\ñ', 'a\\', '"é"']) {
    const source = ascii(JSON.stringify(value));
    assert.match(source, /^[\x00-\x7f]*$/);
    assert.equal(JSON.parse(source), value);
  }
  assert.equal(new Function(ascii('return "\\ñ" + /ñ+/.exec("aññ")[0];'))(), 'ñññ');
  assert.match(buildScript('return "ñ";', { path: '/Diseños/á.ai' }, '/tmp/ñ.json'), /^[\x00-\x7f]*$/);
});

test('SVG path data becomes absolute cubic subpaths', () => {
  assert.deepEqual(parsePath('M0 0h10v10H0z'), [{ closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }]);
  assert.deepEqual(parsePath('m5 5 1-1.5.5 2').map(p => p.points.at(-1)), [{ x: 6.5, y: 5.5 }]);
  const [curve] = parsePath('M0 0C0 1 2 3 4 4S8 8 9 9');
  assert.deepEqual(curve.points[1], { x: 4, y: 4, in: [2, 3], out: [6, 5] });
  const [quad] = parsePath('M0 0Q3 3 6 0T12 0');
  assert.deepEqual(quad.points[1].out, [8, -2]);
  const [circle] = parsePath('M20 0a5 5 0 1110 0 5 5 0 11-10 0z');
  assert.equal(circle.points.length, 4);
  for (const p of circle.points) assert.ok(Math.abs(Math.hypot(p.x - 25, p.y) - 5) < 1e-9);
  assert.equal(parsePath('M0 0L1 1ZL5 5')[1].points[0].x, 0);
  for (const bad of ['', 'L1 1', 'M0', 'M0 0 L1', 'M0 0 X1', 'M0 0L1 a']) assert.throws(() => parsePath(bad));
});
