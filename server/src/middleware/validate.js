import { HttpError } from '../utils/httpError.js';

// validate({ body, params }) checks each part with a Zod schema and puts the
// cleaned values in req.validated. Handlers must read from there, not req.body.
export function validate(schemas) {
  return function validateRequest(req, res, next) {
    const details = [];
    const validated = {};

    for (const [part, schema] of Object.entries(schemas)) {
      const result = schema.safeParse(req[part]);
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({ path: issue.path.join('.') || part, message: issue.message });
        }
      }
    }

    if (details.length > 0) return next(new HttpError(400, 'Validation failed', { details }));

    req.validated = validated;
    return next();
  };
}
