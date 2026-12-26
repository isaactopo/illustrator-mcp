import { randomBytes, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { OAuthClientInformationFullSchema } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidGrantError, InvalidTokenError, InvalidScopeError, InvalidTargetError, InvalidClientMetadataError } from '@modelcontextprotocol/sdk/server/auth/errors.js';

const secret = () => randomBytes(32).toString('base64url');
const tokenKey = value => createHash('sha256').update(value).digest('hex');
const tokenState = z.object({clientId:z.string(),scopes:z.array(z.string()),grant:z.string(),resource:z.string().url(),kind:z.enum(['access','refresh']),expires:z.number().finite()});
const savedState = z.object({version:z.literal(1),resource:z.string().url(),clients:z.array(z.tuple([z.string(),z.unknown()])).max(1000),tokens:z.array(z.tuple([z.string().regex(/^[a-f0-9]{64}$/),tokenState])).max(10000)});
const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function equalSecret(a, b) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Personal, single-owner OAuth server. Only hashed bearer tokens are persisted.
export class OwnerOAuthProvider {
  constructor({ password, publicUrl, stateFile, now = () => Date.now() }) {
    if (!password || password.length < 32) throw new Error('ILLUSTRATOR_MCP_PASSWORD must contain at least 32 characters.');
    this.password = password;
    this.publicUrl = new URL(publicUrl);
    this.resource = new URL('/mcp', this.publicUrl).href;
    this.now = now;
    this.stateFile = stateFile;
    this.clients = new Map();
    this.pending = new Map();
    this.codes = new Map();
    this.tokens = new Map();
    this.restore();
    this.clientsStore = {
      getClient: id => this.clients.get(id),
      registerClient: client => {
        if (this.clients.size >= 1000) throw new InvalidClientMetadataError('Client limit reached; reset the server OAuth state to register more clients.');
        for (const redirect of client.redirect_uris) {
          const url = new URL(redirect);
          if (url.hash || url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new InvalidClientMetadataError('Redirects require HTTPS or loopback HTTP, without fragments or credentials.');
        }
        const registered = { ...client, client_id: secret(), client_id_issued_at: Math.floor(this.now() / 1000) };
        this.clients.set(registered.client_id, registered);
        this.persist();
        return registered;
      }
    };
  }

  restore() {
    if (!this.stateFile) return;
    let data;
    try {
      if (statSync(this.stateFile).size > 8 * 1024 * 1024) throw new Error('OAuth state exceeds 8 MiB');
      data = savedState.parse(JSON.parse(readFileSync(this.stateFile, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw new Error('Cannot load OAuth state: ' + error.message, {cause:error});
    }
    if (data.resource !== this.resource) return;
    for (const [id, value] of data.clients) {
      const client = OAuthClientInformationFullSchema.parse(value);
      if (client.client_id !== id) throw new Error('OAuth client state identity mismatch');
      this.clients.set(id, client);
    }
    for (const [key, value] of data.tokens) {
      if (value.resource !== this.resource || !this.clients.has(value.clientId)) throw new Error('OAuth token state identity mismatch');
      if (value.expires > this.now()) this.tokens.set(key, {...value,resource:new URL(value.resource)});
    }
  }
  persist() {
    if (!this.stateFile) return;
    mkdirSync(dirname(this.stateFile), {recursive:true,mode:0o700});
    const temporary = this.stateFile + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temporary, JSON.stringify({version:1,resource:this.resource,clients:[...this.clients],tokens:[...this.tokens]}), {mode:0o600,flag:'wx'});
      renameSync(temporary, this.stateFile);
    } finally { rmSync(temporary, {force:true}); }
  }
  prune() {
    for (const map of [this.pending, this.codes, this.tokens]) for (const [key, value] of map) if (value.expires <= this.now()) map.delete(key);
  }
  validate(resource, scopes) {
    if (resource && resource.href !== this.resource) throw new InvalidTargetError('This grant only authorizes the Illustrator MCP resource.');
    if (scopes?.some(scope => scope !== 'illustrator')) throw new InvalidScopeError('Only the illustrator scope is supported.');
  }
  async authorize(client, params, res) {
    this.prune();
    this.validate(params.resource, params.scopes);
    if (this.pending.size >= 1000) throw new InvalidGrantError('Too many pending authorizations.');
    const request = secret();
    this.pending.set(request, { client, params, expires: this.now() + 300000 });
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Authorize Illustrator access</title><h1>Authorize Illustrator access</h1><p>Client: ${escape(client.client_name || 'Unnamed client')}</p><p>Callback: ${escape(params.redirectUri)}</p><p>This grants full scripting access to Illustrator and files accessible to it. Enter your server owner password only if you started this connection.</p><form method="post" action="/approve"><input type="hidden" name="request" value="${request}"><label>Server owner password <input type="password" name="password" required autocomplete="current-password"></label><button type="submit">Authorize access</button></form></html>`);
  }
  approve(request, password) {
    this.prune();
    const pending = this.pending.get(request);
    if (!equalSecret(password, this.password) || !pending) throw new InvalidGrantError('Invalid password or expired authorization.');
    this.pending.delete(request);
    const code = secret();
    this.codes.set(code, { ...pending, expires: this.now() + 60000 });
    const url = new URL(pending.params.redirectUri);
    url.searchParams.set('code', code);
    if (pending.params.state !== undefined) url.searchParams.set('state', pending.params.state);
    return url.href;
  }
  code(client, code) {
    this.prune();
    const entry = this.codes.get(code);
    if (!entry || entry.client.client_id !== client.client_id) throw new InvalidGrantError('Invalid authorization code.');
    return entry;
  }
  async challengeForAuthorizationCode(client, code) { return this.code(client, code).params.codeChallenge; }
  issue(clientId, scopes, grant = secret()) {
    this.prune();
    if (this.tokens.size >= 10000) throw new InvalidGrantError('Token limit reached.');
    const access = secret(), refresh = secret();
    const data = { clientId, scopes, grant, resource: new URL(this.resource) };
    this.tokens.set(tokenKey(access), { ...data, kind: 'access', expires: this.now() + 3600000 });
    this.tokens.set(tokenKey(refresh), { ...data, kind: 'refresh', expires: this.now() + 7 * 86400000 });
    this.persist();
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 3600, scope: scopes.join(' ') };
  }
  async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource) {
    const entry = this.code(client, code);
    this.validate(resource, entry.params.scopes);
    if (redirectUri !== entry.params.redirectUri) throw new InvalidGrantError('Redirect URI mismatch.');
    this.codes.delete(code);
    return this.issue(client.client_id, entry.params.scopes?.length ? entry.params.scopes : ['illustrator']);
  }
  async exchangeRefreshToken(client, token, scopes, resource) {
    this.prune();
    const entry = this.tokens.get(tokenKey(token));
    if (!entry || entry.kind !== 'refresh' || entry.clientId !== client.client_id) throw new InvalidGrantError('Invalid refresh token.');
    this.validate(resource, scopes);
    if (scopes?.some(scope => !entry.scopes.includes(scope))) throw new InvalidScopeError('Scope escalation refused.');
    this.tokens.delete(tokenKey(token));
    return this.issue(client.client_id, scopes || entry.scopes, entry.grant);
  }
  async verifyAccessToken(token) {
    this.prune();
    const entry = this.tokens.get(tokenKey(token));
    if (!entry || entry.kind !== 'access') throw new InvalidTokenError('Invalid or expired access token.');
    return { token, clientId: entry.clientId, scopes: entry.scopes, expiresAt: Math.floor(entry.expires / 1000), resource: entry.resource };
  }
  async revokeToken(client, { token }) {
    const entry = this.tokens.get(tokenKey(token));
    if (entry?.clientId === client.client_id) {
      for (const [key, value] of this.tokens) if (value.grant === entry.grant) this.tokens.delete(key);
      this.persist();
    }
  }
}
