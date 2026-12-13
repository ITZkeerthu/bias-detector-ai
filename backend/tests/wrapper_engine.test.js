'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function loadWrapper(inferImpl) {
  const infPath = require.resolve('../app/pipeline/inference_engine');
  const wrapPath = require.resolve('../app/pipeline/wrapper_engine');
  delete require.cache[wrapPath];
  require.cache[infPath] = { id: infPath, filename: infPath, loaded: true, exports: { infer: inferImpl } };
  return require('../app/pipeline/wrapper_engine');
}

test('builds the wrapper prompt and returns the neutralised text', async () => {
  let seen;
  const { applyWrapper } = loadWrapper(async (args) => { seen = args; return { text: 'neutral' }; });
  const out = await applyWrapper({ inputText: 'in', originalResponse: 'biased', biasReport: { reasoning: 'age cue' }, modelId: 'm1' });
  assert.equal(out.neutralResponse, 'neutral');
  assert.equal(out.wrapperPrompt, seen.prompt);
  assert.match(seen.prompt, /ORIGINAL INPUT:\nin/);
  assert.match(seen.prompt, /BIASED RESPONSE TO NEUTRALIZE:\nbiased/);
  assert.match(seen.prompt, /age cue/);
  assert.equal(seen.modelId, 'm1');
  assert.match(seen.systemPrompt, /bias mitigation specialist/);
});

test('falls back to a default reasoning string', async () => {
  const { applyWrapper } = loadWrapper(async () => ({ text: 'x' }));
  const out = await applyWrapper({ inputText: 'i', originalResponse: 'o', biasReport: {}, modelId: 'm' });
  assert.match(out.wrapperPrompt, /High bias score detected/);
});

test('propagates inference errors', async () => {
  const { applyWrapper } = loadWrapper(async () => { throw new Error('down'); });
  await assert.rejects(() => applyWrapper({ inputText: 'i', originalResponse: 'o', biasReport: {}, modelId: 'm' }), /down/);
});
