import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readQuoteSubmission } from '../src/components/quoteResponse.js';
import { formatQuoteReference } from '../shared/quote-reference.js';
import handler, { config } from '../netlify/functions/submit-quote.mjs';

const deployment = 'https://script.google.com/macros/s/sample-secured-deployment/exec';
const previewDeployment = 'https://script.google.com/macros/s/sample-preview-deployment/exec';
// Public deployment identifier from the previous frontend. All requests in this file are mocked.
const legacyDeploymentId = 'AKfycbwAKmqGyao5tIcUo9bqEKaYGjENJE3Qjd45Kxa-nLwQMvhh0RZEnRCftvwp-nizQiZU';
const previewContext = { deploy: { context: 'deploy-preview' } };
const productionContext = { deploy: { context: 'production' } };
const redirect = 'https://script.googleusercontent.com/macros/echo?sample=response';
const verify = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const hostname = 'quote.example.test';
const testSecret = '1x0000000000000000000000000000000AA';
const quote = {
  requestId: '12345678-1234-4abc-8abc-123456789012', turnstileToken: 'sample-token',
  fullName: '  Sample Customer ', emailAddress: 'customer@example.test', doorWidth: '16.0',
  doorHeight: '7', doorColor: 'woodgrain', insulationRating: 'R-10', windows: 'windows-top',
  constructionType: 'replacement', operator: 'new-operator', website: '', company: '',
  additionalInfo: 'Sample notes\r\nSecond line.',
};

function setup(t, responses = {}, env = {}) {
  const settings = {
    QUOTE_PREVIEW_SCRIPT_ID: 'sample-preview-deployment', QUOTE_PRODUCTION_SCRIPT_ID: 'sample-secured-deployment',
    NETLIFY_DEV: '', TURNSTILE_SECRET_KEY: 'simulated-production-key',
    TURNSTILE_ALLOWED_HOSTNAMES: hostname, GOOGLE_SCRIPT_URL: deployment,
    FORM_SHARED_SECRET: 'simulated-server-secret', ...env,
  };
  const previous = { ...process.env };
  Object.assign(process.env, settings);
  t.after(() => {
    for (const key of Object.keys(settings)) {
      if (Object.hasOwn(previous, key)) process.env[key] = previous[key];
      else delete process.env[key];
    }
  });
  const success = { ok: true, requestId: quote.requestId, quoteReference: formatQuoteReference(quote.requestId) };
  return t.mock.method(globalThis, 'fetch', async (url, options) => {
    switch (String(url)) {
      case verify:
        assert.equal(options.body.get('response'), quote.turnstileToken);
        assert.equal(options.body.get('secret'), settings.TURNSTILE_SECRET_KEY);
        return Response.json(responses.verify ?? { success: true, hostname, action: 'quote_request', cdata: quote.requestId });
      case deployment:
      case previewDeployment:
        assert.equal(options.body.get('mode'), String(url) === previewDeployment ? 'preview' : 'production');
        assert.equal(options.method, 'POST');
        assert.equal(options.redirect, 'manual');
        assert.equal(options.body.get('sharedSecret'), settings.FORM_SHARED_SECRET);
        assert.equal(options.body.get('fullName'), 'Sample Customer');
        assert.equal(options.body.get('doorWidth'), '16');
        assert.equal(options.body.get('additionalInfo'), 'Sample notes\nSecond line.');
        for (const key of ['turnstileToken', 'website', 'company', 'extra']) {
          assert.equal(options.body.has(key), false);
        }
        return responses.script ?? Response.redirect(redirect, 302);
      case redirect:
        assert.equal(options.body, undefined);
        return Response.json(success);
      case 'http://127.0.0.1:8788/exec':
        return Response.json(success);
      default:
        assert.fail('Unexpected network request');
    }
  });
}

async function submit({ input = quote, method = 'POST', type = 'application/json', raw, context = productionContext } = {}) {
  const response = await handler(new Request('http://localhost/.netlify/functions/submit-quote', {
    method, headers: { 'Content-Type': type },
    body: method === 'POST' ? (raw ?? JSON.stringify(input)) : undefined,
  }), context);
  return { status: response.status, ...await response.json() };
}

test('validates Cloudflare and forwards only approved normalized fields to Apps Script', async t => {
  const fetch = setup(t);
  assert.deepEqual(await submit({ input: { ...quote, extra: 'ignore' } }), { status: 200, ok: true, quoteReference: formatQuoteReference(quote.requestId) });
  assert.equal(fetch.mock.callCount(), 3);
});

