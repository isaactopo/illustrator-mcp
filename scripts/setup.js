import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { clientConfigs } from '../src/config.js';
import { mergeServerConfig } from '../src/setup.js';

if (!['darwin','win32'].includes(process.platform)) throw new Error('Install on the Mac or Windows computer running Illustrator.');
const root=fileURLToPath(new URL('../',import.meta.url));
const config=await clientConfigs();
const home=homedir();
const desktop=process.platform==='darwin'?join(home,'Library/Application Support/Claude/claude_desktop_config.json'):join(process.env.APPDATA||join(home,'AppData/Roaming'),'Claude/claude_desktop_config.json');
const entries=[
  [desktop,['mcpServers'],config.claudeDesktop.mcpServers.illustrator],
  [join(home,'.claude.json'),['mcpServers'],config.claudeDesktop.mcpServers.illustrator],
  [join(process.env.XDG_CONFIG_HOME||join(home,'.config'),'opencode/opencode.json'),['mcp','servers'],config.opencode.mcp.servers.illustrator],
  [join(root,'.mcp.json'),['mcpServers'],config.claudeDesktop.mcpServers.illustrator],
  [join(root,'opencode.json'),['mcp','servers'],config.opencode.mcp.servers.illustrator]
];
for(const [path,section,server] of entries){
  const result=await mergeServerConfig(path,section,server);
  console.log(`${result.changed?'Configured':'Already configured'}: ${path}`);
  if(result.backup)console.log('Backup: '+result.backup);
}
await mkdir(join(root,'examples'),{recursive:true});
for(const [name,value] of [['clients',config],['claude-desktop',config.claudeDesktop],['opencode',config.opencode]])await writeFile(join(root,'examples',name+'.json'),JSON.stringify(value,null,2)+'\n');
try {
  const exec=promisify(execFile);
  const suffix='?location%5Bdirectory%5D='+encodeURIComponent(root.replace(/[\\/]$/,''));
  await exec('opencode',['api','put','/api/experimental/mcp/illustrator'+suffix,'--data',JSON.stringify({config:config.opencode.mcp.servers.illustrator})],{timeout:20000});
  await exec('opencode',['api','post','/api/experimental/mcp/illustrator/connect'+suffix],{timeout:20000});
  const {stdout}=await exec('opencode',['api','get','/api/mcp'+suffix],{timeout:20000});
  const status=JSON.parse(stdout).data.find(server=>server.name==='illustrator')?.status?.status;
  console.log('OpenCode Illustrator connection: '+status);
} catch(error) {
  console.log(error.code==='ENOENT'?'OpenCode CLI is not installed; its configuration is ready.':'OpenCode configuration is ready; restart OpenCode to activate it.');
}
console.log('\nInstallation complete. Restart Claude Desktop. Open a new Claude Code or OpenCode session.');
console.log('Check Illustrator: npm run doctor');
console.log('ChatGPT remote connection: see docs/installation.md');
