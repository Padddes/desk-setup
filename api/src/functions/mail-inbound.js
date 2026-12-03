'use strict';

// HTTP endpoint: POST /api/mail/inbound
// Called by the mail flow (Power Automate or Graph, see docs/DEPLOY.md). Authorization is the
// x-desk-key header checked against the MAIL_INBOUND_KEY app setting in mail-logic.js, so this
// route is anonymous in web/staticwebapp.config.json.

const { app } = require('@azure/functions');
const { handleMailInbound, MAX_REQUEST_BYTES } = require('../lib/mail-logic');
const { createBlobStorage } = require('../lib/blob-storage');

let storage = null; // created on first request, reused while the worker is warm
function getStorage() {
  if (!storage) storage = createBlobStorage();
  return storage;
}

app.http('mail-inbound', {
  methods: ['POST'],
  authLevel: 'anonymous', // the function checks x-desk-key itself
  route: 'mail/inbound',
  handler: async (request) => {
    // Refuse oversized bodies before reading them into memory when the client declares a length.
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_REQUEST_BYTES) {
      return { status: 413, headers: { 'Cache-Control': 'no-store' }, jsonBody: { error: 'request exceeds 256 KB' } };
    }

    const result = await handleMailInbound(
      {
        method: request.method,
        providedKey: request.headers.get('x-desk-key'),
        configuredKey: process.env.MAIL_INBOUND_KEY,
        bodyText: await request.text(),
      },
      getStorage()
    );
    return { status: result.status, headers: { 'Cache-Control': 'no-store' }, jsonBody: result.json };
  },
});
