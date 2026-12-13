'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function loadLogger(failTables = []) {
  const calls = [];
  const builder = (table) => ({
    insert(rows) {
      calls.push({ table, rows });
      const failed = failTables.includes(table);
      const result = { data: { id: `${table}-id` }, error: failed ? { message: 'boom' } : null };
      const chain = { select: () => chain, single: () => Promise.resolve(result), then: (res, rej) => Promise.resolve(result).then(res, rej) };
      return chain;
    },
  });
  const sbPath = require.resolve('../app/db/supabase_client');
  const logPath = require.resolve('../app/pipeline/jsonl_logger');
  delete require.cache[logPath];
  require.cache[sbPath] = { id: sbPath, filename: sbPath, loaded: true, exports: { from: builder } };
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jl-')), 'log.jsonl');
  process.env.BIAS_JSONL_PATH = file;
  return { logger: require('../app/pipeline/jsonl_logger'), calls, file };
}

const result = {
  userId: 'u1', modelId: 'm1', inputText: 'hello', finalResponse: 'fin', wrapperTriggered: false,
  inputBiasScore: 10, outputBiasScore: -1, confidenceLevel: 'LOW', wrapperReasoning: 'r',
  originalResponse: 'orig', wrapperPrompt: null,
  protectedAttributes: [{ attribute: 'age', confidence: 0.9, matched_text: 'old', detection_method: 'regex' }],
  proxyVariables: [{ variable: 'zip', mapped_to: 'race', confidence: 0.5 }],
  decisionPoints: [], latencyMs: 5,
};

test('writes all tables and JSONL, mapping negative output score to null', async () => {
  const { logger, calls, file } = loadLogger();
  const id = await logger.logInteraction(result);
  assert.equal(id, 'sessions-id');
  assert.deepEqual(calls.map((c) => c.table), ['sessions', 'bias_reports', 'protected_attribute_findings', 'proxy_variable_findings', 'log_entries']);
  assert.equal(calls[1].rows.output_bias_score, null);
  const line = JSON.parse(fs.readFileSync(file, 'utf8').trim());
  assert.equal(line.session_id, 'sessions-id');
});

test('child insert failure is logged but JSONL is still written', async () => {
  const { logger, file } = loadLogger(['protected_attribute_findings', 'log_entries']);
  const errors = [];
  const orig = console.error;
  console.error = (m) => errors.push(m);
  try {
    await logger.logInteraction(result);
  } finally {
    console.error = orig;
  }
  assert.equal(errors.length, 2);
  assert.match(errors[0], /protected_attribute_findings/);
  assert.ok(fs.existsSync(file));
});

test('session insert failure throws', async () => {
  const { logger } = loadLogger(['sessions']);
  await assert.rejects(() => logger.logInteraction(result), /Session insert failed: boom/);
});
