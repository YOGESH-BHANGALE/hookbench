import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('A valid email is required'));

const name = z.string().trim().min(1, 'Name is required').max(100);

export const updateProfileBody = z.strictObject({ name });

export const registerBody = z.strictObject({
  name,
  email,
  // bcrypt ignores everything after 72 bytes, so longer passwords are refused
  // instead of being silently shortened.
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password is too long'),
});

// Only checks types: a login must not reveal the password rules.
export const loginBody = z.strictObject({
  email,
  password: z.string().min(1, 'Password is required').max(1000),
});
