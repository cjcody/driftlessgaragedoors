const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

const errors = {
  rate_limited: 'Too many quote attempts. Please wait at least a minute and try again.',
  invalid_form: 'Check the required fields, email address and door dimensions, then try again.',
  verification_failed: 'Verification expired or could not be confirmed. Please try again.',
  verification_unavailable: 'Security verification is temporarily unavailable. Please try again or contact us directly.',
  busy: 'The quote form is busy. Please wait a moment, then try again with the same details.',
  mail_unavailable: 'Email is temporarily unavailable. Please try later with the same details or contact us directly.',
  unavailable: 'Online quotes are temporarily unavailable. Please contact us directly.'
};

export function uncertainQuoteDelivery(reference) {
  return `We could not confirm delivery. Contact us directly with quote reference ${reference} so we can check its status.`;
}

export async function quoteSubmissionError(response, requestId) {
  if (response.status === 429) return errors.rate_limited;

  const result = await response.json();
  if (response.ok && result?.ok === true) return null;
  if (result?.code === 'delivery_unknown') {
    const reference = typeof result.quoteReference === 'string' && UUID.test(result.quoteReference)
      ? result.quoteReference : requestId;
    return uncertainQuoteDelivery(reference);
  }
  if (Object.hasOwn(errors, result?.code)) return errors[result.code];
  return uncertainQuoteDelivery(requestId);
}
