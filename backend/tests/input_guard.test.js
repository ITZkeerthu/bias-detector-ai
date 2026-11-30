'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { analyzeInput } = require('../app/pipeline/input_guard');
const config = require('../app/config');

const realFetch = global.fetch;
test.afterEach(() => { global.fetch = realFetch; });

test('POSTs text and general context to the detector /analyze endpoint', async () => {
  let seen;
  global.fetch = async (url, opts) => {
    seen = { url, opts };
    return { ok: true, json: async () => ({ input_bias_score: 12 }) };
  };
  const out = await analyzeInput('hello');
  assert.equal(seen.url, `${config.biasDetectorUrl}/analyze`);
  assert.equal(seen.opts.method, 'POST');
  assert.equal(seen.opts.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(seen.opts.body), { text: 'hello', context: 'general' });
  assert.ok(seen.opts.signal, 'request should carry a timeout signal');
  assert.deepEqual(out, { input_bias_score: 12 });
});

test('throws with status and body when the detector responds with an error', async () => {
  global.fetch = async () => ({ ok: false, status: 503, text: async () => 'unavailable' });
  await assert.rejects(analyzeInput('x'), /Bias detector returned 503: unavailable/);
});

test('propagates network failures', async () => {
  global.fetch = async () => { throw new Error('ECONNREFUSED'); };
  await assert.rejects(analyzeInput('x'), /ECONNREFUSED/);
});
