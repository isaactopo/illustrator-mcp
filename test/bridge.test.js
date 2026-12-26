import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { IllustratorBridge } from '../src/bridge.js';

async function fixture(t, runner) {
  const directory = await mkdtemp(join(tmpdir(), 'illustrator-bridge-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bridge = new IllustratorBridge({ platform: 'darwin', runner });
  bridge.lock = join(directory, 'lock');
  return bridge;
}
async function reply(args, response) {
  const path = JSON.parse(args[1].match(/POSIX file (".*")/)[1]);
  const script = await readFile(path, 'utf8');
  const output = JSON.parse(script.match(/var __output = new File\((".*")\);/)[1]);
  await writeFile(output, JSON.stringify(response));
  return { stdout: '', stderr: '' };
}

test('bridge serializes requests and removes successful operation files', async t => {
  let active = 0, maximum = 0, calls = 0;
  const bridge = await fixture(t, async (_file, args) => {
    active++; maximum = Math.max(maximum, active); calls++;
    await new Promise(resolve => setTimeout(resolve, 5));
    await reply(args, { ok: true, value: calls }); active--;
  });
  assert.deepEqual(await Promise.all([bridge.run('return 1;'), bridge.run('return 2;')]), [1, 2]);
  assert.equal(maximum, 1);
  await assert.rejects(stat(bridge.lock), { code: 'ENOENT' });
});

test('script errors release locks and preserve useful error information', async t => {
  const bridge = await fixture(t, (_file, args) => reply(args, { ok: false, error: { message: 'Bad object', number: 5, line: 7 } }));
  await assert.rejects(bridge.run('bad();'), /Bad object.*line 7/);
  await assert.rejects(stat(bridge.lock), { code: 'ENOENT' });
});

test('uncertain execution fails closed, retains lock and refuses a second operation', async t => {
  const bridge = await fixture(t, async (_file, args) => {
    await reply(args, { ok: true, value: null });
    throw new Error('timed out');
  });
  await assert.rejects(bridge.run('mutate();'), /Execution may have started/);
  assert.ok((await stat(bridge.lock)).isDirectory());
  await assert.rejects(bridge.run('mutate();'), /do not retry a mutation blindly/);
});

test('oversized scripts and invalid timeout are rejected before dispatch', async t => {
  const bridge = await fixture(t, () => assert.fail('must not run'));
  await assert.rejects(bridge.run('a'.repeat(1024 * 1024 + 1)), /exceed/);
  assert.throws(() => new IllustratorBridge({ timeout: NaN }), /TIMEOUT/);
});

test('recorded actions use the native automation command and keep the bridge lock/result protocol', async t => {
  const bridge=await fixture(t, async(_file,args)=>{
    assert.ok(args[1].includes('do script "Action \\"quoted\\"" from "Test set" dialogs false'));
    return reply(args,{ok:true,value:{action:'Action "quoted"',set:'Test set'}});
  });
  assert.deepEqual(await bridge.runAction('Action "quoted"','Test set'),{action:'Action "quoted"',set:'Test set'});
});
