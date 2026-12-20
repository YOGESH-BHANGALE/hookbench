// Loaded before every test file. These values are fake and used only by tests.
// The database address is unusable on purpose: tests connect to their own
// in-memory MongoDB and must never reach the database in server/.env.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/not-a-real-database';
process.env.JWT_SECRET = 'test-only-jwt-secret-that-is-not-used-anywhere-else';
process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
// Set even when empty, so values in server/.env are not used.
process.env.HOST = '';
process.env.DEV_ALLOWED_TARGET_ORIGIN = '';
process.env.BLOCKED_TARGET_RANGES = '';
process.env.TRUSTED_PROXIES = '';
process.env.CLIENT_DIR = '';
