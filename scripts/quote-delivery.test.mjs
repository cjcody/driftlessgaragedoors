import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { formatQuoteReference } from '../shared/quote-reference.js';

const source = readFileSync(new URL('../docs/quote-form/Code.gs', import.meta.url), 'utf8');
const admin = 'admin@example.test';
const customer = 'customer@example.test';
const previewInbox = 'preview@example.test';
const secret = 'sample-test-secret';

function setup(mode = 'production') {
  const properties = new Map(Object.entries({
    FORM_SHARED_SECRET: secret, QUOTE_EXECUTION_MODE: mode, ADMIN_EMAIL: admin, PREVIEW_RECIPIENT: previewInbox,
  }));
  const mail = [];
  let now = 0;
  let locked = false;
  const controls = { quota: 100, onSend: () => {} };
  const { doPost, pruneQuoteDeliveryState } = runInNewContext(source + '\n({ doPost, pruneQuoteDeliveryState })', {
    Date: { now: () => now },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties.get(key) ?? null,
      getProperties: () => Object.fromEntries(properties),
      setProperty: (key, value) => properties.set(key, value),
      setProperties: values => Object.entries(values).forEach(([key, value]) => properties.set(key, value)),
      deleteProperty: key => properties.delete(key),
    }) },
    LockService: { getScriptLock: () => {
      let owned = false;
      return {
        tryLock: () => {
          if (locked) return false;
          locked = owned = true;
          return true;
        },
        hasLock: () => owned,
        releaseLock: () => { locked = owned = false; },
      };
    } },
    Utilities: {
      computeHmacSha256Signature: (value, key) => createHmac('sha256', key).update(value).digest(),
      base64Encode: value => value.toString('base64'),
    },
    MailApp: {
      getRemainingDailyQuota: () => controls.quota,
      sendEmail: (recipient, subject, body, options) => {
        assert.equal(locked, true);
        mail.push({ recipient, subject, body, replyTo: options.replyTo, from: options.from });
        controls.quota--;
        controls.onSend(recipient);
      },
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: value => ({ setMimeType: () => JSON.parse(value) }),
    },
  });

  const post = (requestId = randomUUID(), overrides = {}) => {
    const parameter = { requestId, mode, fullName: 'Sample', emailAddress: customer, sharedSecret: secret, ...overrides };
    return doPost({ parameter, parameters: { sharedSecret: [parameter.sharedSecret] } });
  };
  return { post, properties, mail, controls, prune: pruneQuoteDeliveryState, advance: ms => { now += ms; } };
}

test('authenticates before mail and routes the business notification to the controlled inbox', () => {
  const app = setup('preview');
  assert.equal(app.post(undefined, { sharedSecret: 'invalid' }).code, 'unauthorized');
  assert.equal(app.mail.length, 0);
  assert.equal(app.post().ok, true);
  assert.deepEqual(app.mail.map(({ recipient }) => recipient), [previewInbox]);
  assert.equal(app.mail[0].replyTo, customer);
});

for (const [key, value] of [
  ['QUOTE_EXECUTION_MODE', null], ['QUOTE_EXECUTION_MODE', 'staging'], ['QUOTE_EXECUTION_MODE', 'production'],
  ['PREVIEW_RECIPIENT', null], ['PREVIEW_RECIPIENT', 'one@example.test,two@example.test'],
  ['QUOTE_DUPLICATE_WINDOW_MINUTES', '0'],
]) {
  test(`preview rejects invalid configuration for ${key} (${value}) before mail`, () => {
    const app = setup('preview');
    if (value === null) app.properties.delete(key);
    else app.properties.set(key, value);
    assert.equal(app.post().code, 'config_unavailable');
    assert.equal(app.mail.length, 0);
  });
}

test('sends one business email with validated Reply-To and matching reference', () => {
  const app = setup();
  assert.equal(app.post(undefined, { emailAddress: 'one@example.test,two@example.test' }).code, 'invalid_request');
  assert.equal(app.mail.length, 0);
  const result = app.post();
  assert.equal(result.ok, true);
  assert.equal(result.quoteReference, formatQuoteReference(result.requestId));
  assert.equal(app.mail.length, 1);
  const [email] = app.mail;
  assert.equal(email.recipient, admin);
  assert.equal(email.replyTo, customer);
  assert.equal(email.from, undefined);
  assert.ok(email.subject.includes(result.quoteReference));
  assert.ok(email.body.includes(result.quoteReference));
  assert.ok(email.body.includes('emailAddress: ' + customer));
  assert.equal(app.post(result.requestId).quoteReference, result.quoteReference);
  assert.equal(app.mail.length, 1);
});

