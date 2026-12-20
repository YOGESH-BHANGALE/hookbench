import { z } from 'zod';

export const objectId = z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid ID');

export const headerName = z
  .string()
  .max(100)
  .regex(/^[!#$%&'*+.^_`|~0-9a-z-]+$/i, 'Not a valid header name')
  // Has a special meaning in JavaScript objects.
  .refine((name) => name.toLowerCase() !== '__proto__', 'Not a valid header name');

// The form shows this message below the field, so it says what to enter.
export const wholeNumberMessage = (min, max, unit) =>
  `Enter a whole number ${unit ? `of ${unit} ` : ''}from ${min} to ${max}`;

// Zod uses the message of z.number() for the checks that follow it too.
export const wholeNumber = (min, max, unit) =>
  z.number(wholeNumberMessage(min, max, unit)).int().min(min).max(max);

export const timeoutMs = wholeNumber(1000, 10_000, 'milliseconds');

const status = wholeNumber(100, 599);
export const statusRange = z
  .strictObject({ min: status, max: status })
  .refine(({ min, max }) => min <= max, 'The lowest status must not be above the highest');
