'use strict';

// Pure request handling for POST /api/mail/inbound (mail intake).
// No Azure imports: the same code runs in the Functions host (api/src/functions/mail-inbound.js)
// and in the local dev server (tools/dev-server.js).
//
// The intake appends a RAW email to state.inbound of the shared state document. The browser
// (web/js/store.js, Desk.ingestInbound) turns it into a tracked email (EM-n) on its next load.
// Duplicates are dropped when the messageId is already in state.inbound or in state.emails.
//
// storage = same contract as state-logic.js: read() -> { etag, text } | null,
//           write(text, { ifMatch: etag }) -> etag, throws an Error with .conflict === true.

const crypto = require('node:crypto');

const MAX_REQUEST_BYTES = 256 * 1024; // whole HTTP body, checked before parsing -> 413
const MAX_MAIL_BODY_BYTES = 100 * 1024; // stored body text, after HTML stripping -> 413
const MAX_SUBJECT_CHARS = 500; // -> 400
const MAX_MESSAGE_ID_CHARS = 998; // RFC 5322 limit for a Message-ID header
const MAX_ADDRESS_CHARS = 254;
const MAX_CONFLICT_ATTEMPTS = 5;

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const NAME_ADDR_RE = /^\s*(?:"?([^"<>]*?)"?\s*)?<([^<>\s]+)>\s*$/;

function reply(status, json) {
  return { status, json };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Compares SHA-256 digests so the comparison takes the same time whatever the input length.
function keyMatches(provided, configured) {
  if (typeof provided !== 'string' || typeof configured !== 'string') return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(configured, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function normalizeAddress(value) {
  if (typeof value !== 'string') return null;
  const address = value.trim().toLowerCase();
  if (address.length === 0 || address.length > MAX_ADDRESS_CHARS || !EMAIL_RE.test(address)) return null;
  return address;
}

// Accepts "Name <addr>", "addr", or { name, address }.
function normalizeFrom(from) {
  if (typeof from === 'string') {
    const m = NAME_ADDR_RE.exec(from);
    const address = normalizeAddress(m ? m[2] : from);
    if (!address) return null;
    const name = m && m[1] ? m[1].trim() : '';
    return { name: name || address, address };
  }
  if (isPlainObject(from)) {
    const address = normalizeAddress(from.address);
    if (!address) return null;
    const name = typeof from.name === 'string' ? from.name.trim() : '';
    return { name: name || address, address };
  }
  return null;
}

// Plain-text body from an HTML body. Scripts and styles go entirely; other tags are removed.
function htmlToText(html) {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function looksLikeHtml(text) {
  return /<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(text);
}

// Returns { error, status } or { email } with the raw shape used by store.js.
function normalizeEmail(payload, now) {
  if (!isPlainObject(payload)) return { status: 400, error: 'body must be a JSON object' };

  const from = normalizeFrom(payload.from);
  if (!from) return { status: 400, error: '"from" must be an email address or { name, address }' };

  if (payload.subject !== undefined && typeof payload.subject !== 'string') {
    return { status: 400, error: '"subject" must be a string' };
  }
  const subject = (payload.subject || '').trim();
  if (subject.length > MAX_SUBJECT_CHARS) return { status: 400, error: 'subject exceeds 500 characters' };

  if (payload.body !== undefined && typeof payload.body !== 'string') {
    return { status: 400, error: '"body" must be a string' };
  }
  let body = payload.body || '';
  if (looksLikeHtml(body)) body = htmlToText(body);
  if (Buffer.byteLength(body, 'utf8') > MAX_MAIL_BODY_BYTES) return { status: 413, error: 'body exceeds 100 KB' };

  let to = null;
  if (payload.to !== undefined && payload.to !== null) {
    to = normalizeAddress(payload.to);
    if (!to) return { status: 400, error: '"to" must be an email address' };
  }

  let receivedAt = now;
  if (payload.receivedAt !== undefined && payload.receivedAt !== null) {
    if (typeof payload.receivedAt === 'number' && Number.isFinite(payload.receivedAt) && payload.receivedAt > 0) {
      receivedAt = payload.receivedAt;
    } else if (typeof payload.receivedAt === 'string' && !Number.isNaN(Date.parse(payload.receivedAt))) {
      receivedAt = Date.parse(payload.receivedAt);
    } else {
      return { status: 400, error: '"receivedAt" must be an ISO date string or milliseconds since epoch' };
    }
  }

  let messageId = null;
  if (payload.messageId !== undefined && payload.messageId !== null) {
    if (typeof payload.messageId !== 'string' || payload.messageId.trim() === '' || payload.messageId.length > MAX_MESSAGE_ID_CHARS) {
      return { status: 400, error: '"messageId" must be a non-empty string of at most 998 characters' };
    }
    messageId = payload.messageId.trim();
  }

  return { email: { from, subject: subject || '(no subject)', body, to, receivedAt, messageId } };
}

function isDuplicate(state, messageId) {
  if (!messageId) return false;
  const inbound = Array.isArray(state.inbound) ? state.inbound : [];
  if (inbound.some((raw) => raw && raw.messageId === messageId)) return true;
  const emails = Array.isArray(state.emails) ? state.emails : [];
  return emails.some((e) => e && e.messageId === messageId);
}

/**
 * Handles one intake request.
 * req = { method, providedKey, configuredKey, bodyText }
 *   providedKey    value of the x-desk-key header (or null)
 *   configuredKey  value of MAIL_INBOUND_KEY (or undefined)
 * Returns { status, json }.
 */
async function handleMailInbound(req, storage, now = Date.now()) {
  if (String(req.method || '').toUpperCase() !== 'POST') return reply(405, { error: 'method not allowed' });

  const configured = typeof req.configuredKey === 'string' ? req.configuredKey.trim() : '';
  if (configured === '') return reply(503, { error: 'mail intake is not configured' });
  if (!keyMatches(req.providedKey, configured)) return reply(401, { error: 'invalid or missing x-desk-key' });

  const bodyText = typeof req.bodyText === 'string' ? req.bodyText : '';
  if (Buffer.byteLength(bodyText, 'utf8') > MAX_REQUEST_BYTES) return reply(413, { error: 'request exceeds 256 KB' });

  let payload;
  try {
    payload = JSON.parse(bodyText);
  } catch (err) {
    return reply(400, { error: 'body must be valid JSON' });
  }
  const result = normalizeEmail(payload, now);
  if (result.error) return reply(result.status, { error: result.error });
  const raw = result.email;

  for (let attempt = 1; attempt <= MAX_CONFLICT_ATTEMPTS; attempt += 1) {
    const current = await storage.read();
    if (!current) return reply(409, { error: 'open the site once to initialise the demo data' });

    const state = JSON.parse(current.text);
    if (isDuplicate(state, raw.messageId)) return reply(200, { duplicate: true });

    if (!Array.isArray(state.inbound)) state.inbound = [];
    state.inbound.push(raw);
    try {
      await storage.write(JSON.stringify(state), { ifMatch: current.etag });
      return reply(202, { queued: true });
    } catch (err) {
      if (!err || !err.conflict) throw err;
      // Another writer changed the document between read and write: read again and retry.
    }
  }
  return reply(409, { error: 'state is changing too fast, try again' });
}

module.exports = {
  handleMailInbound,
  htmlToText,
  normalizeEmail,
  MAX_REQUEST_BYTES,
  MAX_MAIL_BODY_BYTES,
  MAX_CONFLICT_ATTEMPTS,
};
