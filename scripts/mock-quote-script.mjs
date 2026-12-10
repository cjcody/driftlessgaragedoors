import { createServer } from 'node:http';
import { formatQuoteReference, QUOTE_REQUEST_ID } from '../shared/quote-reference.js';

const { FORM_SHARED_SECRET, QUOTE_MOCK_MODE = 'success' } = process.env;
if (!FORM_SHARED_SECRET) throw new Error('Set FORM_SHARED_SECRET in the local .env file.');

createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/exec') {
    response.writeHead(404).end();
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16 * 1024) {
      response.writeHead(413).end();
      return;
    }
    chunks.push(chunk);
  }
  const data = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  response.setHeader('Content-Type', 'application/json');
  const requestId = data.get('requestId');

  if (data.get('sharedSecret') !== FORM_SHARED_SECRET) {
    response.end(JSON.stringify({ ok: false, code: 'unauthorized' }));
    return;
  }

  if (!QUOTE_REQUEST_ID.test(requestId ?? '')) {
    response.end(JSON.stringify({ ok: false, requestId, code: 'invalid_request' }));
    return;
  }

  switch (QUOTE_MOCK_MODE) {
    case 'failure':
      response.writeHead(500).end('{}');
      break;
    case 'malformed':
      response.end('invalid JSON');
      break;
    case 'mail-unavailable':
      response.end(JSON.stringify({ ok: false, requestId, code: 'mail_unavailable' }));
      break;
    case 'timeout':
      setTimeout(() => response.end('{}'), 14000).unref();
      break;
    default:
      response.end(JSON.stringify({ ok: true, requestId, quoteReference: formatQuoteReference(requestId) }));
  }
}).listen(8788, '127.0.0.1', () => {
  console.log('Local quote email mock listening on http://127.0.0.1:8788/exec');
});
