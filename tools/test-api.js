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

// ---- mail intake: POST /api/mail/inbound (api/src/lib/mail-logic.js) ----

const { handleMailInbound, MAX_REQUEST_BYTES, MAX_MAIL_BODY_BYTES } = require('../api/src/lib/mail-logic');

const KEY = 'test-secret';
const NOW = 1700000000000;
const mailBody = (overrides = {}) =>
  JSON.stringify({ from: 'Ann Example <ann@customer.example>', subject: 'Hi', body: 'Body text', messageId: '<m1@customer.example>', ...overrides });
const mailReq = (overrides = {}) => ({ method: 'POST', providedKey: KEY, configuredKey: KEY, bodyText: mailBody(), ...overrides });

// A state document must exist before mail is accepted.
async function initStore(state = { tickets: [] }) {
  const storage = createMemoryStorage();
  const res = await handle({ method: 'PUT', bodyText: putBody(null, state) }, storage);
  assert.equal(res.status, 200);
  return storage;
}
async function readState(storage) {
  const res = await handle({ method: 'GET', v: null }, storage);
  return res.json.state;
}

test('mail: missing or empty MAIL_INBOUND_KEY returns 503', async () => {
  const storage = await initStore();
  for (const configuredKey of [undefined, '', '   ']) {
    const res = await handleMailInbound(mailReq({ configuredKey }), storage, NOW);
    assert.deepEqual(res, { status: 503, json: { error: 'mail intake is not configured' } });
  }
});

test('mail: wrong or missing x-desk-key returns 401 and stores nothing', async () => {
  const storage = await initStore();
  assert.equal((await handleMailInbound(mailReq({ providedKey: 'wrong' }), storage, NOW)).status, 401);
  assert.equal((await handleMailInbound(mailReq({ providedKey: null }), storage, NOW)).status, 401);
  assert.equal((await handleMailInbound(mailReq({ providedKey: KEY + 'x' }), storage, NOW)).status, 401);
  assert.deepEqual((await readState(storage)).inbound, undefined);
});

test('mail: invalid sender address returns 400', async () => {
  const storage = await initStore();
  const res = await handleMailInbound(mailReq({ bodyText: mailBody({ from: 'not-an-address' }) }), storage, NOW);
  assert.equal(res.status, 400);
  const obj = await handleMailInbound(mailReq({ bodyText: mailBody({ from: { name: 'X', address: 'a@b' } }) }), storage, NOW);
  assert.equal(obj.status, 400);
});

test('mail: happy path returns 202 and appends the normalised email to inbound', async () => {
  const storage = await initStore();
  const res = await handleMailInbound(mailReq(), storage, NOW);
  assert.deepEqual(res, { status: 202, json: { queued: true } });
  const state = await readState(storage);
  assert.deepEqual(state.inbound, [
    {
      from: { name: 'Ann Example', address: 'ann@customer.example' },
      subject: 'Hi',
      body: 'Body text',
      to: null,
      receivedAt: NOW,
      messageId: '<m1@customer.example>',
    },
  ]);
  assert.deepEqual(state.tickets, []);
});

test('mail: from as object and receivedAt as ISO string are accepted', async () => {
  const storage = await initStore();
  const body = JSON.stringify({
    from: { name: '', address: 'Bob@Customer.example ' },
    subject: 'x',
    body: 'y',
    to: 'support@northwind-msp.example',
    receivedAt: '2026-01-02T03:04:05Z',
  });
  assert.equal((await handleMailInbound(mailReq({ bodyText: body }), storage, NOW)).status, 202);
  const [raw] = (await readState(storage)).inbound;
  assert.equal(raw.from.address, 'bob@customer.example');
  assert.equal(raw.from.name, 'bob@customer.example');
  assert.equal(raw.receivedAt, Date.parse('2026-01-02T03:04:05Z'));
  assert.equal(raw.to, 'support@northwind-msp.example');
  assert.equal(raw.messageId, null);
});

