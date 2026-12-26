import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, stat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { OwnerOAuthProvider } from '../src/auth.js';

const password = 'test-password-long-enough-for-the-owner';
const publicUrl = 'https://illustrator.example.com';

test('OAuth grants survive restart, persist hashed tokens and retain refresh/revocation behavior', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'illustrator-oauth-'));
  t.after(() => rm(directory, {recursive:true,force:true}));
  const stateFile = join(directory, 'oauth.json');
  const options = {password,publicUrl,stateFile};
  let provider = new OwnerOAuthProvider(options);
  const client = provider.clientsStore.registerClient({redirect_uris:['https://client.example/callback'],token_endpoint_auth_method:'none'});
  const tokens = provider.issue(client.client_id, ['illustrator']);
  const stored = await readFile(stateFile,'utf8');
  assert.ok(!stored.includes(tokens.access_token));
  assert.ok(!stored.includes(tokens.refresh_token));
  assert.equal((await stat(stateFile)).mode & 0o777, 0o600);
  provider = new OwnerOAuthProvider(options);
  assert.ok(await provider.clientsStore.getClient(client.client_id));
  assert.equal((await provider.verifyAccessToken(tokens.access_token)).clientId, client.client_id);
  const renewed = await provider.exchangeRefreshToken(client, tokens.refresh_token);
  provider = new OwnerOAuthProvider(options);
  await assert.rejects(provider.exchangeRefreshToken(client,tokens.refresh_token),/Invalid refresh/);
  await provider.revokeToken(client,{token:renewed.refresh_token});
  provider = new OwnerOAuthProvider(options);
  await assert.rejects(provider.verifyAccessToken(tokens.access_token),/Invalid/);
  await assert.rejects(provider.verifyAccessToken(renewed.access_token),/Invalid/);
});

test('OAuth state fails closed on corruption and cannot authorize a different endpoint', async t => {
  const directory = await mkdtemp(join(tmpdir(),'illustrator-oauth-invalid-'));
  t.after(() => rm(directory,{recursive:true,force:true}));
  const stateFile=join(directory,'oauth.json');
  const provider=new OwnerOAuthProvider({password,publicUrl,stateFile});
  const client=provider.clientsStore.registerClient({redirect_uris:['https://client.example/callback']});
  const tokens=provider.issue(client.client_id,['illustrator']);
  const other=new OwnerOAuthProvider({password,publicUrl:'https://other.example.com',stateFile});
  await assert.rejects(other.verifyAccessToken(tokens.access_token),/Invalid/);
  await writeFile(stateFile,'not JSON');
  assert.throws(()=>new OwnerOAuthProvider({password,publicUrl,stateFile}),/Cannot load OAuth state/);
});
