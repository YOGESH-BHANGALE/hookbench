import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';
const IV_BYTES = 12;
// Must be given explicitly: without it Node accepts a tag cut to 4 bytes.
const TAG_BYTES = 16;

// The stored value was changed, belongs somewhere else, or was encrypted with
// another key. Nothing may be sent in that case.
export class UnreadableValueError extends Error {
  constructor() {
    super('A stored value could not be decrypted');
    this.name = 'UnreadableValueError';
    this.code = 'CREDENTIALS_UNREADABLE';
  }
}

// Authenticated together with the value but not stored with it. Decryption only
// works with the same context, so a secret copied to another endpoint, field,
// header or host cannot be read there.
function contextBytes({ endpointId, field, headerName, origin }) {
  return Buffer.from(
    JSON.stringify([VERSION, String(endpointId), field, headerName?.toLowerCase() ?? null, origin]),
  );
}

export function encrypt(text, context, key = env.ENCRYPTION_KEY) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(contextBytes(context));
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);

  const parts = [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url'));
  return [VERSION, ...parts].join(':');
}

export function decrypt(stored, context, key = env.ENCRYPTION_KEY) {
  try {
    const [version, ...parts] = stored.split(':');
    const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, 'base64url'));
    if (version !== VERSION || iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new UnreadableValueError();
    }

    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(contextBytes(context));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new UnreadableValueError();
  }
}
