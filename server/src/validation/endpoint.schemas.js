import { z } from 'zod';
import { MASK } from '../utils/present.js';
import { objectId } from './common.js';

const DEFAULT_SIGNATURE_HEADER = 'X-HookBench-Signature';

// Set by HookBench or by the network layer. Changing them would break the
// request or misdescribe its body.
const RESERVED_HEADERS = new Set([
  'host',
  'content-length',
  'content-type',
  'content-encoding',
  'connection',
  'transfer-encoding',
  'keep-alive',
  'te',
  'trailer',
  'upgrade',
  'expect',
  'cookie',
]);

function isReserved(name) {
  const lower = name.toLowerCase();
  return RESERVED_HEADERS.has(lower) || /^(proxy-|x-hookbench-)/.test(lower);
}

const notMasked = (value) => !value.includes(MASK);

const headerName = z
  .string()
  .max(100)
  .regex(/^[!#$%&'*+.^_`|~0-9a-z-]+$/i, 'Not a valid header name')
  // Has a special meaning in JavaScript objects.
  .refine((name) => name.toLowerCase() !== '__proto__', 'Not a valid header name');

const headers = (valueSchema) =>
  z
    .array(
      z.strictObject({
        name: headerName.refine((name) => !isReserved(name), 'This header is set by HookBench'),
        value: valueSchema,
      }),
    )
    .max(10, 'At most 10 custom headers')
    .refine(
      (list) => new Set(list.map(({ name }) => name.toLowerCase())).size === list.length,
      'Each header can be used only once',
    );

// Printable ASCII without spaces at either end. A line break could otherwise
// add headers to the request, and would put the value into an error message.
const headerValue = z
  .string()
  .max(2048)
  .regex(/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/, 'Use printable characters only');

const name = z.string().trim().min(1, 'Name is required').max(100);
// Checked in detail by the URL policy.
const url = z
  .string()
  .trim()
  .min(1, 'URL is required')
  .max(2048)
  .refine(notMasked, 'Enter the complete URL, not the hidden version');
const signingSecret = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(256)
  .refine(notMasked, 'Enter the secret itself, not the hidden version')
  .nullable();
const signatureHeader = headerName.refine(
  (value) => value.toLowerCase() === DEFAULT_SIGNATURE_HEADER.toLowerCase() || !isReserved(value),
  'This header is set by HookBench',
);
const timeoutMs = z.number().int().min(1000).max(10_000);
const status = z.number().int().min(100).max(599);
const expectedStatus = z
  .strictObject({ min: status, max: status })
  .refine(({ min, max }) => min <= max, 'The lowest status must not be above the highest');

export const projectEndpointsParams = z.strictObject({ projectId: objectId });
export const endpointParams = z.strictObject({ endpointId: objectId });

export const createEndpointBody = z.strictObject({
  name,
  url,
  authorisationConfirmed: z.literal(true, 'Confirm that you are authorised to test this URL'),
  signingSecret: signingSecret.default(null),
  headers: headers(headerValue).default([]),
  signatureHeader: signatureHeader.default(DEFAULT_SIGNATURE_HEADER),
  timeoutMs: timeoutMs.default(5000),
  expectedStatus: expectedStatus.default({ min: 200, max: 299 }),
  active: z.boolean().default(true),
});

// In an update, a header without a value keeps the stored one.
export const updateEndpointBody = z
  .strictObject({
    version: z.number().int().min(1),
    name: name.optional(),
    url: url.optional(),
    authorisationConfirmed: z.boolean().optional(),
    signingSecret: signingSecret.optional(),
    headers: headers(headerValue.optional()).optional(),
    signatureHeader: signatureHeader.optional(),
    timeoutMs: timeoutMs.optional(),
    expectedStatus: expectedStatus.optional(),
    active: z.boolean().optional(),
  })
  .refine(
    (body) => Object.keys(body).some((key) => !['version', 'authorisationConfirmed'].includes(key)),
    'Send at least one field to change',
  );
