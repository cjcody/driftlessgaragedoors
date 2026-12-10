import { createHash } from 'node:crypto';
import { formatQuoteReference, isQuoteReference, QUOTE_REQUEST_ID } from '../../shared/quote-reference.js';

export const config = {
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

// SHA-256 of the deployment ID used by the legacy, unauthenticated form.
const LEGACY_DEPLOYMENT_HASH = 'a09a96bbd6cb0a8516412368387ccbf6af92edd079b7c091bf510d246660184e';
const MAX_REQUEST_BYTES = 16 * 1024;
const ACTION = 'quote_request';
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TEST_SECRET = /^[123]x0{31}AA$/;
const EMAIL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const FIELD_LIMITS = {
  fullName: 120, phoneNumber: 40, emailAddress: 254, serviceAddress: 300,
  doorWidth: 12, doorHeight: 12, doorColor: 20, insulationRating: 20,
  windows: 20, constructionType: 20, operator: 20, additionalInfo: 2000,
};
const OPTIONS = {
  doorColor: ['woodgrain', 'solid-color'],
  insulationRating: ['no-insulation', 'R-10', 'R-13', 'R-18'],
  windows: ['no-windows', 'windows-top', 'windows-side'],
  constructionType: ['new-construction', 'replacement'],
  operator: ['new-operator', 'rehook-existing'],
};

function reply(status, code, headers, quoteReference) {
  return Response.json(status === 200 ? { ok: true, quoteReference } : { ok: false, code, ...(quoteReference && { quoteReference }) }, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

function validateFields(input) {
  const fields = {};
  for (const [name, limit] of Object.entries(FIELD_LIMITS)) {
    const value = Object.hasOwn(input, name) ? input[name] : '';
    if (typeof value !== 'string' || value.length > limit) return null;
    const normalized = name === 'additionalInfo' ? value.replace(/\r\n?/g, '\n') : value;
    // Only notes may contain line breaks or tabs. All mail fields are plain text.
    const singleLine = name === 'additionalInfo' ? normalized.replace(/[\n\t]/g, '') : normalized;
    if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(singleLine)) return null;
    fields[name] = normalized.trim();
  }

  if (!fields.fullName || !EMAIL.test(fields.emailAddress) ||
      fields.emailAddress.split('@')[0].length > 64) return null;

  for (const name of ['doorWidth', 'doorHeight']) {
    const value = fields[name];
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) || Number(value) < 0.1 || Number(value) > 100) return null;
    if (!Number.isInteger(Number(value) * 10)) return null;
    fields[name] = String(Number(value));
  }

  for (const [name, options] of Object.entries(OPTIONS)) {
    if (!options.includes(fields[name])) return null;
  }
  return fields;
}

function readConfig(deployContext) {
  const { NETLIFY_DEV, TURNSTILE_SECRET_KEY: turnstileSecret, FORM_SHARED_SECRET: sharedSecret,
    GOOGLE_SCRIPT_URL, TURNSTILE_ALLOWED_HOSTNAMES,
    QUOTE_PREVIEW_SCRIPT_ID, QUOTE_PRODUCTION_SCRIPT_ID } = process.env;
  const local = NETLIFY_DEV === 'true' && (!deployContext || deployContext === 'dev');
  const testSecret = TEST_SECRET.test(turnstileSecret ?? '');
  const hostnames = (TURNSTILE_ALLOWED_HOSTNAMES ?? '').split(',').map(value => value.trim().toLowerCase());
  if (!turnstileSecret?.trim() || !sharedSecret?.trim() ||
      !hostnames.every(host => /^[a-z0-9.-]+$/.test(host))) return null;

  const url = new URL(GOOGLE_SCRIPT_URL);
  if (url.username || url.password || url.search || url.hash) return null;
  if (local) {
    if (!testSecret || url.href !== 'http://127.0.0.1:8788/exec') return null;
    return { local, turnstileSecret, sharedSecret, url, mode: 'preview' };
  }

  if (NETLIFY_DEV === 'true' || testSecret || url.origin !== 'https://script.google.com') return null;
  if (deployContext !== 'deploy-preview' && deployContext !== 'production') return null;

  const mode = deployContext === 'deploy-preview' ? 'preview' : 'production';
  const id = /^\/macros\/s\/([A-Za-z0-9_-]+)\/exec$/.exec(url.pathname)?.[1];
  const approvedId = mode === 'preview' ? QUOTE_PREVIEW_SCRIPT_ID : QUOTE_PRODUCTION_SCRIPT_ID;
  if (!id || id !== approvedId || QUOTE_PREVIEW_SCRIPT_ID === QUOTE_PRODUCTION_SCRIPT_ID ||
      createHash('sha256').update(id).digest('hex') === LEGACY_DEPLOYMENT_HASH) return null;
  return { local, turnstileSecret, sharedSecret, hostnames, url, mode };
}

