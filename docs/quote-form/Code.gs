// Reference only. Reconcile email content and behavior with the client's script.
const QUOTE_FIELDS = [
  'fullName', 'phoneNumber', 'emailAddress', 'serviceAddress', 'doorWidth', 'doorHeight',
  'doorColor', 'insulationRating', 'windows', 'constructionType', 'operator', 'additionalInfo'
];
const QUOTE_PREFIX = 'quote:';
const DUPLICATE_PREFIX = 'quote-duplicate:';
const QUOTE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const QUOTE_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const QUOTE_EMAIL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function doPost(e) {
  const properties = PropertiesService.getScriptProperties();
  const secret = properties.getProperty('FORM_SHARED_SECRET');
  const supplied = e && e.parameters && e.parameters.sharedSecret;
  if (!secret || !supplied || supplied.length !== 1 || !secretsMatch_(secret, supplied[0])) {
    return quoteJson_({ ok: false, code: 'unauthorized' });
  }

  const data = e.parameter;
  if (!QUOTE_UUID.test(data.requestId || '') ||
      !QUOTE_EMAIL.test(data.emailAddress || '') || data.emailAddress.length > 254 ||
      data.emailAddress.split('@')[0].length > 64) {
    return quoteJson_({ ok: false, code: 'invalid_request' });
  }

  const requestId = data.requestId.toLowerCase();
  let quoteReference = requestId;
  const error = code => quoteJson_({
    ok: false, requestId, code, ...(code === 'delivery_unknown' && { quoteReference })
  });

  const mode = properties.getProperty('QUOTE_EXECUTION_MODE');
  if ((mode !== 'preview' && mode !== 'production') || mode !== data.mode) {
    return error('config_unavailable');
  }
  const admin = properties.getProperty(mode === 'preview' ? 'PREVIEW_RECIPIENT' : 'ADMIN_EMAIL');
  const customer = mode === 'preview' ? admin : data.emailAddress;
  if (!isQuoteEmail_(admin) || !isQuoteEmail_(customer)) return error('config_unavailable');

  const minutes = Number(properties.getProperty('QUOTE_DUPLICATE_WINDOW_MINUTES') ?? '10');
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) return error('config_unavailable');

  // The authenticated function sends fields in their normalized form.
  const values = QUOTE_FIELDS.map(field => data[field] || '');
  const digest = Utilities.base64Encode(Utilities.computeHmacSha256Signature(JSON.stringify(values), secret));
  const requestKey = QUOTE_PREFIX + requestId;
  const duplicateKey = DUPLICATE_PREFIX + digest;
  const lock = LockService.getScriptLock();

  try {
    if (!lock.tryLock(1000)) return error('busy');

    const now = Date.now();
    let state = readQuoteRecord_(properties, requestKey);
    if (state?.originalId) {
      quoteReference = state.originalId;
      state = readQuoteRecord_(properties, QUOTE_PREFIX + quoteReference);
      if (!state) return error('delivery_unknown');
    }
    if (!state) {
      const duplicate = readQuoteRecord_(properties, duplicateKey);
      if (duplicate && duplicate.expiresAt > now) {
        quoteReference = duplicate.originalId;
        state = readQuoteRecord_(properties, QUOTE_PREFIX + quoteReference);
        if (!state) return error('delivery_unknown');
        if (state.digest !== digest) return error('invalid_request');
        properties.setProperty(requestKey, JSON.stringify({ originalId: quoteReference, created: now }));
      } else {
        if (MailApp.getRemainingDailyQuota() < 1) return error('mail_unavailable');
        state = { digest, created: now, stage: 'pending' };
        properties.setProperties({
          [requestKey]: JSON.stringify(state),
          [duplicateKey]: JSON.stringify({ originalId: requestId, expiresAt: now + minutes * 60000 })
        });
      }
    }

    const key = QUOTE_PREFIX + quoteReference;
    if (state.digest !== digest) return error('invalid_request');
    if (state.stage === 'admin_sending' || state.stage === 'customer_sending') return error('delivery_unknown');

    if (state.stage === 'pending') {
      if (MailApp.getRemainingDailyQuota() < 1) return error('mail_unavailable');
      const body = [
        'Quote reference: ' + quoteReference,
        '',
        ...QUOTE_FIELDS.map((field, i) => field + ': ' + values[i])
      ].join('\n');
      state.stage = 'admin_sending';
      properties.setProperty(key, JSON.stringify(state));
      MailApp.sendEmail(admin, 'New Driftless Garage Doors quote request', body);
      state.stage = 'admin_sent';
      properties.setProperty(key, JSON.stringify(state));
    }

    if (state.stage === 'admin_sent') {
      if (MailApp.getRemainingDailyQuota() < 1) return error('mail_unavailable');
      state.stage = 'customer_sending';
      properties.setProperty(key, JSON.stringify(state));
      MailApp.sendEmail(customer, 'We received your Driftless Garage Doors quote request',
        'Thanks for requesting a quote. We will be in touch within 24–48 hours.\n\nQuote reference: ' + quoteReference);
      state.stage = 'complete';
      properties.setProperty(key, JSON.stringify(state));
    }

    return state.stage === 'complete' ? quoteJson_({ ok: true, requestId, quoteReference }) : error('delivery_unknown');
  } catch {
    // A send may have completed before an exception or an interrupted checkpoint.
    return error('delivery_unknown');
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function readQuoteRecord_(properties, key) {
  const record = properties.getProperty(key);
  return record ? JSON.parse(record) : null;
}

function isQuoteEmail_(email) {
  return QUOTE_EMAIL.test(email || '') && email.length <= 254 && email.split('@')[0].length <= 64;
}

function secretsMatch_(expected, supplied) {
  if (supplied.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) {
    mismatch |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  }
  return mismatch === 0;
}

function quoteJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

// Install a daily time-driven trigger for this function in each secured project.
function pruneQuoteDeliveryState() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const properties = PropertiesService.getScriptProperties();
    const records = properties.getProperties();
    const now = Date.now();
    for (const [key, value] of Object.entries(records)) {
      if ((key.startsWith(QUOTE_PREFIX) && JSON.parse(value).created < now - QUOTE_RETENTION_MS) ||
          (key.startsWith(DUPLICATE_PREFIX) && JSON.parse(value).expiresAt <= now)) {
        properties.deleteProperty(key);
      }
    }
  } finally {
    lock.releaseLock();
  }
}