test('mail: a messageId already in inbound returns 200 duplicate and is not appended twice', async () => {
  const storage = await initStore();
  assert.equal((await handleMailInbound(mailReq(), storage, NOW)).status, 202);
  const again = await handleMailInbound(mailReq(), storage, NOW);
  assert.deepEqual(again, { status: 200, json: { duplicate: true } });
  assert.equal((await readState(storage)).inbound.length, 1);
});

test('mail: a messageId already tracked in emails returns 200 duplicate', async () => {
  const storage = await initStore({
    tickets: [],
    emails: [{ id: 'EM-1001', messageId: '<m1@customer.example>' }],
  });
  const res = await handleMailInbound(mailReq(), storage, NOW);
  assert.deepEqual(res, { status: 200, json: { duplicate: true } });
  assert.equal((await readState(storage)).inbound, undefined);
});

test('mail: no state yet returns 409 and asks to open the site once', async () => {
  const res = await handleMailInbound(mailReq(), createMemoryStorage(), NOW);
  assert.deepEqual(res, { status: 409, json: { error: 'open the site once to initialise the demo data' } });
});

test('mail: request over 256 KB returns 413', async () => {
  const storage = await initStore();
  const res = await handleMailInbound(mailReq({ bodyText: 'x'.repeat(MAX_REQUEST_BYTES + 1) }), storage, NOW);
  assert.equal(res.status, 413);
});

test('mail: stored body over 100 KB returns 413', async () => {
  const storage = await initStore();
  const big = JSON.stringify({ from: 'ann@customer.example', subject: 's', body: 'a'.repeat(MAX_MAIL_BODY_BYTES + 1) });
  const res = await handleMailInbound(mailReq({ bodyText: big }), storage, NOW);
  assert.equal(res.status, 413);
});

test('mail: subject over 500 characters returns 400', async () => {
  const storage = await initStore();
  const res = await handleMailInbound(mailReq({ bodyText: mailBody({ subject: 's'.repeat(501) }) }), storage, NOW);
  assert.equal(res.status, 400);
});

test('mail: HTML body is stripped to text', async () => {
  const storage = await initStore();
  const html =
    '<html><head><style>p{color:red}</style></head><body><p>Hello&nbsp;<b>Ann</b></p>' +
    '<p>Line &amp; more</p><script>alert(1)</script></body></html>';
  assert.equal((await handleMailInbound(mailReq({ bodyText: mailBody({ body: html }) }), storage, NOW)).status, 202);
  const [raw] = (await readState(storage)).inbound;
  assert.equal(raw.body, 'Hello Ann\nLine & more');
});

test('mail: a write conflict is retried and the email is still stored', async () => {
  const base = createMemoryStorage();
  await handle({ method: 'PUT', bodyText: putBody(null, { tickets: [] }) }, base);
  let reads = 0;
  let interfered = false;
  const storage = {
    read: async () => {
      reads += 1;
      return base.read();
    },
    write: async (text, cond) => {
      if (!interfered) {
        // Another writer sneaks in between our read and our write.
        interfered = true;
        const cur = await base.read();
        const other = JSON.parse(cur.text);
        other.tickets.push({ id: 'CS-CONCURRENT' });
        await base.write(JSON.stringify(other), { ifMatch: cur.etag });
      }
      return base.write(text, cond);
    },
  };
  const res = await handleMailInbound(mailReq(), storage, NOW);
  assert.equal(res.status, 202);
  assert.equal(reads, 2);
  const state = await readState(base);
  assert.deepEqual(state.tickets, [{ id: 'CS-CONCURRENT' }]);
  assert.equal(state.inbound.length, 1);
});

test('mail: conflicts on every attempt give up with 409 after 5 tries', async () => {
  const base = createMemoryStorage();
  await handle({ method: 'PUT', bodyText: putBody(null, { tickets: [] }) }, base);
  let writes = 0;
  const storage = {
    read: () => base.read(),
    write: async () => {
      writes += 1;
      const err = new Error('conflict');
      err.conflict = true;
      throw err;
    },
  };
  const res = await handleMailInbound(mailReq(), storage, NOW);
  assert.equal(res.status, 409);
  assert.equal(writes, 5);
});

test('mail: GET returns 405', async () => {
  const res = await handleMailInbound(mailReq({ method: 'GET' }), createMemoryStorage(), NOW);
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