async function readBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const buffer = new Uint8Array(MAX_REQUEST_BYTES);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return undefined;
      }
      buffer.set(value, size);
      size += value.length;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function readJson(response) {
  if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error('Invalid upstream response');
  }
  return response.json();
}

async function sendToScript(config, fields, requestId) {
  const signal = AbortSignal.timeout(12000);
  let response = await fetch(config.url, {
    method: 'POST',
    body: new URLSearchParams({ ...fields, requestId, mode: config.mode, sharedSecret: config.sharedSecret }),
    redirect: 'manual',
    signal,
  });

  if (!config.local && [302, 303].includes(response.status)) {
    const location = new URL(response.headers.get('location'));
    if (location.origin !== 'https://script.googleusercontent.com' ||
        location.username || location.password || location.pathname !== '/macros/echo') {
      throw new Error('Invalid Apps Script redirect');
    }
    // Content Service redirects to a one-time response URL. The POST body stays at script.google.com.
    response = await fetch(location, { redirect: 'error', signal });
  }
  return readJson(response);
}

export default async function handler(request, context) {
  if (request.method !== 'POST') return reply(405, 'method_not_allowed', { Allow: 'POST' });
  if (Number(request.headers.get('content-length')) > MAX_REQUEST_BYTES) return reply(413, 'request_too_large');
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(415, 'unsupported_content_type');
  }

  const input = await readBody(request);
  if (input === undefined) return reply(413, 'request_too_large');
  if (!input || typeof input !== 'object' || Array.isArray(input)) return reply(400, 'invalid_form');
  if (input.website !== '' || input.company !== '') return reply(400, 'invalid_form');

  const fields = validateFields(input);
  if (!fields || typeof input.requestId !== 'string' || !QUOTE_REQUEST_ID.test(input.requestId.toLowerCase())) {
    return reply(400, 'invalid_form');
  }
  const requestId = input.requestId.toLowerCase();
  const token = input.turnstileToken;
  if (typeof token !== 'string' || !token.trim() || token.length > 2048) {
    return reply(400, 'verification_failed');
  }

  let config;
  try {
    config = readConfig(context?.deploy?.context);
  } catch {
    return reply(503, 'unavailable');
  }
  if (!config) return reply(503, 'unavailable');

  let verified;
  try {
    verified = await readJson(await fetch(SITEVERIFY, {
      method: 'POST',
      body: new URLSearchParams({ secret: config.turnstileSecret, response: token }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    }));
  } catch (error) {
    return reply(error.name === 'TimeoutError' ? 504 : 502, 'verification_unavailable');
  }
  if (typeof verified?.success !== 'boolean' ||
      (Array.isArray(verified['error-codes']) && verified['error-codes'].some(code =>
        ['internal-error', 'missing-input-secret', 'invalid-input-secret'].includes(code)))) {
    return reply(502, 'verification_unavailable');
  }
  // Successful dummy responses always use example.com and omit action.
  const expectedChallenge = config.local
    ? verified.hostname === 'example.com' && verified.action === undefined && verified.cdata === undefined
    : config.hostnames.includes(verified.hostname) && verified.action === ACTION && verified.cdata === requestId;
  if (!verified.success || !expectedChallenge) return reply(403, 'verification_failed');

  try {
    const result = await sendToScript(config, fields, requestId);
    if (result?.requestId === requestId) {
      if (result.ok === true && isQuoteReference(result.quoteReference)) {
        return reply(200, undefined, undefined, result.quoteReference);
      }
      if (result.ok === false) {
        if (result.code === 'invalid_request') return reply(400, 'invalid_form');
        if (result.code === 'busy' || result.code === 'mail_unavailable') return reply(503, result.code);
        if (result.code === 'config_unavailable') return reply(503, 'unavailable');
        if (result.code === 'delivery_unknown' && isQuoteReference(result.quoteReference)) {
          return reply(502, 'delivery_unknown', undefined, result.quoteReference);
        }
      }
    }
    if (result?.ok === false && result.code === 'unauthorized') return reply(503, 'unavailable');
    return reply(502, 'delivery_unknown', undefined, formatQuoteReference(requestId));
  } catch (error) {
    return reply(error.name === 'TimeoutError' ? 504 : 502, 'delivery_unknown', undefined, formatQuoteReference(requestId));
  }
}
