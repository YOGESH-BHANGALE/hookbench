import { z } from 'zod';
import { objectId } from './common.js';

export const runParams = z.strictObject({ runId: objectId });
export const caseParams = z.strictObject({ caseId: objectId });

export const listRunsQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  endpointId: objectId.optional(),
  suiteId: objectId.optional(),
});
