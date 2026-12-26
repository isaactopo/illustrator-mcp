import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { resolve4 } from 'node:dns/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const state = join(root, '.remote');
await mkdir(state, { recursive: true, mode: 0o700 });
const passwordPath = join(state, 'owner-password');
let password = process.env.ILLUSTRATOR_MCP_PASSWORD;
if (!password) {
  try { password = (await readFile(passwordPath, 'utf8')).trim(); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    password = randomBytes(32).toString('base64url');
    await writeFile(passwordPath, password + '\n', { mode: 0o600, flag: 'wx' });
  }
}
if (password.length < 32) throw new Error('Owner password must contain at least 32 characters.');
const port = Number(process.env.PORT || 3040);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be 1–65535.');
const local = `http://127.0.0.1:${port}`;
const children = [];
let stopped = false;
function stop(code = 0) {
  if (stopped) return;
  stopped = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
}
process.once('SIGINT', () => stop());
process.once('SIGTERM', () => stop());
function child(command, args, options = {}) {
  const spawned = spawn(command, args, { cwd: root, ...options });
  children.push(spawned);
  spawned.once('error', error => { console.error(error.message); stop(1); });
  spawned.once('exit', (code, signal) => {
    if (!stopped) { console.error(`${command} stopped (${signal || code}).`); stop(code || 1); }
  });
  return spawned;
}
try {
  const logPath=join(state,'tunnel.log');
  await writeFile(logPath, '', {mode:0o600});
  const tunnel = child('cloudflared', ['tunnel', '--no-autoupdate', '--url', local, '--protocol', 'http2', '--edge-ip-version', '4'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const publicUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Cloudflare did not create a tunnel within 45 seconds.')), 45000);
    let log = '';
    const inspect = chunk => {
      appendFile(logPath,chunk).catch(error=>{console.error('Cannot write tunnel log: '+error.message);stop(1);});
      log = (log + chunk.toString()).slice(-16384);
      const match = log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    };
    tunnel.stdout.on('data', inspect); tunnel.stderr.on('data', inspect);
    tunnel.once('error', error => { clearTimeout(timer); reject(error); });
    tunnel.once('exit', () => { clearTimeout(timer); reject(new Error('Cloudflare exited before creating a tunnel.')); });
  });
  child(process.execPath, [join(root, 'src/cli.js'), '--http'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PORT: String(port), ILLUSTRATOR_MCP_PUBLIC_URL: publicUrl, ILLUSTRATOR_MCP_PASSWORD: password } });
  let ready = false, lastError = 'no response';
  for (let attempt = 0; attempt < 120 && !stopped; attempt++) {
    try {
      // Wait for published DNS before the OS can cache an initial NXDOMAIN.
      await resolve4(new URL(publicUrl).hostname);
      const health = await fetch(`${publicUrl}/health`, { signal: AbortSignal.timeout(3000) });
      const result = await health.json();
      if (health.ok && result.service === 'illustrator-mcp') { ready = true; break; }
      lastError='HTTP '+health.status;
    } catch(error) { lastError=error.cause?.code || error.message; }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.ok(ready, 'Remote Illustrator server did not become ready: '+lastError+'. See '+logPath);
  assert.equal((await fetch(`${publicUrl}/mcp`, { method: 'POST', signal: AbortSignal.timeout(10000) })).status, 401, 'Remote MCP must reject anonymous requests.');
  const metadata = await (await fetch(`${publicUrl}/.well-known/oauth-protected-resource/mcp`, { signal: AbortSignal.timeout(10000) })).json();
  assert.equal(metadata.resource, `${publicUrl}/mcp`, 'OAuth resource must match the public endpoint.');
  const connection = { url: `${publicUrl}/mcp`, startedAt: new Date().toISOString(), temporary: true, passwordFile: process.env.ILLUSTRATOR_MCP_PASSWORD ? null : passwordPath };
  await writeFile(join(state, 'connection.json'), JSON.stringify(connection, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify(connection, null, 2));
  console.log('Remote MCP verified. Keep this process running. The URL changes when restarted.');
} catch (error) { console.error(error.message); stop(1); }
