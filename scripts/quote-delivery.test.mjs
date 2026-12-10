import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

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
      sendEmail: (recipient, subject, body) => {
        assert.equal(locked, true);
        mail.push({ recipient, subject, body });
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

test('authenticates before mail and routes both preview emails to the controlled inbox', () => {
  const app = setup('preview');
  assert.equal(app.post(undefined, { sharedSecret: 'invalid' }).code, 'unauthorized');
  assert.equal(app.mail.length, 0);
  assert.equal(app.post().ok, true);
  assert.deepEqual(app.mail.map(({ recipient }) => recipient), [previewInbox, previewInbox]);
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

test('different tabs with matching fields share a quote for 10 minutes and can re-quote later', () => {
  const app = setup();
  const first = app.post();
  const second = app.post();
  assert.notEqual(first.requestId, second.requestId);
  assert.equal(second.quoteReference, first.requestId);
  assert.deepEqual(app.mail.map(({ recipient }) => recipient), [admin, customer]);
  assert.ok(app.mail.every(({ body }) => body.includes(first.requestId)));
  app.advance(10 * 60 * 1000);
  app.prune();
  assert.equal(app.post(second.requestId).quoteReference, first.requestId);
  assert.equal(app.mail.length, 2);
  const later = app.post();
  assert.equal(later.requestId, later.quoteReference);
  assert.equal(app.mail.length, 4);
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
  assert.equal(app.post(otherTab).quoteReference, original.requestId);
  assert.equal(app.mail.length, 2);
});

test('a duplicate resumes only the pending customer email when quota returns', () => {
  const app = setup();
  const original = randomUUID();
  app.controls.quota = 1;
  assert.equal(app.post(original).code, 'mail_unavailable');
  assert.deepEqual(app.mail.map(({ recipient }) => recipient), [admin]);
  app.controls.quota = 1;
  assert.equal(app.post().quoteReference, original);
  assert.equal(app.post(original).ok, true);
  assert.deepEqual(app.mail.map(({ recipient }) => recipient), [admin, customer]);
});

test('a duplicate returns the original reference when a prior send outcome is uncertain', () => {
  const app = setup();
  const original = randomUUID();
  app.controls.onSend = recipient => {
    if (recipient === customer) throw new Error('Uncertain send outcome');
  };
  assert.equal(app.post(original).code, 'delivery_unknown');
  const duplicate = app.post();
  assert.equal(duplicate.code, 'delivery_unknown');
  assert.equal(duplicate.quoteReference, original);
  assert.equal(app.mail.length, 2);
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
  assert.equal(app.mail.length, 4);
  const records = [...app.properties.entries()].filter(([key]) => key.startsWith('quote'));
  assert.ok(records.every(([, value]) => !value.includes(customer) && !value.includes('Sample')));
  app.advance(8 * 24 * 60 * 60000);
  app.prune();
  assert.equal([...app.properties.keys()].filter(key => key.startsWith('quote')).length, 0);
});
