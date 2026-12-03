'use strict';

// Azure Blob Storage adapter for state-logic.js.
// Config: STATE_STORAGE (connection string, app setting), STATE_CONTAINER (default "desk").
// The whole document lives in one blob named state.json.

const { BlobServiceClient } = require('@azure/storage-blob');

const BLOB_NAME = 'state.json';

async function readStream(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function createBlobStorage(env = process.env) {
  if (!env.STATE_STORAGE) {
    throw new Error('STATE_STORAGE app setting is missing');
  }
  const containerName = env.STATE_CONTAINER || 'desk';
  const container = BlobServiceClient.fromConnectionString(env.STATE_STORAGE).getContainerClient(containerName);
  const blob = container.getBlockBlobClient(BLOB_NAME);

  let containerReady = null;
  function ensureContainer() {
    if (!containerReady) {
      containerReady = container.createIfNotExists().catch((err) => {
        containerReady = null; // retry on the next request
        throw err;
      });
    }
    return containerReady;
  }

  return {
    async read() {
      try {
        const res = await blob.download(0);
        return { etag: res.etag, text: await readStream(res.readableStreamBody) };
      } catch (err) {
        if (err.statusCode === 404) return null; // no state stored yet (or container not created)
        throw err;
      }
    },

    async write(text, condition) {
      await ensureContainer();
      try {
        const res = await blob.upload(text, Buffer.byteLength(text, 'utf8'), {
          blobHTTPHeaders: { blobContentType: 'application/json; charset=utf-8' },
          conditions: condition, // { ifMatch: etag } or { ifNoneMatch: '*' }
        });
        return res.etag;
      } catch (err) {
        // 412 = precondition failed; 409 = conflicting operation; 404 with ifMatch = blob vanished.
        const precondition =
          err.statusCode === 412 || err.statusCode === 409 || (err.statusCode === 404 && condition.ifMatch);
        if (precondition) {
          const conflict = new Error('state was changed by another writer');
          conflict.conflict = true;
          throw conflict;
        }
        throw err;
      }
    },
  };
}

module.exports = { createBlobStorage };
