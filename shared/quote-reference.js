export const QUOTE_REQUEST_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function formatQuoteReference(requestId) {
  // The first two UUIDv4 groups contain 48 random bits, before the version and variant fields.
  const hex = requestId.slice(0, 13).replace('-', '').toUpperCase();
  return `DGD-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8)}`;
}

export function isQuoteReference(value) {
  return typeof value === 'string' && /^DGD-(?:[0-9A-F]{4}-){2}[0-9A-F]{4}$/.test(value);
}
