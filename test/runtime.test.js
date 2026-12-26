import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildScript, commandFor, literal } from '../src/bridge.js';

function evaluate(code, args = {}, extra = {}, global = {}, globals = {}) {
  let output = '';
  function File(path) { this.fsName = path; this.open = () => true; this.write = value => { output = value; return true; }; this.close = () => true; }
  function Folder(path) { this.fsName = path; }
  const app = { userInteractionLevel: 'original', ...extra };
  vm.runInNewContext(buildScript(code, args, '/tmp/result.json'), { File, Folder, app, $: { global }, UserInteractionLevel: { DONTDISPLAYALERTS: 'never' }, ...globals });
  assert.equal(app.userInteractionLevel, 'original');
  return JSON.parse(output);
}

test('runtime serializes Unicode, control characters, nested typed inputs and undefined', () => {
  const value = 'Line\n"quote" \\ ñ 漢字 \u2028\u2029\u0000';
  assert.equal(evaluate('return args.value;', { value }).value, value);
  assert.deepEqual(evaluate('return __decode(args);', { file: { $file: '/tmp/a b.png' }, missing: { $undefined: true }, enum: { $expr: '4 + 3' } }).value, { file: { $file: '/tmp/a b.png' }, missing: { $undefined: true }, enum: 7 });
  assert.deepEqual(evaluate('return;').value, { $undefined: true });
  assert.ok(!literal(value).includes('\u2028'));
});

test('runtime captures script errors and restores interaction preferences', () => {
  const response = evaluate('throw new Error("failed safely");');
  assert.equal(response.ok, false);
  assert.equal(response.error.message, 'failed safely');
});

test('native references survive calls and do not get reassigned after release', () => {
  const global = {};
  const object = { reflect: { name: 'PathItem' }, name: 'Test', uuid: 'uuid-1' };
  assert.deepEqual(evaluate('return app.item;', {}, { item: object }, global).value, { $ref: 'r1', $type: 'PathItem', name: 'Test', uuid: 'uuid-1' });
  assert.equal(evaluate('return __target(args.target).name;', { target: 'r1' }, {}, global).value, 'Test');
  assert.equal(evaluate('return __decode(args.value).uuid;', { value: { $ref: 'r1' } }, {}, global).value, 'uuid-1');
  evaluate('__release();', {}, {}, global);
  assert.equal(evaluate('return app.item;', {}, { item: object }, global).value.$ref, 'r2');
  assert.equal(evaluate('return __target("r1");', {}, {}, global).ok, false);
});

test('native option constructors decode recursively and reject constructor injection', () => {
  assert.deepEqual(evaluate('return __decode(args);', { $new: 'RGBColor', properties: { red: 255, green: { $expr: '10 + 20' } } }, {}, {}, { RGBColor: function () {} }).value, { red: 255, green: 30 });
  assert.equal(evaluate('return __decode(args);', { $new: 'alert(1)' }).ok, false);
});

test('cyclic structures terminate and large arrays are visibly truncated', () => {
  assert.equal(evaluate('var a={};a.self=a;return a;').ok, true);
  const array = evaluate('var a=[];for(var i=0;i<1001;i++)a.push(i);return a;').value;
  assert.equal(array.length, 1001);
  assert.deepEqual(array[1000], { $truncated: true, total: 1001 });
});

test('reflection returns method argument metadata and guarded property reads', () => {
  const result = evaluate('return __describe(app.item,"",true);', {}, { item: { reflect: { name: 'Example', properties: [{ name: 'count', type: 'readonly', dataType: 'number' }], methods: [{ name: 'add', arguments: [{ name: 'width', dataType: 'number', optional: true }] }] }, count: 2 } }).value;
  assert.equal(result.properties[0].value, 2);
  assert.deepEqual(result.methods[0].arguments[0], { name: 'width', dataType: 'number', description: { $undefined: true }, optional: true });
});

test('platform commands escape application names and paths without shell interpolation', () => {
  const mac = commandFor('darwin', 'Adobe "test"', '/tmp/with "quotes".jsx');
  assert.equal(mac.file, '/usr/bin/osascript');
  assert.ok(mac.args[1].includes('do javascript (POSIX file'));
  assert.ok(mac.args[1].includes('\\"test\\"'));
  const windows = commandFor('win32', "Illustrator.Test'X", "C:\\a'b.jsx");
  const command = Buffer.from(windows.args.at(-1), 'base64').toString('utf16le');
  assert.ok(command.includes("'Illustrator.Test''X'"));
  assert.ok(command.includes('DoJavaScriptFile'));
  assert.throws(() => commandFor('linux', '', ''), /macOS or Windows/);
});

test('invalidated Adobe handles are removed before comparing a newly opened document', () => {
  const objects = {};
  Object.defineProperty(objects, 'r1', { enumerable: true, configurable: true, get() { throw new Error('Object is invalid'); } });
  const global = { illustratorMcp: { next: 2, size: 1, objects } };
  const result = evaluate('return app.item;', {}, { item: { reflect: { name: 'Document' }, name: 'Reopened' } }, global);
  assert.equal(result.ok, true);
  assert.equal(result.value.$ref, 'r2');
  assert.equal(global.illustratorMcp.size, 1);
});

test('Illustrator enums reporting Object serialize with a reusable expression', () => {
  const enumValue = { reflect: { name: 'Object' }, toString: () => 'DocumentColorSpace.RGB' };
  assert.deepEqual(evaluate('return app.enum;', {}, { enum: enumValue }).value, { $enum: 'DocumentColorSpace.RGB', $expr: 'DocumentColorSpace.RGB' });
});

test('objects with a uuid keep their reference and copies from another document get their own', () => {
  const global = {}, item = uuid => ({ reflect: { name: 'PathItem' }, uuid });
  const a = item('7'), b = item('7'), c = { reflect: { name: 'Layer' } };
  assert.deepEqual(evaluate('return [app.a,app.b,app.a,app.c,app.c,app.b];', {}, { a, b, c }, global).value.map(v => v.$ref), ['r1', 'r2', 'r1', 'r3', 'r3', 'r2']);
  assert.equal(global.illustratorMcp.size, 3);
});

test('batch steps reuse earlier results and stop at the first error', () => {
  const app = { box: { items: [{ n: 1 }, { n: 2 }] }, pick(box, i) { return box.items[i]; } };
  const steps = [{ op: 'get', target: 'app', names: ['box'], silent: true }, { op: 'call', target: 'app', method: 'pick', arguments: [{ $expr: 'app.box' }, 1] }, { op: 'set', target: '$1', properties: { n: 5 } }, { op: 'get', target: '$0.box.items[1]', names: ['n'] }, { op: 'call', target: '$1', method: 'gone' }, { op: 'get', target: 'app', names: ['box'] }];
  const { value } = evaluate('return __lib.batch(args);', { steps }, app);
  assert.equal(value.failedStep, 4);
  assert.deepEqual(value.results.slice(0, 4), [null, { n: 2 }, { n: 5 }, { n: 5 }]);
  assert.equal(value.results.length, 5);
});