test('different tabs with matching fields share a quote for 10 minutes and can re-quote later', () => {
  const app = setup();
  const first = app.post();
  const second = app.post();
  assert.notEqual(first.requestId, second.requestId);
  assert.equal(second.quoteReference, first.quoteReference);
  assert.deepEqual(app.mail.map(({ recipient }) => recipient), [admin]);
  assert.ok(app.mail.every(({ body }) => body.includes(first.quoteReference)));
  app.advance(10 * 60 * 1000);
  app.prune();
  assert.equal(app.post(second.requestId).quoteReference, first.quoteReference);
  assert.equal(app.mail.length, 1);
  const later = app.post();
  assert.equal(formatQuoteReference(later.requestId), later.quoteReference);
  assert.equal(app.mail.length, 2);
});

test('deduplicates a concurrent request after it can acquire the script lock', () => {
  const app = setup();
  const otherTab = randomUUID();
  let simultaneous;
  app.controls.onSend = recipient => {
    if (recipient === admin) simultaneous = app.post(otherTab);
  };
  const original = app.post();
  assert.equal(simultaneous.code, 'busy');
  assert.equal(app.post(otherTab).quoteReference, original.quoteReference);
  assert.equal(app.mail.length, 1);
});

test('retries the same business notification when quota returns', () => {
  const app = setup();
  const original = randomUUID();
  app.controls.quota = 0;
  assert.equal(app.post(original).code, 'mail_unavailable');
  assert.equal(app.mail.length, 0);
  app.controls.quota = 1;
  assert.equal(app.post(original).quoteReference, formatQuoteReference(original));
  assert.equal(app.post().quoteReference, formatQuoteReference(original));
  assert.deepEqual(app.mail.map(({ recipient }) => recipient), [admin]);
});

test('a duplicate returns the original reference when a prior send outcome is uncertain', () => {
  const app = setup();
  const original = randomUUID();
  app.controls.onSend = recipient => {
    if (recipient === admin) throw new Error('Uncertain send outcome');
  };
  assert.equal(app.post(original).code, 'delivery_unknown');
  const duplicate = app.post();
  assert.equal(duplicate.code, 'delivery_unknown');
  assert.equal(duplicate.quoteReference, formatQuoteReference(original));
  assert.equal(app.mail.length, 1);
  assert.equal(app.post(duplicate.requestId, { fullName: 'Changed' }).code, 'invalid_request');
});

test('custom duplicate windows and scheduled pruning keep the ledger bounded', () => {
  const app = setup();
  app.properties.set('QUOTE_DUPLICATE_WINDOW_MINUTES', '1');
  app.post();
  app.advance(60000);
  app.prune();
  assert.equal([...app.properties.keys()].filter(key => key.startsWith('quote-duplicate:')).length, 0);
  app.post();
  assert.equal(app.mail.length, 2);
  const records = [...app.properties.entries()].filter(([key]) => key.startsWith('quote'));
  assert.ok(records.every(([, value]) => !value.includes(customer) && !value.includes('Sample')));
  app.advance(8 * 24 * 60 * 60000);
  app.prune();
  assert.equal([...app.properties.keys()].filter(key => key.startsWith('quote')).length, 0);
});

test('a previously accepted business notification never resumes the old customer email stage', () => {
  for (const stage of ['admin_sent', 'customer_sending']) {
    const app = setup();
    const original = app.post();
    const key = 'quote:' + original.requestId;
    app.properties.set(key, JSON.stringify({ ...JSON.parse(app.properties.get(key)), stage }));
    const retry = app.post(original.requestId);
    assert.equal(retry.ok, true);
    assert.equal(retry.quoteReference, original.quoteReference);
    assert.equal(app.mail.length, 1);
  }
});

test('a display-reference collision does not merge unrelated deliveries or their retries', () => {
  const app = setup();
  const firstId = 'a1b2c3d4-e5f6-4789-8abc-0123456789ab';
  const secondId = 'a1b2c3d4-e5f6-4abc-a123-987654321abc';
  const secondFields = { fullName: 'Different quote' };
  const first = app.post(firstId);
  const second = app.post(secondId, secondFields);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.quoteReference, 'DGD-A1B2-C3D4-E5F6');
  assert.equal(second.quoteReference, first.quoteReference);
  assert.equal(app.mail.length, 2);
  assert.ok(app.mail[0].body.includes('fullName: Sample'));
  assert.ok(app.mail[1].body.includes('fullName: Different quote'));

  const retryId = randomUUID();
  assert.equal(app.post(retryId, secondFields).quoteReference, second.quoteReference);
  assert.equal(JSON.parse(app.properties.get('quote:' + retryId)).originalId, secondId);
  assert.equal(app.post(firstId).quoteReference, first.quoteReference);
  assert.equal(app.mail.length, 2);
});
