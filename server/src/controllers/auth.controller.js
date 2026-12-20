import * as authService from '../services/auth.service.js';
import { presentUser } from '../utils/present.js';

// Express 5 passes rejected promises to the error handler, so no try/catch here.

export async function register(req, res) {
  const { user, token } = await authService.register(req.validated.body);
  res.status(201).json({ user: presentUser(user), token });
}

export async function login(req, res) {
  const { user, token } = await authService.login(req.validated.body);
  res.json({ user: presentUser(user), token });
}

export function me(req, res) {
  res.json({ user: presentUser(req.user) });
}

export async function updateMe(req, res) {
  const user = await authService.updateProfile(req.user, req.validated.body);
  res.json({ user: presentUser(user) });
}
