import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRedactor, secretsOfTarget } from '../src/utils/redact.js';

const TOKEN = 'abc/123"def&4567';
const redact = createRedactor([`Bearer ${TOKEN}`]);

describe('redaction', () => {
  it('finds a value in every common form', () => {
    const everyByteEncoded = [...Buffer.from(TOKEN)].map((byte) => `%${byte.toString(16)}`).join('');
    const everyCharacterEscaped = [...TOKEN]
      .map((character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`)
      .join('');
    const cases = {
      'whole value': [`Bearer ${TOKEN}`, '[redacted]'],
      'without Bearer': [`bad token ${TOKEN}.`, 'bad token [redacted].'],
      'twice in a row': [TOKEN + TOKEN, '[redacted][redacted]'],
      JSON: [JSON.stringify({ t: TOKEN }), '{"t":"[redacted]"}'],
      'JSON with other escapes': ['{"t":"abc\\/123\\"def\\u00264567"}', '{"t":"[redacted]"}'],
      'JSON, every character': [`"${everyCharacterEscaped}"`, '"[redacted]"'],
      URL: [`?t=${encodeURIComponent(TOKEN)}&z=1`, '?t=[redacted]&z=1'],
      'URL in lower case': [encodeURIComponent(TOKEN).toLowerCase(), '[redacted]'],
      'URL, every byte': [everyByteEncoded, '[redacted]'],
      'after broken escapes': [`%ff%ff%e0${everyByteEncoded}!`, '%ff%ff%e0[redacted]!'],
    };
    for (const [name, [text, expected]] of Object.entries(cases)) {
      assert.equal(redact(text), expected, name);
    }
  });

  it('finds a value that was encoded twice', () => {
    const inJson = (text) => JSON.stringify({ t: text });
    // What PHP, for example, makes of a slash.
    const slashed = (text) => inJson(text).replaceAll('/', '\\/');
    const cases = {
      'JSON inside JSON': inJson(inJson(TOKEN)),
      'JSON inside JSON, with escaped slashes': slashed(slashed(TOKEN)),
      'JSON inside a URL': encodeURIComponent(inJson(TOKEN)),
      'URL inside JSON': inJson(encodeURIComponent(TOKEN)).replaceAll('%', '\\u0025'),
      'URL inside a URL': encodeURIComponent(encodeURIComponent(TOKEN)),
    };
    for (const [name, text] of Object.entries(cases)) {
      assert.match(redact(text), /\[redacted\]/, name);
      assert.doesNotMatch(redact(text), /abc|123|def|4567/, name);
    }
  });

  it('finds decoded Basic credentials', () => {
    const value = `Basic ${Buffer.from('asha:hunter22').toString('base64')}`;
    assert.equal(
      createRedactor([value])('user asha:hunter22 / hunter22'),
      'user [redacted] / [redacted]',
    );
  });

  it('finds values that are not ASCII', () => {
    const secret = 'पासवर्ड-😀';
    for (const text of [secret, JSON.stringify(secret), encodeURIComponent(secret)]) {
      assert.equal(createRedactor([secret])(text).replaceAll('"', ''), '[redacted]');
    }
  });

  it('leaves other text exactly as it is', () => {
    const text = '{"a":"b%20c\\n","d":"\\u0061%zz\\"","e":"नमस्ते"}';
    assert.equal(redact(text), text);
    assert.equal(createRedactor([])(text), text);
  });

  it('ignores values shorter than 6 characters', () => {
    assert.equal(createRedactor(['1', 'abcde', ''])('1 abcde 101'), '1 abcde 101');
  });

  it('merges overlapping values', () => {
    assert.equal(createRedactor(['abcdefgh', 'efghijkl'])('-abcdefghijkl-'), '-[redacted]-');
  });

  it('leaves no part of a secret that was cut off', () => {
    const secret = 'SECRET-abcdefghijklmnopq';
    const escaped = [...secret]
      .map((character) => `\\u00${character.charCodeAt(0).toString(16)}`)
      .join('');
    for (const form of [secret, escaped]) {
      for (let kept = 1; kept <= form.length; kept += 1) {
        const text = 'x'.repeat(500) + form.slice(0, kept);
        const result = createRedactor([secret])(text, { cut: true });
        assert.match(result, /^x+(\[redacted\])?$/, `${kept} characters`);
      }
    }
  });

  it('stays fast when a receiver tries to slow it down', () => {
    const values = Array.from({ length: 10 }, (_, n) => `${'K'.repeat(2046 - n)}Q`);
    const hostile = `${'K'.repeat(2047)}z`.repeat(16);

    // Processor time, so that other programs on a busy computer do not count.
    const started = process.cpuUsage();
    createRedactor(values)(hostile);
    createRedactor(values)('\\u004b'.repeat(5461));
    createRedactor(values)('%4b'.repeat(10_922));
    // Every form has something to decode.
    createRedactor(values)(`${'K'.repeat(2047)}z`.repeat(15) + '\\\\u0025%255c%25');
    const { user, system } = process.cpuUsage(started);
    const time = (user + system) / 1000;

    assert.ok(time < 1000, `took ${time} ms`);
  });

  it('collects everything about a target that must stay hidden', () => {
    const redactTarget = createRedactor(
      secretsOfTarget({
        url: 'https://a.example/hooks/T0KEN-IN-THE-PATH/x?key=QUERY%20TOKEN&z=1',
        headers: [{ name: 'X-Key', value: 'HEADERTOKEN' }],
        secret: 'signing-secret',
      }),
    );
    for (const text of [
      'https://a.example/hooks/T0KEN-IN-THE-PATH/x?key=QUERY%20TOKEN&z=1',
      '/hooks/T0KEN-IN-THE-PATH/x?key=QUERY%20TOKEN&z=1',
      'T0KEN-IN-THE-PATH',
      'QUERY TOKEN',
      'QUERY%20TOKEN',
      'HEADERTOKEN',
      'signing-secret',
    ]) {
      assert.equal(redactTarget(text), '[redacted]', text);
    }
  });
});
