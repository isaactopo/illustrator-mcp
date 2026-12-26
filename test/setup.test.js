import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mergeServerConfig } from '../src/setup.js';

test('installer preserves other settings, backs up existing files and is idempotent',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'illustrator-install-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'config.json');const original={theme:'dark',mcp:{servers:{other:{type:'remote',url:'https://example.com/mcp'}}}};
  await writeFile(path,JSON.stringify(original));const server={type:'local',command:['node','/path with spaces/cli.js']};
  const result=await mergeServerConfig(path,['mcp','servers'],server);
  assert.deepEqual(JSON.parse(await readFile(result.backup,'utf8')),original);
  const configured=JSON.parse(await readFile(path,'utf8'));assert.equal(configured.theme,'dark');assert.deepEqual(configured.mcp.servers.other,original.mcp.servers.other);assert.deepEqual(configured.mcp.servers.illustrator,server);
  assert.equal((await mergeServerConfig(path,['mcp','servers'],server)).changed,false);
});

test('installer refuses malformed configuration without replacing it',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'illustrator-install-invalid-'));t.after(()=>rm(dir,{recursive:true,force:true}));const path=join(dir,'config.json');
  await writeFile(path,'invalid JSON');await assert.rejects(mergeServerConfig(path,['mcpServers'],{}));assert.equal(await readFile(path,'utf8'),'invalid JSON');
  await writeFile(path,'{"mcpServers":[]}');await assert.rejects(mergeServerConfig(path,['mcpServers'],{}),/Invalid configuration section/);
});
