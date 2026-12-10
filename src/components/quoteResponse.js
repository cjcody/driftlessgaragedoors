import { formatQuoteReference, isQuoteReference } from '../../shared/quote-reference.js';

const errors = {
  rate_limited: 'Too many quote attempts. Please wait at least a minute and try again.',
  invalid_form: 'Check the required fields, email address and door dimensions, then try again.',
  verification_failed: 'Verification expired or could not be confirmed. Please try again.',
  verification_unavailable: 'Security verification is temporarily unavailable. Please try again or contact us directly.',
  busy: 'The quote form is busy. Please wait a moment, then try again with the same details.',
  mail_unavailable: 'Email is temporarily unavailable. Please try later with the same details or contact us directly.',
  unavailable: 'Online quotes are temporarily unavailable. Please contact us directly.'
};

export function uncertainQuoteDelivery(requestId, reference = formatQuoteReference(requestId)) {
  return `We could not confirm delivery. Contact us directly with quote reference ${reference} so we can check its status.`;
}

export async function readQuoteSubmission(response, requestId) {
  if (response.status === 429) return { error: errors.rate_limited };

  const result = await response.json();
  if (response.ok && result?.ok === true && isQuoteReference(result.quoteReference)) {
    return { quoteReference: result.quoteReference };
  }
  if (result?.code === 'delivery_unknown') {
    const reference = isQuoteReference(result.quoteReference) ? result.quoteReference : undefined;
    return { error: uncertainQuoteDelivery(requestId, reference) };
  }
  if (Object.hasOwn(errors, result?.code)) return { error: errors[result.code] };
  return { error: uncertainQuoteDelivery(requestId) };
}
