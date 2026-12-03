#!/usr/bin/env node
'use strict';

// Local development server with no dependencies.
//   node tools/dev-server.js [--persist <file.json>]
// - Serves ./web when it contains index.html, otherwise the repo root.
// - Serves /api/state through api/src/lib/state-logic.js with an in-memory store.
// - Serves POST /api/mail/inbound through api/src/lib/mail-logic.js (key: MAIL_INBOUND_KEY, default "dev-key").
// - PORT env var sets the port (default 8080).

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { handle, MAX_BODY_BYTES } = require('../api/src/lib/state-logic');
const { handleMailInbound, MAX_REQUEST_BYTES } = require('../api/src/lib/mail-logic');

const REPO_ROOT = path.resolve(__dirname, '..');
const WEB_ROOT = path.join(REPO_ROOT, 'web');
const SERVE_ROOT = fs.existsSync(path.join(WEB_ROOT, 'index.html')) ? WEB_ROOT : REPO_ROOT;
// When serving the repo root, keep source/config folders private.
const PRIVATE_DIRS = new Set(['api', 'tools', 'infra', 'node_modules']);

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// In-memory storage with the same contract as the blob adapter.
// Etags are "v<n>"; with persistFile the single document is saved as {etag, text}.
function createMemoryStorage(persistFile) {
  let current = null;
  if (persistFile && fs.existsSync(persistFile)) {
    current = JSON.parse(fs.readFileSync(persistFile, 'utf8'));
  }
  let counter = current ? parseInt(current.etag.replace(/^v/, ''), 10) || 0 : 0;

  function conflict() {
    const err = new Error('state was changed by another writer');
    err.conflict = true;
    return err;
  }

  return {
    async read() {
      return current ? { etag: current.etag, text: current.text } : null;
    },
    async write(text, condition) {
      if (condition.ifNoneMatch === '*' && current) throw conflict();
      if (condition.ifMatch !== undefined && (!current || current.etag !== condition.ifMatch)) throw conflict();
      counter += 1;
      current = { etag: `v${counter}`, text };
      if (persistFile) fs.writeFileSync(persistFile, JSON.stringify(current));
      return current.etag;
    },
  };
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': CONTENT_TYPES['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

// Reads at most limit + 1 bytes; the logic then answers 413 for anything larger.
function readBodyText(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const limit = maxBytes + 1;
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      if (size >= limit) return;
      size += chunk.length;
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).subarray(0, limit).toString('utf8')));
    req.on('error', reject);
  });
}

// Same key rule as Azure: MAIL_INBOUND_KEY from the environment. The dev default is "dev-key".
const MAIL_INBOUND_KEY = process.env.MAIL_INBOUND_KEY || 'dev-key';

async function handleApi(req, res, url, storage) {
  if (url.pathname === '/api/mail/inbound') {
    const bodyText = await readBodyText(req, MAX_REQUEST_BYTES);
    const result = await handleMailInbound(
      {
        method: req.method,
        providedKey: req.headers['x-desk-key'] || null,
        configuredKey: MAIL_INBOUND_KEY,
        bodyText,
      },
      storage
    );
    return sendJson(res, result.status, result.json);
  }
  if (url.pathname !== '/api/state') return sendJson(res, 404, { error: 'not found' });
  const bodyText = req.method === 'PUT' ? await readBodyText(req) : '';
  const result = await handle({ method: req.method, v: url.searchParams.get('v'), bodyText }, storage);
  if (result.status === 204) {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    return res.end();
  }
  return sendJson(res, result.status, result.json);
}

function serveStatic(res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (err) {
    res.writeHead(400);
    return res.end('Bad request');
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const segments = pathname.split('/').filter(Boolean);
  // Any dot-segment (including "..") and private folders are never served.
  const blocked = segments.some(
    (s) => s.startsWith('.') || (SERVE_ROOT === REPO_ROOT && PRIVATE_DIRS.has(s))
  );
  const filePath = path.resolve(SERVE_ROOT, ...segments);
  if (blocked || (filePath !== SERVE_ROOT && !filePath.startsWith(SERVE_ROOT + path.sep))) {
    res.writeHead(404, { 'Content-Type': CONTENT_TYPES['.txt'] });
    return res.end('Not found');
  }

  fs.stat(filePath, (statErr, stat) => {
    const target = !statErr && stat.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    fs.readFile(target, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': CONTENT_TYPES['.txt'] });
        return res.end('Not found');
      }
      const type = CONTENT_TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  });
}

function createServer({ persistFile } = {}) {
  const storage = createMemoryStorage(persistFile);
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url, storage);
      return serveStatic(res, url);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
    }
  });
}

function main() {
  const args = process.argv.slice(2);
  const flag = args.indexOf('--persist');
  let persistFile = null;
  if (flag !== -1) {
    if (!args[flag + 1]) {
      console.error('usage: node tools/dev-server.js [--persist <file.json>]');
      process.exit(1);
    }
    persistFile = path.resolve(args[flag + 1]);
  }
  const port = Number(process.env.PORT) || 8080;
  createServer({ persistFile }).listen(port, () => {
    const served = SERVE_ROOT === WEB_ROOT ? 'web/' : 'repo root';
    console.log(`Desk dev server: http://localhost:${port}`);
    console.log(`  static files from: ${served}`);
    console.log(`  API: http://localhost:${port}/api/state (${persistFile ? `persisted to ${persistFile}` : 'in memory'})`);
    console.log(`  mail intake: http://localhost:${port}/api/mail/inbound (key from MAIL_INBOUND_KEY, default "dev-key")`);
    console.log('  test it with:');
    console.log(`    curl -X POST http://localhost:${port}/api/mail/inbound \\`);
    console.log(`      -H "x-desk-key: ${MAIL_INBOUND_KEY}" -H "Content-Type: application/json" \\`);
    console.log(`      -d '{"from":"Test Customer <test@alpenblick.example>","subject":"Hello","body":"Test mail"}'`);
  });
}

if (require.main === module) main();

module.exports = { createServer, createMemoryStorage };
