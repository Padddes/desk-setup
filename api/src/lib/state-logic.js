'use strict';

// Pure request handling for the single shared state document.
// No Azure imports: the same code runs in the Functions host (api/src/functions/state.js)
// and in the local dev server (tools/dev-server.js).
//
// req     = { method, v, bodyText }      v: query value of ?v= (string or null)
// storage = { read(), write(text, cond) }
//   read()             -> Promise<{ etag, text } | null>
//   write(text, cond)  -> Promise<etag>; cond is { ifMatch: etag } or { ifNoneMatch: '*' }
//                         and it throws an Error with .conflict === true on precondition failure
// Returns { status, json? }. A 204 has no json.

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function reply(status, json) {
  return json === undefined ? { status } : { status, json };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function handleGet(v, storage) {
  const current = await storage.read();
  if (!current) return reply(200, { etag: null, state: null });
  if (v && v === current.etag) return reply(204);
  return reply(200, { etag: current.etag, state: JSON.parse(current.text) });
}

// Returns { status, error } on failure or { etag, state } when the body is usable.
function parsePutBody(bodyText) {
  const text = typeof bodyText === 'string' ? bodyText : '';
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return { status: 413, error: 'body exceeds 2 MB' };
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch (err) {
    return { status: 400, error: 'body must be valid JSON' };
  }
  if (!isPlainObject(body)) {
    return { status: 400, error: 'body must be a JSON object' };
  }
  if (!(body.etag === null || (typeof body.etag === 'string' && body.etag !== ''))) {
    return { status: 400, error: '"etag" must be a non-empty string or null' };
  }
  if (!isPlainObject(body.state) || !Array.isArray(body.state.tickets)) {
    return { status: 400, error: '"state" must be an object with a "tickets" array' };
  }
  return { etag: body.etag, state: body.state };
}

async function handlePut(bodyText, storage) {
  const parsed = parsePutBody(bodyText);
  if (parsed.error) return reply(parsed.status, { error: parsed.error });

  const condition = parsed.etag === null ? { ifNoneMatch: '*' } : { ifMatch: parsed.etag };
  try {
    const etag = await storage.write(JSON.stringify(parsed.state), condition);
    return reply(200, { etag });
  } catch (err) {
    if (!err || !err.conflict) throw err;
    // Someone else wrote first: hand back the current document so the client can merge.
    const current = await storage.read();
    if (!current) return reply(409, { etag: null, state: null });
    return reply(409, { etag: current.etag, state: JSON.parse(current.text) });
  }
}

async function handle(req, storage) {
  const method = String(req.method || '').toUpperCase();
  if (method === 'GET') return handleGet(typeof req.v === 'string' ? req.v : null, storage);
  if (method === 'PUT') return handlePut(req.bodyText, storage);
  return reply(405, { error: 'method not allowed' });
}

module.exports = { handle, MAX_BODY_BYTES };
