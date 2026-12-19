import { createHmac } from 'node:crypto';

// The documented scheme: HMAC-SHA256 over the exact bytes of the request body.
export function signBody(secret, body) {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}
