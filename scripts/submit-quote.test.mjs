import assert from 'node:assert/strict';
import { test } from 'node:test';
import handler from '../netlify/functions/submit-quote.mjs';

const deployment = 'https://script.google.com/macros/s/sample-secured-deployment/exec';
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
    CONTEXT: 'production', NETLIFY_DEV: '', TURNSTILE_SECRET_KEY: 'simulated-production-key',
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
  const success = { ok: true, requestId: quote.requestId };
  return t.mock.method(globalThis, 'fetch', async (url, options) => {
    switch (String(url)) {
      case verify:
        assert.equal(options.body.get('response'), quote.turnstileToken);
        assert.equal(options.body.get('secret'), settings.TURNSTILE_SECRET_KEY);
        return Response.json(responses.verify ?? { success: true, hostname, action: 'quote_request' });
      case deployment:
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

async function submit({ input = quote, method = 'POST', type = 'application/json', raw } = {}) {
  const response = await handler(new Request('http://localhost/.netlify/functions/submit-quote', {
    method, headers: { 'Content-Type': type },
    body: method === 'POST' ? (raw ?? JSON.stringify(input)) : undefined,
  }));
  return { status: response.status, ...await response.json() };
}

test('validates Cloudflare and forwards only approved normalized fields to Apps Script', async t => {
  const fetch = setup(t);
  assert.deepEqual(await submit({ input: { ...quote, extra: 'ignore' } }), { status: 200, ok: true });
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
    CONTEXT: 'dev', NETLIFY_DEV: 'true', GOOGLE_SCRIPT_URL: 'http://127.0.0.1:8788/exec', TURNSTILE_SECRET_KEY: testSecret,
  });
  assert.equal((await submit()).status, 200);
  assert.equal(fetch.mock.callCount(), 2);
});

for (const env of [
  { TURNSTILE_SECRET_KEY: testSecret },
  { GOOGLE_SCRIPT_URL: 'http://127.0.0.1:8788/exec' },
  { CONTEXT: 'dev', NETLIFY_DEV: 'true', TURNSTILE_SECRET_KEY: testSecret },
  { CONTEXT: 'deploy-preview', NETLIFY_DEV: 'true', TURNSTILE_SECRET_KEY: testSecret },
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
  assert.deepEqual(await submit(), { status: 504, ok: false, code: 'delivery_unknown' });
});
