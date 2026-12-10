export const QUOTE_REQUEST_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function formatQuoteReference(requestId) {
  return `DGD-${requestId.toUpperCase()}`;
}

export function isQuoteReference(value) {
  return typeof value === 'string' && value.startsWith('DGD-') &&
    QUOTE_REQUEST_ID.test(value.slice(4).toLowerCase()) && value === value.toUpperCase();
}
