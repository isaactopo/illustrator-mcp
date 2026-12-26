import { readFile, writeFile, mkdir, copyFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export async function mergeServerConfig(path, section, server) {
  let original = null;
  try { original = await readFile(path, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const config = original === null ? {} : JSON.parse(original);
  if (!config || Array.isArray(config) || typeof config !== 'object') throw new Error('Invalid configuration: ' + path);
  let target = config;
  for (const key of section) {
    if (target[key] === undefined) target[key] = {};
    if (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key])) throw new Error('Invalid configuration section: ' + key);
    target = target[key];
  }
  if (JSON.stringify(target.illustrator) === JSON.stringify(server)) return {changed:false,path};
  target.illustrator = server;
  await mkdir(dirname(path), {recursive:true,mode:0o700});
  const backup = original === null ? null : path + '.before-illustrator-' + randomUUID();
  if (backup) await copyFile(path, backup);
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(config, null, 2) + '\n', {mode:0o600,flag:'wx'});
    await rename(temporary, path);
  } finally { await rm(temporary, {force:true}); }
  return {changed:true,path,backup};
}
