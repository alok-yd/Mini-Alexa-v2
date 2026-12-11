import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePrivateApi } from './privateApi.mjs';

function responseRecorder() {
  return {
    status: 0,
    payload: null,
    writeHead(status) { this.status = status; },
    end(body) { this.payload = JSON.parse(body); },
  };
}

test('ignores routes outside the private API', async () => {
  const response = responseRecorder();
  const handled = await handlePrivateApi({ method: 'GET', headers: {} }, response, '/api/chat', async () => ({}), (res, status, payload) => {
    res.writeHead(status); res.end(JSON.stringify(payload));
  });
  assert.equal(handled, false);
});

test('disables private endpoints unless the access token is configured', async () => {
  const previous = process.env.MINI_ALEXA_ACCESS_TOKEN;
  delete process.env.MINI_ALEXA_ACCESS_TOKEN;
  try {
    const response = responseRecorder();
    const handled = await handlePrivateApi({ method: 'GET', headers: {} }, response, '/api/private/tasks', async () => ({}), (res, status, payload) => {
      res.writeHead(status); res.end(JSON.stringify(payload));
    });
    assert.equal(handled, true);
    assert.equal(response.status, 503);
  } finally {
    if (previous === undefined) delete process.env.MINI_ALEXA_ACCESS_TOKEN;
    else process.env.MINI_ALEXA_ACCESS_TOKEN = previous;
  }
});

test('rejects requests with an incorrect bearer token before database access', async () => {
  const previous = process.env.MINI_ALEXA_ACCESS_TOKEN;
  process.env.MINI_ALEXA_ACCESS_TOKEN = 'a'.repeat(40);
  try {
    const response = responseRecorder();
    const handled = await handlePrivateApi({ method: 'GET', headers: { authorization: 'Bearer wrong' } }, response, '/api/private/tasks', async () => ({}), (res, status, payload) => {
      res.writeHead(status); res.end(JSON.stringify(payload));
    });
    assert.equal(handled, true);
    assert.equal(response.status, 401);
  } finally {
    if (previous === undefined) delete process.env.MINI_ALEXA_ACCESS_TOKEN;
    else process.env.MINI_ALEXA_ACCESS_TOKEN = previous;
  }
});
