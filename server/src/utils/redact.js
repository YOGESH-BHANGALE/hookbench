const REPLACEMENT = '[redacted]';
// Replacing very short values, such as "1", would make every preview unreadable.
const MIN_LENGTH = 6;
// The longest form of one character that is expected here: \u0061 with each of
// its six characters written as %xx.
const MAX_ESCAPE_LENGTH = 18;

const SIMPLE_ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

// The decoders undo JSON or URL escaping. Next to the decoded text they return,
// for each of its characters, where that character starts in the original text.

function decodeJson(text) {
  let decoded = '';
  const positions = [];
  for (let at = 0; at < text.length; ) {
    positions.push(at);
    const next = text[at + 1];
    const hex = text.slice(at + 2, at + 6);
    if (text[at] === '\\' && next === 'u' && /^[0-9a-f]{4}$/i.test(hex)) {
      decoded += String.fromCharCode(parseInt(hex, 16));
      at += 6;
    } else if (text[at] === '\\' && Object.hasOwn(SIMPLE_ESCAPES, next ?? '')) {
      decoded += SIMPLE_ESCAPES[next];
      at += 2;
    } else {
      decoded += text[at];
      at += 1;
    }
  }
  return { decoded, positions };
}

// Works on bytes, with one character per byte, because one letter can be several
// %xx codes and a receiver can also send codes that form no valid letter.
const toBytes = (text) => Buffer.from(text, 'utf8').toString('latin1');

function decodeUrl(text) {
  let decoded = '';
  const positions = [];
  for (let at = 0; at < text.length; ) {
    if (text[at] === '%' && /^[0-9a-f]{2}$/i.test(text.slice(at + 1, at + 3))) {
      decoded += String.fromCharCode(parseInt(text.slice(at + 1, at + 3), 16));
      positions.push(at);
      at += 3;
      continue;
    }
    const character = String.fromCodePoint(text.codePointAt(at));
    for (const byte of toBytes(character)) {
      decoded += byte;
      positions.push(at);
    }
    at += character.length;
  }
  return { decoded, positions };
}

// Receivers often put one encoding inside another, such as JSON in a JSON text,
// so up to two are undone, one after the other.
const JSON_FORM = { decode: decodeJson, escape: '\\' };
const URL_FORM = { decode: decodeUrl, escape: '%' };
const FORMS = [
  [],
  [JSON_FORM],
  [URL_FORM],
  [JSON_FORM, JSON_FORM],
  [JSON_FORM, URL_FORM],
  [URL_FORM, JSON_FORM],
  [URL_FORM, URL_FORM],
];

// Positions always refer to the original text, whatever the number of steps.
// Returns null if a step has nothing to undo: a shorter form covers that text.
function decodeAll(text, form) {
  let result = { decoded: text, positions: null };
  for (const { decode, escape } of form) {
    if (!result.decoded.includes(escape)) return null;
    const { decoded, positions } = decode(result.decoded);
    const before = result.positions;
    result = { decoded, positions: before ? positions.map((at) => before[at]) : positions };
  }
  return result;
}

// The Knuth-Morris-Pratt search. It reads the text once, however cleverly the
// text is chosen. A regular expression built from the secrets could be made to
// run for minutes by a hostile receiver, which would freeze the whole server.
function prepareSearch(pattern) {
  const fallback = [0];
  for (let at = 1, matched = 0; at < pattern.length; at += 1) {
    while (matched > 0 && pattern[at] !== pattern[matched]) matched = fallback[matched - 1];
    if (pattern[at] === pattern[matched]) matched += 1;
    fallback[at] = matched;
  }
  return { pattern, fallback };
}

function* findAll(text, { pattern, fallback }) {
  for (let at = 0, matched = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    while (matched > 0 && code !== pattern.charCodeAt(matched)) matched = fallback[matched - 1];
    if (code === pattern.charCodeAt(matched)) matched += 1;
    if (matched === pattern.length) {
      yield [at - matched + 1, at + 1];
      matched = fallback[matched - 1];
    }
  }
}

// A receiver that gets "Bearer abc" usually echoes only "abc", and one that gets
// "Basic ..." sees the decoded name and password.
function expandValue(value) {
  const forms = [value];
  const [, scheme, rest] = /^(\S+)\s+(\S.*)$/.exec(value) ?? [];
  if (rest) forms.push(rest);
  if (rest && scheme.toLowerCase() === 'basic') {
    const credentials = Buffer.from(rest, 'base64').toString('utf8');
    forms.push(credentials, credentials.slice(credentials.indexOf(':') + 1));
  }
  return forms;
}

// Returns redact(text), which replaces every appearance of the given values. Set
// "cut" if the text was cut off: its end is then dropped, because it could hold
// the first half of a secret, which cannot be recognised.
export function createRedactor(values) {
  const patterns = [...new Set(values.flatMap(expandValue))].filter(
    (value) => value.length >= MIN_LENGTH,
  );
  const longest = Math.max(0, ...patterns.map((pattern) => pattern.length));
  const searches = patterns.map(prepareSearch);
  // URL decoding gives bytes, so the values are then compared as bytes too.
  const byteSearches = patterns.map((pattern) => prepareSearch(toBytes(pattern)));

  return function redact(text, { cut = false } = {}) {
    const end = cut ? Math.max(0, text.length - MAX_ESCAPE_LENGTH * longest) : text.length;
    const ranges = [];

    for (const form of FORMS) {
      const found = decodeAll(text, form);
      if (!found) continue;
      const { decoded, positions } = found;
      const original = (index) => (positions ? (positions[index] ?? text.length) : index);
      for (const search of form.includes(URL_FORM) ? byteSearches : searches) {
        for (const [from, to] of findAll(decoded, search)) {
          ranges.push([original(from), original(to)]);
        }
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);

    let result = '';
    let at = 0;
    for (const [from, to] of ranges) {
      if (from >= end) break;
      if (from >= at) result += text.slice(at, from) + REPLACEMENT;
      at = Math.max(at, to);
    }
    return result + text.slice(at, Math.max(at, end));
  };
}

// Everything about a target that must not appear in a report.
export function secretsOfTarget({ url, headers, secret }) {
  const { href, pathname, search, searchParams } = new URL(url);
  const segments = pathname.split('/').filter((segment) => segment.length >= 16);
  const rawQueryValues = search
    .slice(1)
    .split('&')
    .map((pair) => pair.slice(pair.indexOf('=') + 1));
  return [
    ...(secret ? [secret] : []),
    ...headers.map(({ value }) => value),
    href,
    pathname + search,
    ...searchParams.values(),
    ...rawQueryValues,
    ...segments,
  ];
}
