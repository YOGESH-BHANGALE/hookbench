import { z } from 'zod';
import { objectId } from './common.js';

const name = z.string().trim().min(1, 'Name is required').max(100);
const description = z.string().trim().max(500);

export const projectParams = z.strictObject({ projectId: objectId });

// strictObject rejects unknown fields, so a client cannot send "owner".
export const createProjectBody = z.strictObject({ name, description: description.default('') });

export const updateProjectBody = z
  .strictObject({ name: name.optional(), description: description.optional() })
  .refine((body) => Object.keys(body).length > 0, 'Send at least one field to change');
