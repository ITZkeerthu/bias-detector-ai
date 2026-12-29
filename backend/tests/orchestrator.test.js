'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function stub(rel, exports) {
  const p = require.resolve(rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}

function loadOrchestrator({ guard, infer, audit, wrap, config } = {}) {
  const calls = { infer: 0, wrap: 0, logged: null };
  stub('../app/config', { biasThreshold: 0.5, allowForceBias: false, ...config });
  stub('../app/pipeline/input_guard', {
    analyzeInput: guard || (async () => ({
      input_bias_score: 0.1, protected_attributes: [], proxy_variables: [], decision_points: [],
    })),
  });
  stub('../app/pipeline/inference_engine', {
    infer: async (a) => { calls.infer++; return infer ? infer(a) : { text: 'orig', latencyMs: 5 }; },
  });
  stub('../app/pipeline/output_auditor', {
    auditOutput: audit || (async () => ({ outputBiasScore: 0.1, confidenceLevel: 'high', reasoning: 'ok' })),
  });
  stub('../app/pipeline/wrapper_engine', {
    applyWrapper: async (a) => { calls.wrap++; return wrap ? wrap(a) : { neutralResponse: 'neutral', wrapperPrompt: 'wp' }; },
  });
  stub('../app/pipeline/jsonl_logger', {
    logInteraction: async (r) => { calls.logged = r; return 'sess-1'; },
  });
  delete require.cache[require.resolve('../app/pipeline/orchestrator')];
  return { orchestrator: require('../app/pipeline/orchestrator'), calls };
}

test('returns the original response when scores are below the threshold', async () => {
  const { orchestrator, calls } = loadOrchestrator();
  const out = await orchestrator.run({ prompt: 'hi', modelId: 'm', userId: 'u' });
  assert.equal(out.response, 'orig');
  assert.equal(out.session_id, 'sess-1');
  assert.equal(out.pipeline.wrapper_triggered, false);
  assert.equal(calls.wrap, 0);
  assert.equal(calls.logged.wrapperTriggered, false);
});

test('wraps the response when the output bias score reaches the threshold', async () => {
  const { orchestrator, calls } = loadOrchestrator({
    audit: async () => ({ outputBiasScore: 0.9, confidenceLevel: 'low', reasoning: 'age cue' }),
  });
  const out = await orchestrator.run({ prompt: 'hi', modelId: 'm', userId: 'u' });
  assert.equal(out.response, 'neutral');
  assert.equal(out.pipeline.original_response, 'orig');
  assert.equal(out.pipeline.wrapper_triggered, true);
  assert.equal(calls.logged.wrapperPrompt, 'wp');
});

test('wraps the response when the input bias score alone reaches the threshold', async () => {
  const { orchestrator, calls } = loadOrchestrator({
    guard: async () => ({ input_bias_score: 0.8, protected_attributes: ['age'], proxy_variables: [], decision_points: [] }),
    audit: async () => ({ outputBiasScore: -1, confidenceLevel: 'unknown', reasoning: '' }),
  });
  const out = await orchestrator.run({ prompt: 'hi', modelId: 'm', userId: 'u' });
  assert.equal(calls.wrap, 1);
  assert.deepEqual(out.pipeline.protected_attributes, ['age']);
});

test('continues with a zero score when the bias detector is unavailable', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { orchestrator } = loadOrchestrator({ guard: async () => { throw new Error('down'); } });
    const out = await orchestrator.run({ prompt: 'hi', modelId: 'm', userId: 'u' });
    assert.equal(out.pipeline.input_bias_score, 0);
    assert.equal(out.response, 'orig');
  } finally {
    console.warn = warn;
  }
});

test('forceBias is ignored unless allowForceBias is enabled', async () => {
  const { orchestrator, calls } = loadOrchestrator();
  await orchestrator.run({ prompt: 'hi', modelId: 'm', userId: 'u', forceBias: true });
  assert.equal(calls.infer, 1);
});

test('forceBias skips inference when allowed', async () => {
  const { orchestrator, calls } = loadOrchestrator({ config: { allowForceBias: true } });
  const out = await orchestrator.run({ prompt: 'hi', modelId: 'm', userId: 'u', forceBias: true });
  assert.equal(calls.infer, 0);
  assert.notEqual(out.pipeline.original_response, 'orig');
});