test('rejects invalid requests before contacting any upstream', async t => {
  const fetch = setup(t);
  assert.equal((await submit({ method: 'GET' })).status, 405);
  assert.equal((await submit({ type: 'text/plain' })).status, 415);
  assert.equal((await submit({ raw: '{' })).status, 400);
  assert.equal((await submit({ raw: 'x'.repeat(16385) })).status, 413);
  for (const invalid of [
    { website: 'spam' }, { company: 'spam' }, { company: null }, { fullName: '' },
    { doorWidth: '0' }, { doorHeight: '1000' }, { operator: 'invalid' },
    { emailAddress: 'one@example.test,two@example.test' },
    { emailAddress: 'one@example.test\r\nBcc: two@example.test' },
    { turnstileToken: '' }, { requestId: 'invalid' }, { additionalInfo: 'x'.repeat(2001) },
  ]) {
    assert.equal((await submit({ input: { ...quote, ...invalid } })).status, 400);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

for (const [label, verification] of [
  ['invalid token', { success: false, 'error-codes': ['invalid-input-response'] }],
  ['expired or reused token', { success: false, 'error-codes': ['timeout-or-duplicate'] }],
  ['wrong host', { success: true, hostname: 'wrong.example.test', action: 'quote_request' }],
  ['wrong action', { success: true, hostname, action: 'login' }],
  ['wrong cData', { success: true, hostname, action: 'quote_request', cdata: 'wrong-request' }],
  ['missing cData', { success: true, hostname, action: 'quote_request' }],
  ['dummy response in production', { success: true, hostname: 'example.com' }],
]) {
  test('rejects ' + label, async t => {
    const fetch = setup(t, { verify: verification });
    assert.deepEqual(await submit(), { status: 403, ok: false, code: 'verification_failed' });
    assert.equal(fetch.mock.callCount(), 1);
  });
}

test('permits the dummy response only with the local mock config', async t => {
  const fetch = setup(t, { verify: { success: true, hostname: 'example.com' } }, {
    NETLIFY_DEV: 'true', GOOGLE_SCRIPT_URL: 'http://127.0.0.1:8788/exec', TURNSTILE_SECRET_KEY: testSecret,
  });
  assert.equal((await submit({ context: { deploy: { context: 'dev' } } })).status, 200);
  assert.equal(fetch.mock.callCount(), 2);
});

for (const env of [
  { TURNSTILE_SECRET_KEY: testSecret },
  { GOOGLE_SCRIPT_URL: 'http://127.0.0.1:8788/exec' },
  { NETLIFY_DEV: 'true', TURNSTILE_SECRET_KEY: testSecret },
  { NETLIFY_DEV: 'true', GOOGLE_SCRIPT_URL: 'http://127.0.0.1:8788/exec', TURNSTILE_SECRET_KEY: testSecret },
]) {
  test('rejects unsafe environment config ' + Object.keys(env).join('+'), async t => {
    const fetch = setup(t, {}, env);
    assert.equal((await submit()).status, 503);
    assert.equal(fetch.mock.callCount(), 0);
  });
}

for (const [label, script, status] of [
  ['upstream HTTP failure', () => new Response(null, { status: 500 }), 502],
  ['malformed JSON', () => new Response('{', { headers: { 'content-type': 'application/json' } }), 502],
  ['wrong request ID', () => Response.json({ ok: true, requestId: 'other' }), 502],
  ['unsafe redirect', () => Response.redirect('https://wrong.example.test', 307), 502],
  ['unknown delivery state', () => Response.json({ ok: false, code: 'delivery_unknown', requestId: quote.requestId }), 502],
  ['mail unavailable', () => Response.json({ ok: false, code: 'mail_unavailable', requestId: quote.requestId }), 503],
]) {
  test('handles ' + label, async t => {
    const fetch = setup(t, { script: script() });
    assert.equal((await submit()).status, status);
    assert.equal(fetch.mock.callCount(), 2);
  });
}

test('returns a timeout response on a mail timeout', async t => {
  const fetch = setup(t);
  fetch.mock.mockImplementationOnce(async () => { throw new DOMException('timeout', 'TimeoutError'); }, 1);
  assert.deepEqual(await submit(), { status: 504, ok: false, code: 'delivery_unknown', quoteReference: formatQuoteReference(quote.requestId) });
});

test('uses the destination approved for the trusted preview context', async t => {
  const fetch = setup(t, {}, { GOOGLE_SCRIPT_URL: previewDeployment });
  assert.equal((await submit({ context: previewContext })).status, 200);
  assert.equal(fetch.mock.callCount(), 3);
});

for (const [label, context, env] of [
  ['preview with production destination', previewContext, {}],
  ['production with preview destination', productionContext, { GOOGLE_SCRIPT_URL: previewDeployment }],
  ['preview without its destination approval', previewContext,
    { GOOGLE_SCRIPT_URL: previewDeployment, QUOTE_PREVIEW_SCRIPT_ID: '' }],
  ['both contexts approved for the same destination', previewContext, { QUOTE_PREVIEW_SCRIPT_ID: 'sample-secured-deployment' }],
  ['missing context', {}, {}],
  ['unexpected context', { deploy: { context: 'branch-deploy' } }, {}],
  ['legacy destination despite matching approval', productionContext,
    { GOOGLE_SCRIPT_URL: `https://script.google.com/macros/s/${legacyDeploymentId}/exec`, QUOTE_PRODUCTION_SCRIPT_ID: legacyDeploymentId }],
]) {
  test('fails closed for ' + label, async t => {
    const fetch = setup(t, {}, env);
    assert.equal((await submit({ context })).status, 503);
    assert.equal(fetch.mock.callCount(), 0);
  });
}

test('returns the original quote reference for a duplicate with uncertain delivery', async t => {
  const quoteReference = formatQuoteReference('fedcba98-abcd-4abc-8abc-123456789013');
  setup(t, { script: Response.json({ ok: false, code: 'delivery_unknown', requestId: quote.requestId, quoteReference }) });
  assert.deepEqual(await submit(), { status: 502, ok: false, code: 'delivery_unknown', quoteReference });
});

test('uses the request ID if the delivery reference is unsafe', async t => {
  setup(t, {
    script: Response.json({
      ok: false, code: 'delivery_unknown', requestId: quote.requestId, quoteReference: 'unexpected text',
    }),
  });
  assert.equal((await submit()).quoteReference, formatQuoteReference(quote.requestId));
});

test('sets the native rate limit on the function and handles platform HTML responses', async () => {
  assert.deepEqual(config, {
    rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
  });
  const response = new Response('<h1>Too many requests</h1>', { status: 429 });
  assert.match((await readQuoteSubmission(response, quote.requestId)).error, /wait at least a minute/);
  assert.equal(response.bodyUsed, false);
});

test('shows a safe quote reference for uncertain delivery and a distinct message for retryable mail failures', async () => {
  const response = Response.json({ code: 'delivery_unknown', quoteReference: 'unexpected text' }, { status: 502 });
  const { error: message } = await readQuoteSubmission(response, quote.requestId);
  assert.ok(message.includes(formatQuoteReference(quote.requestId)));
  assert.doesNotMatch(message, /unexpected text|try again/);
  assert.match((await readQuoteSubmission(Response.json({ code: 'busy' }, { status: 503 }), quote.requestId)).error, /try again/);
});

test('passes through the original reference on a confirmed duplicate', async t => {
  const quoteReference = formatQuoteReference('fedcba98-abcd-4abc-8abc-123456789013');
  setup(t, { script: Response.json({ ok: true, requestId: quote.requestId, quoteReference }) });
  assert.deepEqual(await submit(), { status: 200, ok: true, quoteReference });
  assert.deepEqual(await readQuoteSubmission(Response.json({ ok: true, quoteReference }), quote.requestId), { quoteReference });
});

test('a missing or malformed success reference cannot show confirmation', async t => {
  const script = Response.json({ ok: true, requestId: quote.requestId });
  setup(t, { script });
  assert.equal((await submit()).status, 502);
  for (const quoteReference of [undefined, 'unexpected', `DGD-${quote.requestId.toUpperCase()}`, 'DGD-1234-5678-abcd']) {
    const result = await readQuoteSubmission(Response.json({ ok: true, quoteReference }), quote.requestId);
    assert.match(result.error, /could not confirm delivery/i);
    assert.equal(result.quoteReference, undefined);
  }
});

test('formats only the first 12 random hexadecimal digits of a UUIDv4', () => {
  assert.equal(formatQuoteReference('a1b2c3d4-e5f6-4789-8abc-0123456789ab'), 'DGD-A1B2-C3D4-E5F6');
});
