import { createHmac } from 'node:crypto';

// The documented scheme: HMAC-SHA256 over the exact bytes of the request body.
export function signBody(secret, body) {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

// The right format with a wrong value: the first digit is changed.
export function breakSignature(signature) {
  return signature.replace(/=(.)/, (_, digit) => (digit === '0' ? '=1' : '=0'));
}
