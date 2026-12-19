import { requireOwnedEndpoint } from '../services/access.service.js';

// Sets req.endpoint, or answers 404 if it belongs to someone else. The handler
// must use this copy instead of loading the endpoint a second time.
export async function loadEndpoint(req, res, next) {
  req.endpoint = await requireOwnedEndpoint(req.user.id, req.validated.params.endpointId);
  next();
}
