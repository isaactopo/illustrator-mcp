import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, stat, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ScriptHost, hostCommand } from '../src/host.js';
import { IllustratorBridge, commandFor } from '../src/bridge.js';

// Stands in for osascript/PowerShell: "executes" a script by writing the result file named in it.
const fake = behaviour => ({ file: process.execPath, args: ['-e', `
const fs=require('fs');let n=0;${behaviour === 'broken' ? 'process.exit(1);' : "console.log('ready');"}
require('readline').createInterface({input:process.stdin}).on('line',path=>{n++;const source=fs.readFileSync(path,'utf8');
const output=JSON.parse(source.match(/new File\\((".*?")\\);/)[1]);
if(source.includes('HANG'))return;if(source.includes('DENIED'))return console.log('error\\t-1743\\tNot authorized');
if(source.includes('CRASH'))process.exit(3);
fs.writeFileSync(output,JSON.stringify({ok:true,value:{pid:process.pid,n}}));console.log('ok');});`] });

async function setup(t, behaviour, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'illustrator-host-test-'));
  const host = new ScriptHost({ platform: 'darwin', timeout: 1000, startup: 5000, command: fake(behaviour) });
  const bridge = new IllustratorBridge({ platform: 'darwin', timeout: 1000, lockWait: 100, host, runner: () => assert.fail('must use the persistent process'), ...options });
  bridge.lock = join(directory, 'lock');
  t.after(async () => { bridge.close(); await rm(directory, { recursive: true, force: true }); });
  return bridge;
}

test('one automation process serves consecutive operations', async t => {
  const bridge = await setup(t);
  const results = await Promise.all([bridge.run('1'), bridge.run('2'), bridge.run('3')]);
  assert.deepEqual(results.map(r => r.n), [1, 2, 3]);
  assert.equal(new Set(results.map(r => r.pid)).size, 1);
  assert.equal(bridge.held.state, 'running');
  await assert.rejects(stat(bridge.lock), { code: 'ENOENT' });
});

test('the bridge falls back to one process per operation when the persistent one cannot start', async t => {
  let calls = 0;
  const bridge = await setup(t, 'broken', { runner: async (_file, args) => {
    calls++;
    const script = await readFile(JSON.parse(args[1].match(/POSIX file (".*")/)[1]), 'utf8');
    await writeFile(JSON.parse(script.match(/var __output = new File\((".*")\);/)[1]), '{"ok":true,"value":7}');
  } });
  assert.equal(await bridge.run('1'), 7);
  assert.equal(await bridge.run('2'), 7);
  assert.equal(calls, 2);
  assert.ok(bridge.hostRetry > Date.now());
});

test('a refused automation permission leaves nothing to recover', async t => {
  const bridge = await setup(t);
  await assert.rejects(bridge.run('DENIED'), /Nothing was executed/);
  await assert.rejects(stat(bridge.lock), { code: 'ENOENT' });
  assert.equal((await bridge.run('1')).n, 1);
});

test('timeouts and crashes block later edits until recovery confirms that Illustrator answers', async t => {
  for (const code of ['HANG', 'CRASH']) {
    const bridge = await setup(t);
    await assert.rejects(bridge.run(code), /illustrator_recover/);
    await assert.rejects(bridge.run('1'), /do not retry a mutation blindly/);
    const { output } = JSON.parse(await readFile(join(bridge.lock, 'owner.json'), 'utf8'));
    if (code === 'HANG') await writeFile(output, '{"ok":true,"value":"late"}');
    const recovered = await bridge.recover();
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.previousFinished, code === 'HANG');
    if (code === 'HANG') assert.equal(recovered.previousResult.value, 'late');
    assert.equal(typeof (await bridge.run('1')).n, 'number');
    assert.equal((await bridge.recover()).recovered, false);
  }
});

test('a busy client is waited for, and a live one is not interrupted without force', async t => {
  const bridge = await setup(t, undefined, { lockWait: 2000 });
  const hold = async pid => { await mkdir(bridge.lock); await writeFile(join(bridge.lock, 'owner.json'), JSON.stringify({ pid, startedAt: 'now' })); };
  await hold(process.ppid);
  setTimeout(() => rm(bridge.lock, { recursive: true }), 60);
  assert.equal((await bridge.run('1')).n, 1);
  await hold(process.ppid);
  bridge.lockWait = 50;
  await assert.rejects(bridge.run('1'), /still running/);
  await assert.rejects(bridge.recover(), /force:true/);
  assert.equal((await bridge.recover({ force: true })).recovered, true);
});

test('native timeouts follow the configured limit on both macOS routes', () => {
  assert.ok(commandFor('darwin', '', '/a.jsx', undefined, 600000).args[1].includes('with timeout of 605 seconds'));
  assert.ok(hostCommand('darwin', 'A "b"', 600000).args[1].includes('with timeout of 605 seconds'));
  assert.ok(hostCommand('darwin', 'A "b"', 1000).args[1].includes('application "A \\"b\\""'));
  assert.ok(Buffer.from(hostCommand('win32', "I'x", 1000).args.at(-1), 'base64').toString('utf16le').includes("'I''x'"));
});
