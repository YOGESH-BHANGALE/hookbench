import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { HttpError } from '../utils/httpError.js';
import { objectId } from '../validation/common.js';

const BCRYPT_COST = 12;
const TOKEN_LIFETIME = '1d';
const TOKEN_ALGORITHM = 'HS256';
const DUPLICATE_KEY = 11000;

// Compared against when the email is unknown, so that case takes as long as a
// wrong password and does not reveal which emails are registered.
const UNUSED_HASH = bcrypt.hashSync('no-account-has-this-password', BCRYPT_COST);

function createToken(user) {
  return jwt.sign({}, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: TOKEN_LIFETIME,
    algorithm: TOKEN_ALGORITHM,
  });
}

// Returns the user ID, or throws 401.
export function verifyToken(token) {
  try {
    // Naming the algorithm stops a token from choosing its own, such as "none".
    const { sub } = jwt.verify(token, env.JWT_SECRET, { algorithms: [TOKEN_ALGORITHM] });
    // It is used in a query, where an object such as { $ne: null } matches anybody.
    return objectId.parse(sub);
  } catch {
    throw new HttpError(401, 'Authentication required');
  }
}

export async function getUser(userId) {
  const user = await User.findById(userId);
  if (!user) throw new HttpError(401, 'Authentication required');
  return user;
}

export async function updateProfile(user, { name }) {
  user.name = name;
  return user.save();
}

export async function register({ name, email, password }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  try {
    const user = await User.create({ name, email, passwordHash });
    return { user, token: createToken(user) };
  } catch (error) {
    // The unique index decides. Checking first would still let two
    // simultaneous requests through.
    if (error.code === DUPLICATE_KEY) throw new HttpError(409, 'Email is already registered');
    throw error;
  }
}

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const matches = await bcrypt.compare(password, user?.passwordHash ?? UNUSED_HASH);

  if (!user || !matches) throw new HttpError(401, 'Invalid email or password');
  return { user, token: createToken(user) };
}
