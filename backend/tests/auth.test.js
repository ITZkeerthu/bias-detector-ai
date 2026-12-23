'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

// Stub the Supabase SDK, config and DB client so no dependencies or network are needed.
const state = { getUser: null, profile: null };
const stubs = {
  '@supabase/supabase-js': {
    createClient: () => ({ auth: { getUser: (t) => state.getUser(t) } }),
  },
};
const dbPath = path.resolve(__dirname, '../app/db/supabase_client.js');
const configPath = path.resolve(__dirname, '../app/config.js');
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (stubs[request]) return stubs[request];
  const resolved = (() => { try { return Module._resolveFilename(request, parent); } catch { return null; } })();
  if (resolved === dbPath) {
    return { from: () => ({ select: () => ({ eq: () => ({ single: async () => state.profile() }) }) }) };
  }
  if (resolved === configPath) return { supabase: { url: 'u', anonKey: 'k' } };
  return origLoad.call(this, request, parent, ...rest);
};
const { requireAuth, requireAdmin } = require('../app/middleware/auth');

function mockRes() {
  return {
    statusCode: null, body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
async function call(mw, headers) {
  const req = { headers };
  const res = mockRes();
  let nexted = false;
  await mw(req, res, () => { nexted = true; });
  return { req, res, nexted };
}

test('rejects missing or malformed Authorization header', async () => {
  for (const headers of [{}, { authorization: 'Basic abc' }]) {
    const { res, nexted } = await call(requireAuth, headers);
    assert.equal(res.statusCode, 401);
    assert.equal(nexted, false);
  }
});

test('rejects an invalid token', async () => {
  state.getUser = async () => ({ data: { user: null }, error: new Error('bad') });
  const { res, nexted } = await call(requireAuth, { authorization: 'Bearer t' });
  assert.equal(res.statusCode, 401);
  assert.equal(nexted, false);
});

test('rejects disabled accounts', async () => {
  state.getUser = async () => ({ data: { user: { id: '1', email: 'a@b.c' } }, error: null });
  state.profile = async () => ({ data: { role: 'admin', is_active: false } });
  const { res, nexted } = await call(requireAuth, { authorization: 'Bearer t' });
  assert.equal(res.statusCode, 403);
  assert.equal(nexted, false);
});

test('attaches user with default analyst role when no profile exists', async () => {
  state.getUser = async () => ({ data: { user: { id: '1', email: 'a@b.c' } }, error: null });
  state.profile = async () => ({ data: null });
  const { req, nexted } = await call(requireAuth, { authorization: 'Bearer t' });
  assert.equal(nexted, true);
  assert.deepEqual(req.user, { id: '1', email: 'a@b.c', role: 'analyst' });
});

test('responds 503 instead of hanging when the auth service throws', async () => {
  state.getUser = async () => { throw new Error('network down'); };
  const { res, nexted } = await call(requireAuth, { authorization: 'Bearer t' });
  assert.equal(res.statusCode, 503);
  assert.equal(nexted, false);
});

test('requireAdmin only lets admins through', async () => {
  state.getUser = async () => ({ data: { user: { id: '1', email: 'a@b.c' } }, error: null });
  state.profile = async () => ({ data: { role: 'analyst', is_active: true } });
  let r = await call(requireAdmin, { authorization: 'Bearer t' });
  assert.equal(r.res.statusCode, 403);
  assert.equal(r.nexted, false);
  state.profile = async () => ({ data: { role: 'admin', is_active: true } });
  r = await call(requireAdmin, { authorization: 'Bearer t' });
  assert.equal(r.nexted, true);
});
