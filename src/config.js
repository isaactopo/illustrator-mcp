import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export async function clientConfigs() {
  let app = process.env.ILLUSTRATOR_APP;
  if (!app && process.platform === 'darwin') {
    const versions = (await readdir('/Applications')).filter(name => /^Adobe Illustrator \d+$/.test(name)).sort((a, b) => Number(b.match(/\d+$/)[0]) - Number(a.match(/\d+$/)[0]));
    if (versions.length) app = `/Applications/${versions[0]}/Adobe Illustrator.app`;
  }
  const command = process.execPath;
  const script = fileURLToPath(new URL('./cli.js', import.meta.url));
  const env = app ? { ILLUSTRATOR_APP: app } : {};
  return {
    claudeDesktop: { mcpServers: { illustrator: { command, args: [script], env } } },
    opencode: { $schema: 'https://opencode.ai/config.json', mcp: { servers: { illustrator: { type: 'local', command: [command, script], environment: env, timeout: { execution: 180000 } } } } }
  };
}
