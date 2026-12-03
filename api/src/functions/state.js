'use strict';

// HTTP endpoint: GET /api/state?v=<etag>  and  PUT /api/state
// Logic lives in ../lib/state-logic.js; storage in ../lib/blob-storage.js.

const { app } = require('@azure/functions');
const { handle } = require('../lib/state-logic');
const { createBlobStorage } = require('../lib/blob-storage');

let storage = null; // created on first request, reused while the worker is warm
function getStorage() {
  if (!storage) storage = createBlobStorage();
  return storage;
}

app.http('state', {
  methods: ['GET', 'PUT'],
  authLevel: 'anonymous', // SWA sign-in is enforced by staticwebapp.config.json, not by function keys
  route: 'state',
  handler: async (request) => {
    const result = await handle(
      {
        method: request.method,
        v: request.query.get('v'),
        bodyText: request.method === 'PUT' ? await request.text() : '',
      },
      getStorage()
    );

    const headers = { 'Cache-Control': 'no-store' };
    if (result.status === 204) return { status: 204, headers };
    return { status: result.status, headers, jsonBody: result.json };
  },
});
