#!/usr/bin/env node
'use strict';

// Tests for api/src/lib/state-logic.js with the in-memory storage adapter.
// Run: node tools/test-api.js   (no dependencies, no network)

const assert = require('node:assert/strict');
const { handle, MAX_BODY_BYTES } = require('../api/src/lib/state-logic');
const { createMemoryStorage } = require('./dev-server');

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const stateWith = (id) => ({ tickets: [{ id }] });
const putBody = (etag, state) => JSON.stringify({ etag, state });

test('empty store: GET returns null etag and state', async () => {
  const storage = createMemoryStorage();
  const res = await handle({ method: 'GET', v: null, bodyText: '' }, storage);
  assert.deepEqual(res, { status: 200, json: { etag: null, state: null } });
});

test('first write with null etag creates the state', async () => {
  const storage = createMemoryStorage();
  const res = await handle({ method: 'PUT', bodyText: putBody(null, stateWith(1)) }, storage);
  assert.equal(res.status, 200);
  assert.equal(typeof res.json.etag, 'string');
  const read = await handle({ method: 'GET', v: null }, storage);
  assert.equal(read.json.etag, res.json.etag);
  assert.deepEqual(read.json.state, stateWith(1));
});

test('GET with the current etag returns 204 and no body', async () => {
  const storage = createMemoryStorage();
  const written = await handle({ method: 'PUT', bodyText: putBody(null, stateWith(1)) }, storage);
  const res = await handle({ method: 'GET', v: written.json.etag }, storage);
  assert.deepEqual(res, { status: 204 });
});

test('GET with an old etag returns 200 with the current state', async () => {
  const storage = createMemoryStorage();
  const first = await handle({ method: 'PUT', bodyText: putBody(null, stateWith(1)) }, storage);
  await handle({ method: 'PUT', bodyText: putBody(first.json.etag, stateWith(2)) }, storage);
  const res = await handle({ method: 'GET', v: first.json.etag }, storage);
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.state, stateWith(2));
});

test('write with the matching etag succeeds and changes the etag', async () => {
  const storage = createMemoryStorage();
  const first = await handle({ method: 'PUT', bodyText: putBody(null, stateWith(1)) }, storage);
  const second = await handle({ method: 'PUT', bodyText: putBody(first.json.etag, stateWith(2)) }, storage);
  assert.equal(second.status, 200);
  assert.notEqual(second.json.etag, first.json.etag);
});

test('stale write returns 409 with the current etag and state', async () => {
  const storage = createMemoryStorage();
  const first = await handle({ method: 'PUT', bodyText: putBody(null, stateWith(1)) }, storage);
  const second = await handle({ method: 'PUT', bodyText: putBody(first.json.etag, stateWith(2)) }, storage);
  const stale = await handle({ method: 'PUT', bodyText: putBody(first.json.etag, stateWith(3)) }, storage);
  assert.equal(stale.status, 409);
  assert.equal(stale.json.etag, second.json.etag);
  assert.deepEqual(stale.json.state, stateWith(2));
});

test('write with null etag when a state exists returns 409', async () => {
  const storage = createMemoryStorage();
  await handle({ method: 'PUT', bodyText: putBody(null, stateWith(1)) }, storage);
  const res = await handle({ method: 'PUT', bodyText: putBody(null, stateWith(9)) }, storage);
  assert.equal(res.status, 409);
  assert.deepEqual(res.json.state, stateWith(1));
});

test('invalid JSON returns 400', async () => {
  const res = await handle({ method: 'PUT', bodyText: '{not json' }, createMemoryStorage());
  assert.equal(res.status, 400);
});

test('state without a tickets array returns 400', async () => {
  const res = await handle({ method: 'PUT', bodyText: putBody(null, { people: [] }) }, createMemoryStorage());
  assert.equal(res.status, 400);
});

test('state that is not an object returns 400', async () => {
  const res = await handle({ method: 'PUT', bodyText: putBody(null, [1, 2]) }, createMemoryStorage());
  assert.equal(res.status, 400);
});

test('missing etag field returns 400', async () => {
  const res = await handle({ method: 'PUT', bodyText: JSON.stringify({ state: stateWith(1) }) }, createMemoryStorage());
  assert.equal(res.status, 400);
});

test('body larger than 2 MB returns 413', async () => {
  const res = await handle({ method: 'PUT', bodyText: 'x'.repeat(MAX_BODY_BYTES + 1) }, createMemoryStorage());
  assert.equal(res.status, 413);
});

test('body of exactly 2 MB is accepted', async () => {
  const base = putBody(null, { tickets: [], pad: '' });
  const body = putBody(null, { tickets: [], pad: 'x'.repeat(MAX_BODY_BYTES - base.length) });
  assert.equal(Buffer.byteLength(body, 'utf8'), MAX_BODY_BYTES);
  const res = await handle({ method: 'PUT', bodyText: body }, createMemoryStorage());
  assert.equal(res.status, 200);
});

test('unsupported method returns 405', async () => {
  const res = await handle({ method: 'DELETE', v: null, bodyText: '' }, createMemoryStorage());
  assert.equal(res.status, 405);
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log(`ok    ${t.name}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL  ${t.name}\n      ${err.message.split('\n').join('\n      ')}`);
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
