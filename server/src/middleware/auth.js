import { getUser, verifyToken } from '../services/auth.service.js';

// Requires "Authorization: Bearer <token>" and sets req.user.
export async function requireAuth(req, res, next) {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  const userId = verifyToken(scheme.toLowerCase() === 'bearer' ? token : undefined);

  // Also rejects a valid token whose user no longer exists.
  req.user = await getUser(userId);
  next();
}
