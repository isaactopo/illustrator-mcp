import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { rmSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, rm, stat, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { ScriptHost } from './host.js';

const exec = promisify(execFile);
const [runtime, library] = await Promise.all(['runtime', 'library'].map(name => readFile(new URL(`./${name}.jsx`, import.meta.url), 'utf8')));
const exported = ['quote', 'json', 'use', 'release', 'ref', 'remember', 'pack', 'target', 'decode', 'describe', 'invoke', 'lib'];
const bundle = `(function () {\n${runtime}\n${library}\nreturn {${exported.map(name => `${name}:__${name}`).join(',')},registry:function () { return __registry; }};\n})()`;
// The engine keeps one compiled copy per code version, shared by every operation and bridge.
const cacheKey = 'illustratorMcpRuntime_' + createHash('sha256').update(bundle).digest('hex').slice(0, 16);
const MAX_RESULT = 8 * 1024 * 1024;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export const literal = value => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// Illustrator reads script files in the system encoding (MacRoman/ANSI), so only ASCII survives.
// An odd backslash before the character is dropped because it would otherwise escape the new one.
export const ascii = source => source.replace(/(\\*)([^\x00-\x7f])/g, (_, slashes, character) => slashes.slice(slashes.length % 2) + '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));

export function buildScript(code, args, output, { registry = 'illustratorMcp', runtimeFile } = {}) {
  const load = runtimeFile ? `$.global[${literal(cacheKey)}] || ($.global[${literal(cacheKey)}] = $.evalFile(new File(${literal(runtimeFile)})))` : bundle;
  const names = exported.map(name => `__${name} = __runtime.${name}`).join(', ');
  return ascii(`(function () {\nvar __output = new File(${literal(output)});\nvar __runtime = ${load};\nvar ${names};\n__use(${literal(registry)});\nvar __registry = __runtime.registry();\nvar __response;\nvar __previous = app.userInteractionLevel;\ntry {\napp.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;\nvar __value = (function (args) {\n${code}\n})(${literal(args)});\n__response = {ok:true, value:__pack(__value, 0)};\n} catch (e) {\n__response = {ok:false, error:{message:String(e.message || e), number:e.number, line:e.line, fileName:e.fileName}};\n} finally {\napp.userInteractionLevel = __previous;\n}\n__output.encoding = 'UTF-8';\nif (!__output.open('w')) throw new Error('Cannot open MCP result: ' + __output.error);\ntry { if (!__output.write(__json(__response))) throw new Error('Cannot write MCP result'); } finally { __output.close(); }\n})();`);
}

export function commandFor(platform, app, script, action, timeout = 120000) {
  if (platform === 'darwin') {
    const target = app ? `application ${literal(app)}` : 'application id "com.adobe.illustrator"';
    const play = action ? `do script ${literal(action.name)} from ${literal(action.set)} dialogs ${action.dialogs ? 'true' : 'false'}\n` : '';
    // Without an explicit timeout AppleScript gives up after two minutes, whatever Node allows.
    return { file: '/usr/bin/osascript', args: ['-e', `tell ${target}\nwith timeout of ${Math.ceil(timeout / 1000) + 5} seconds\n${play}do javascript (POSIX file ${literal(script)})\nend timeout\nend tell`] };
  }
  if (platform === 'win32') {
    const quote = s => "'" + s.replace(/'/g, "''") + "'";
    const play = action ? `$app.DoScript(${quote(action.name)},${quote(action.set)},${action.dialogs ? '$true' : '$false'}); ` : '';
    const source = `$ErrorActionPreference='Stop'; $app=New-Object -ComObject ${quote(app || 'Illustrator.Application')}; ${play}$app.DoJavaScriptFile(${quote(script)}) | Out-Null`;
    return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')] };
  }
  throw new Error('The desktop bridge requires macOS or Windows with Adobe Illustrator installed.');
}

function setting(name, value, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw new Error(`${name} must be ${minimum}–${maximum}.`);
  return value;
}
// Automation permission denied (-1743) and application not running (-600) are reported before a script starts.
function neverStarted(error) { return error.code === 'ENOENT' || error.number === -1743 || error.number === -600 || /\((-1743|-600)\)\s*$/.test(String(error.stderr || '').trim()); }
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

export class IllustratorBridge {
  constructor({ app = process.env.ILLUSTRATOR_APP, timeout = Number(process.env.ILLUSTRATOR_TIMEOUT_MS || 120000), lockWait = Number(process.env.ILLUSTRATOR_LOCK_WAIT_MS || 30000), platform = process.platform, runner = exec, host } = {}) {
    this.app = app;
    this.timeout = setting('ILLUSTRATOR_TIMEOUT_MS', timeout, 1000, 3600000);
    this.lockWait = setting('ILLUSTRATOR_LOCK_WAIT_MS', lockWait, 0, 3600000);
    this.platform = platform;
    this.runner = runner;
    this.queue = Promise.resolve();
    this.registry = 'illustratorMcp_' + randomUUID().replaceAll('-', '');
    const supported = platform === 'darwin' || platform === 'win32';
    this.host = host ?? (runner === exec && supported && process.env.ILLUSTRATOR_PERSISTENT !== '0' ? new ScriptHost({ platform, app, timeout }) : null);
    this.count = 0;
    const key = createHash('sha256').update(String(process.getuid?.() ?? process.env.USERNAME ?? 'user')).digest('hex').slice(0, 16);
    this.lock = join(platform === 'darwin' ? '/tmp' : tmpdir(), `illustrator-mcp-${key}.lock`);
  }

  enqueue(task) {
    const pending = this.queue.then(task);
    this.queue = pending.catch(() => {});
    return pending;
  }

  run(code, args = {}, options = {}) { return this.enqueue(() => this.execute(code, args, options)); }

  runAction(name, set, dialogs = false) {
    // Native action playback avoids reentering Illustrator's action engine from ExtendScript.
    return this.run('return {action:args.name,set:args.set};', {name,set,dialogs}, {action:{name,set,dialogs}});
  }

  recover(options) { return this.enqueue(() => this.recoverLock(options)); }

  close() { this.host?.stop(); }

  // One private directory per process holds the runtime and the short-lived operation files.
  async session() {
    if (this.directory) {
      // Temporary folders are cleaned by the system on long-running computers.
      try { await access(this.runtimeFile); return this.directory; } catch { this.directory = undefined; }
    }
    const directory = await mkdtemp(join(tmpdir(), 'illustrator-mcp-'));
    this.runtimeFile = join(directory, 'runtime.jsx');
    await writeFile(this.runtimeFile, ascii(bundle), { mode: 0o600 });
    this.directory = directory;
    process.once('exit', () => { if (!this.keepFiles) rmSync(directory, { recursive: true, force: true }); });
    return directory;
  }

  async owner() {
    try {
      const info = await stat(this.lock);
      if (process.getuid && info.uid !== process.getuid()) throw new Error(`The lock belongs to another user: ${this.lock}`);
      try { return { ...JSON.parse(await readFile(join(this.lock, 'owner.json'), 'utf8')), age: Date.now() - info.mtimeMs }; }
      catch { return { age: Date.now() - info.mtimeMs }; }
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }

  async acquire(details) {
    const deadline = Date.now() + this.lockWait;
    for (let pause = 10; ; pause = Math.min(pause * 2, 250)) {
      try { await mkdir(this.lock, { mode: 0o700 }); break; }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
      const owner = await this.owner();
      if (!owner) continue;
      const running = owner.pid ? owner.state !== 'uncertain' && alive(owner.pid) : owner.age < 5000;
      if (!running) throw new Error(`A previous bridge operation ended without a confirmed result. Lock: ${this.lock}. Call illustrator_recover to check that Illustrator is idle and clear it; inspect the document and do not retry a mutation blindly.`);
      if (Date.now() >= deadline) throw new Error(`Another bridge operation is still running. Lock: ${this.lock}. Retry when it finishes; use illustrator_recover only if that client has stopped responding. Do not retry a mutation blindly.`);
      await delay(pause);
    }
    await this.mark({ state: 'running', ...details });
  }

  async mark(details) {
    this.held = { pid: process.pid, startedAt: new Date().toISOString(), ...this.held, ...details };
    await writeFile(join(this.lock, 'owner.json'), JSON.stringify(this.held), { mode: 0o600 });
  }

  async dispatch(script, action, timeout = this.timeout) {
    if (!action && this.host && Date.now() >= (this.hostRetry ?? 0)) {
      if (await this.host.start()) return this.host.run(script, timeout);
      // A blocked Illustrator also stops the host from starting, so try again later.
      this.hostRetry = Date.now() + 60000;
    }
    const command = commandFor(this.platform, this.app, script, action, timeout);
    await this.runner(command.file, command.args, { timeout, maxBuffer: 1024 * 1024, windowsHide: true });
  }

  async read(output) {
    if ((await stat(output)).size > MAX_RESULT) throw new Error('Result exceeds 8 MiB; request fewer objects.');
    const response = JSON.parse((await readFile(output, 'utf8')).replace(/^\uFEFF/, ''));
    if (typeof response.ok !== 'boolean') throw new Error('Malformed result envelope.');
    return response;
  }

  async execute(code, args, options) {
    if (Buffer.byteLength(code) + Buffer.byteLength(literal(args)) > 1024 * 1024) throw new Error('Script and arguments exceed 1 MiB.');
    commandFor(this.platform, this.app, '');
    const directory = await this.session();
    const id = ++this.count;
    const script = join(directory, `operation-${id}.jsx`), output = join(directory, `result-${id}.json`);
    await writeFile(script, buildScript(code, args, output, { registry: this.registry, runtimeFile: this.runtimeFile }), { mode: 0o600 });
    let uncertain = false, locked = false;
    try {
      this.held = undefined;
      await this.acquire({ script, output });
      locked = true;
      try { await this.dispatch(script, options.action); }
      catch (e) {
        const detail = e.stderr?.trim() || e.message;
        if (neverStarted(e)) throw new Error(`Illustrator bridge could not start: ${detail}. Check that Illustrator is installed and running, and that this app may automate it (System Settings → Privacy & Security → Automation). Nothing was executed.`, { cause: e });
        uncertain = true;
        throw new Error(`Illustrator bridge failed: ${detail}. Check that Illustrator is running and has no open dialog. Execution may have started; inspect Illustrator, then call illustrator_recover before retrying. Recovery lock: ${this.lock}`, { cause: e });
      }
      let response;
      try { response = await this.read(output); }
      catch (e) {
        uncertain = true;
        throw new Error(`Illustrator result could not be read: ${e.message}. Inspect the application, then call illustrator_recover; recovery lock: ${this.lock}`, { cause: e });
      }
      if (!response.ok) {
        const error = new Error(`Illustrator: ${response.error.message} (line ${response.error.line ?? '?'}, number ${response.error.number ?? '?'})`);
        error.details = response.error;
        throw error;
      }
      return response.value;
    } finally {
      // Uncertain executions keep their files and lock until illustrator_recover confirms that Illustrator is idle.
      if (uncertain) { this.keepFiles = true; await this.mark({ state: 'uncertain' }).catch(() => {}); }
      else await Promise.all([rm(script, { force: true }), rm(output, { force: true }), locked && rm(this.lock, { recursive: true, force: true })]);
    }
  }

  // Illustrator runs one script at a time, so a completed probe proves that the earlier script has ended.
  async recoverLock({ force = false, timeout = 15000 } = {}) {
    const owner = await this.owner();
    if (!owner) return { recovered: false, message: 'There is no pending lock; nothing to recover.' };
    if (owner.pid && owner.state !== 'uncertain' && owner.pid !== process.pid && alive(owner.pid) && !force) throw new Error(`Another client (process ${owner.pid}) is running an operation since ${owner.startedAt}. Wait for it, or pass force:true if that client has stopped responding.`);
    const directory = await this.session(), id = ++this.count;
    const script = join(directory, `operation-${id}.jsx`), output = join(directory, `result-${id}.json`);
    await writeFile(script, buildScript('return {version:app.version,documents:app.documents.length};', {}, output, { registry: this.registry, runtimeFile: this.runtimeFile }), { mode: 0o600 });
    let probe;
    try { await this.dispatch(script, undefined, timeout); probe = await this.read(output); if (!probe.ok) throw new Error(probe.error.message); }
    catch (e) { this.keepFiles = true; throw new Error(`Illustrator does not answer yet: ${e.stderr?.trim() || e.message}. It may still be working or showing a dialog. The lock was kept: ${this.lock}`, { cause: e }); }
    const files = [owner.script, owner.output].filter(path => typeof path === 'string' && dirname(dirname(path)) === tmpdir() && basename(dirname(path)).startsWith('illustrator-mcp-'));
    let previous = null;
    if (files.length === 2) previous = await this.read(files[1]).catch(() => null);
    await Promise.all([script, output, ...files].map(path => rm(path, { force: true })));
    await rm(this.lock, { recursive: true, force: true });
    this.keepFiles = false;
    return { recovered: true, startedAt: owner.startedAt ?? null, previousFinished: previous !== null, previousResult: previous, application: probe.value, message: previous ? 'The earlier operation had finished; its result is included. Do not repeat it.' : 'The earlier operation left no result and may be partially applied. Inspect the document before repeating it.' };
  }
}
