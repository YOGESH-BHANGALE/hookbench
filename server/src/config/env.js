import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Resolve from this file so the server finds server/.env from any working directory.
dotenv.config({
  path: path.resolve(import.meta.dirname, '../../.env'),
  quiet: true,
});

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z
    .string('is required')
    .regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://'),
  // Required in every environment: a default would be a publicly known key.
  JWT_SECRET: z.string('is required').min(32, 'must be at least 32 characters'),
});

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
