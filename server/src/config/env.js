import path from 'node:path';
import dotenv from 'dotenv';
import ipaddr from 'ipaddr.js';
import { z } from 'zod';

// Resolve from this file so the server finds server/.env from any working directory.
dotenv.config({
  path: path.resolve(import.meta.dirname, '../../.env'),
  quiet: true,
});

const LOOPBACK_HOST = /^(localhost|127\.\d+\.\d+\.\d+|::1)$/;
const LOOPBACK_ORIGIN = /^http:\/\/(127\.\d+\.\d+\.\d+|\[::1\]):\d+$/;
const DEFAULT_MONGODB_PORT = '27017';

// In a .env file, "NAME=" means "not set".
const optional = (schema) => z.preprocess((value) => value || undefined, schema);

// Targets are compared as IPv4 where possible, so a range such as
// ::ffff:203.0.113.0/120 must become 203.0.113.0/24 or it would never match.
function toRange(text) {
  const [address, prefixLength] = text.includes('/') ? ipaddr.parseCIDR(text) : [ipaddr.parse(text)];
  const bits = prefixLength ?? (address.kind() === 'ipv4' ? 32 : 128);
  if (address.kind() === 'ipv4' || !address.isIPv4MappedAddress()) return [address, bits];
  if (bits < 96) throw new Error('Not a usable range');
  return [address.toIPv4Address(), bits - 96];
}

// "10.0.0.0/8, 203.0.113.7" becomes a list of [address, prefix length] pairs.
const addressRanges = z.string().default('').transform((text, context) => {
  const entries = text.split(',').map((entry) => entry.trim()).filter(Boolean);
  try {
    return entries.map(toRange);
  } catch {
    context.addIssue({ code: 'custom', message: 'must be a list of IP addresses or CIDR ranges' });
    return z.NEVER;
  }
});

function mongodbPorts(uri) {
  const hosts = uri.replace(/^[^:]+:\/\//, '').split(/[/?]/)[0].split('@').at(-1).split(',');
  return [DEFAULT_MONGODB_PORT, ...hosts.map((host) => host.match(/:(\d+)$/)?.[1])];
}

// The one local address that HookBench may send to is an exception to its own
// safety rules, so it is only accepted where nobody else can reach the API.
function checkAllowedOrigin(env, context) {
  const origin = env.DEV_ALLOWED_TARGET_ORIGIN;
  if (!origin) return;

  const fail = (message) =>
    context.addIssue({ code: 'custom', path: ['DEV_ALLOWED_TARGET_ORIGIN'], message });

  if (env.NODE_ENV === 'production') fail('must not be set in production');
  if (!LOOPBACK_HOST.test(env.HOST)) fail('can only be used when HOST is a loopback address');

  const url = LOOPBACK_ORIGIN.test(origin) && URL.canParse(origin) ? new URL(origin) : null;
  if (url?.origin !== origin) {
    fail('must look like http://127.0.0.1:4000');
  } else if ([String(env.PORT), ...mongodbPorts(env.MONGODB_URI)].includes(url.port)) {
    fail('must not use the port of HookBench or MongoDB');
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Loopback only, so nobody else on the network can reach a development server.
  HOST: optional(z.string().default('127.0.0.1')),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z
    .string('is required')
    .regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://'),
  // Required in every environment: a default would be a publicly known key.
  JWT_SECRET: z.string('is required').min(32, 'must be at least 32 characters'),
  // The pattern matters: Buffer.from(text, 'hex') stops at the first typo
  // without an error, which would leave a much shorter key.
  ENCRYPTION_KEY: z
    .string('is required')
    .regex(/^[0-9a-f]{64}$/i, 'must be exactly 64 hexadecimal characters')
    .transform((text) => Buffer.from(text, 'hex')),
  DEV_ALLOWED_TARGET_ORIGIN: optional(z.string().optional()),
  BLOCKED_TARGET_RANGES: addressRanges,
  // The default trusts nobody: anyone can send an X-Forwarded-For header.
  TRUSTED_PROXIES: optional(z.coerce.number().int().min(0).max(10).default(0)),
  CLIENT_DIR: optional(
    z.string().default(path.resolve(import.meta.dirname, '../../../client/dist')),
  ),
}).superRefine(checkAllowedOrigin);

const result = envSchema.safeParse(process.env);

if (!result.success) {
  // Report variable names and reasons only; values may contain credentials.
  const problems = result.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  console.error(
    `Invalid server configuration:\n${problems}\nCopy server/.env.example to server/.env and set the values.`,
  );
  process.exit(1);
}

export const env = Object.freeze(result.data);
