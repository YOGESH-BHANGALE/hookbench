import { z } from 'zod';

export const objectId = z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid ID');

export const headerName = z
  .string()
  .max(100)
  .regex(/^[!#$%&'*+.^_`|~0-9a-z-]+$/i, 'Not a valid header name')
  // Has a special meaning in JavaScript objects.
  .refine((name) => name.toLowerCase() !== '__proto__', 'Not a valid header name');

export const timeoutMs = z.number().int().min(1000).max(10_000);

const status = z.number().int().min(100).max(599);
export const statusRange = z
  .strictObject({ min: status, max: status })
  .refine(({ min, max }) => min <= max, 'The lowest status must not be above the highest');
