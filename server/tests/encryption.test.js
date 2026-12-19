import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { decrypt, encrypt } from '../src/services/encryption.service.js';

const context = {
  endpointId: '64b000000000000000000001',
  field: 'header',
  headerName: 'Authorization',
  origin: 'https://a.example',
};
const unreadable = { name: 'UnreadableValueError', code: 'CREDENTIALS_UNREADABLE' };

describe('encryption', () => {
  it('returns the original text and never the same ciphertext twice', () => {
    const first = encrypt('Bearer नमस्ते', context);
    const second = encrypt('Bearer नमस्ते', context);

    assert.equal(decrypt(first, context), 'Bearer नमस्ते');
    assert.notEqual(first, second);
    assert.match(first, /^v1:[\w-]{16}:[\w-]{22}:[\w-]+$/);
  });

  it('ignores the letter case of a header name', () => {
    const stored = encrypt('value', context);
    assert.equal(decrypt(stored, { ...context, headerName: 'AUTHORIZATION' }), 'value');
  });

  it('cannot be read in any other place or with another key', () => {
    const stored = encrypt('value', context);
    const others = {
      endpoint: { ...context, endpointId: '64b000000000000000000002' },
      field: { ...context, field: 'secret' },
      header: { ...context, headerName: 'X-Api-Key' },
      origin: { ...context, origin: 'https://b.example' },
      port: { ...context, origin: 'https://a.example:8443' },
    };

    for (const [name, other] of Object.entries(others)) {
      assert.throws(() => decrypt(stored, other), unreadable, name);
    }
    assert.throws(() => decrypt(stored, context, randomBytes(32)), unreadable);
  });

  it('rejects changed, shortened and malformed values', () => {
    const [version, iv, tag, ciphertext] = encrypt('value', context).split(':');
    const flip = (text) => (text[0] === 'A' ? 'B' : 'A') + text.slice(1);
    const join = (...parts) => parts.join(':');

    for (const stored of [
      join(version, iv, tag, flip(ciphertext)),
      join(version, iv, flip(tag), ciphertext),
      join(version, flip(iv), tag, ciphertext),
      join('v2', iv, tag, ciphertext),
      join(version, iv, tag),
      'plain text',
      '',
      undefined,
    ]) {
      assert.throws(() => decrypt(stored, context), unreadable, String(stored));
    }
  });

  it('rejects a correct tag that was cut to 4 bytes', () => {
    const key = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(
      Buffer.from(
        JSON.stringify(['v1', context.endpointId, 'header', 'authorization', context.origin]),
      ),
    );
    const ciphertext = Buffer.concat([cipher.update('value'), cipher.final()]);
    const store = (tag) =>
      ['v1', ...[iv, tag, ciphertext].map((part) => part.toString('base64url'))].join(':');

    // The full tag works, which shows that only its length is the problem.
    assert.equal(decrypt(store(cipher.getAuthTag()), context, key), 'value');
    assert.throws(() => decrypt(store(cipher.getAuthTag().subarray(0, 4)), context, key), unreadable);
  });
});
