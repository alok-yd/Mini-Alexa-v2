import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getModelCandidates,
  isModelUnavailable,
  runWithModelFallback,
  getGeminiErrorMessage,
} from './modelFallback.mjs';

test('model candidate lists use configured fallbacks and remove duplicates', () => {
  assert.deepEqual(
    getModelCandidates('gemini-primary', 'gemini-secondary, gemini-third,gemini-secondary', ['ignored-default']),
    ['gemini-primary', 'gemini-secondary', 'gemini-third'],
  );
});

test('model candidate lists use safe defaults when no override is supplied', () => {
  assert.deepEqual(
    getModelCandidates('gemini-primary', '', ['gemini-secondary']),
    ['gemini-primary', 'gemini-secondary'],
  );
});

test('404 model availability errors are eligible for fallback', () => {
  assert.equal(
    isModelUnavailable({ status: 404, message: 'models/gemini-3.8-live is not found for API version v1alpha' }),
    true,
  );
});

test('model-specific permission errors can fall back, but quota and project errors cannot', () => {
  assert.equal(isModelUnavailable({ status: 403, message: 'The model is not enabled for this project.' }), true);
  assert.equal(isModelUnavailable({ status: 429, message: 'Quota exceeded.' }), false);
  assert.equal(isModelUnavailable({ status: 403, message: 'Permission denied for this project.' }), false);
});

test('model fallback continues to the next candidate and reports the selected model', async () => {
  const calls = [];
  const result = await runWithModelFallback({
    candidates: ['gemini-primary', 'gemini-secondary'],
    service: 'Gemini Live',
    invoke: async (model) => {
      calls.push(model);
      if (model === 'gemini-primary') {
        throw { status: 404, message: 'models/gemini-primary is not found' };
      }
      return { token: 'test-token' };
    },
  });

  assert.deepEqual(calls, ['gemini-primary', 'gemini-secondary']);
  assert.equal(result.model, 'gemini-secondary');
  assert.equal(result.fallbackUsed, true);
  assert.deepEqual(result.attemptedModels, ['gemini-primary', 'gemini-secondary']);
  assert.deepEqual(result.value, { token: 'test-token' });
});

test('model fallback stops immediately on quota errors', async () => {
  let calls = 0;
  await assert.rejects(
    runWithModelFallback({
      candidates: ['gemini-primary', 'gemini-secondary'],
      service: 'Gemini chat',
      invoke: async () => {
        calls += 1;
        throw Object.assign(new Error('Quota exceeded.'), { status: 429 });
      },
    }),
    /Quota exceeded/,
  );
  assert.equal(calls, 1);
});

test('all unavailable models produce a helpful configuration error', async () => {
  await assert.rejects(
    runWithModelFallback({
      candidates: ['gemini-primary', 'gemini-secondary'],
      service: 'Gemini Live',
      invoke: async (model) => {
        throw { status: 404, message: 'models/' + model + ' is not found' };
      },
    }),
    /None of the configured Gemini Live models are available.*gemini-primary, gemini-secondary/,
  );
});

test('API keys are redacted from diagnostic messages', () => {
  const message = getGeminiErrorMessage(
    { status: 400, message: 'Request failed using secret-key-123' },
    'secret-key-123',
    'Gemini Live token creation',
  );
  assert.equal(message.includes('secret-key-123'), false);
  assert.equal(message.includes('[redacted API key]'), true);
});
