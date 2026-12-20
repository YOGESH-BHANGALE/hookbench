import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import supertest from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';
import { registerUser, startTestDatabase } from './helpers.js';

describe('authentication', () => {
  const request = supertest(createApp({ authRateLimit: 1000 }));
  let stopDatabase;

  before(async () => {
    stopDatabase = await startTestDatabase();
  });
  after(() => stopDatabase?.());

  describe('register', () => {
    it('creates a user, stores a bcrypt hash and never returns it', async () => {
      const response = await request
        .post('/api/auth/register')
        .send({ name: ' Asha ', email: ' Asha@Example.com ', password: 'correct horse' });

      assert.equal(response.status, 201);
      assert.equal(response.body.user.name, 'Asha');
      assert.equal(response.body.user.email, 'asha@example.com');
      assert.deepEqual(Object.keys(response.body.user).sort(), [
        'createdAt',
        'email',
        'id',
        'name',
      ]);
      assert.doesNotMatch(response.text, /\$2[aby]\$|passwordHash|correct horse/);

      const stored = await User.findById(response.body.user.id).select('+passwordHash');
      assert.match(stored.passwordHash, /^\$2[aby]\$12\$/);
    });

    it('lets only one of two simultaneous registrations use an email', async () => {
      const body = { name: 'Twin', password: 'correct horse' };
      const responses = await Promise.all([
        request.post('/api/auth/register').send({ ...body, email: 'twin@example.com' }),
        request.post('/api/auth/register').send({ ...body, email: 'TWIN@example.com' }),
      ]);

      assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
      assert.equal(await User.countDocuments({ email: 'twin@example.com' }), 1);
    });

    it('reports every invalid field', async () => {
      const response = await request
        .post('/api/auth/register')
        .send({ name: ' ', email: 'nope', password: 'short', role: 'admin' });

      assert.equal(response.status, 400);
      assert.equal(response.body.error, 'Validation failed');
      const paths = response.body.details.map((detail) => detail.path);
      assert.deepEqual(paths.sort(), ['body', 'email', 'name', 'password']);
    });

    it('refuses a password longer than bcrypt can use', async () => {
      const register = (password, email) =>
        request.post('/api/auth/register').send({ name: 'Long', email, password });

      assert.equal((await register('a'.repeat(72), 'fits@example.com')).status, 201);
      assert.equal((await register('a'.repeat(73), 'long@example.com')).status, 400);
      // 25 characters, but 75 bytes.
      assert.equal((await register('न'.repeat(25), 'bytes@example.com')).status, 400);
    });
  });

  describe('login', () => {
    it('accepts the right password and any letter case in the email', async () => {
      const { credentials, user } = await registerUser(request);

      const response = await request
        .post('/api/auth/login')
        .send({ email: credentials.email.toUpperCase(), password: credentials.password });

      assert.equal(response.status, 200);
      assert.equal(response.body.user.id, user.id);
      assert.doesNotMatch(response.text, /passwordHash|\$2[aby]\$/);
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      const { credentials } = await registerUser(request);
      const login = (email) =>
        request.post('/api/auth/login').send({ email, password: 'wrong password' });

      const wrongPassword = await login(credentials.email);
      const unknownEmail = await login('nobody@example.com');

      assert.equal(wrongPassword.status, 401);
      assert.equal(unknownEmail.status, 401);
      assert.deepEqual(wrongPassword.body, unknownEmail.body);
    });

    it('refuses a database operator in place of an email or password', async () => {
      const response = await request
        .post('/api/auth/login')
        .send({ email: { $ne: null }, password: { $ne: null } });

      assert.equal(response.status, 400);
    });
  });

  describe('tokens', () => {
    const me = (authorization) => {
      const call = request.get('/api/auth/me');
      return authorization ? call.set('Authorization', authorization) : call;
    };

    it('returns the current user', async () => {
      const { user, token } = await registerUser(request);
      const response = await me(`Bearer ${token}`);

      assert.equal(response.status, 200);
      assert.deepEqual(response.body.user, user);
    });

    it('changes the name, and nothing else', async () => {
      const { user, token } = await registerUser(request);
      const change = (body) =>
        request.patch('/api/auth/me').set('Authorization', `Bearer ${token}`).send(body);

      const response = await change({ name: ' New Name ' });
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.user, { ...user, name: 'New Name' });
      assert.deepEqual((await me(`Bearer ${token}`)).body.user, response.body.user);

      for (const body of [{}, { name: '' }, { name: 'A', email: 'new@example.com' }]) {
        assert.equal((await change(body)).status, 400);
      }
      assert.equal((await request.patch('/api/auth/me').send({ name: 'A' })).status, 401);
    });

    it('expires after one day', async () => {
      const { token } = await registerUser(request);
      const { iat, exp } = jwt.decode(token);

      assert.equal(exp - iat, 24 * 60 * 60);
    });

    it('rejects missing, malformed, forged, expired and unsigned tokens', async () => {
      const { user, token } = await registerUser(request);
      const secret = process.env.JWT_SECRET;
      const options = { subject: user.id };
      const bad = {
        missing: undefined,
        'no token': 'Bearer',
        'wrong scheme': `Basic ${token}`,
        malformed: 'Bearer not.a.token',
        'other key': `Bearer ${jwt.sign({}, 'x'.repeat(40), options)}`,
        expired: `Bearer ${jwt.sign({}, secret, { ...options, expiresIn: -1 })}`,
        unsigned: `Bearer ${jwt.sign({}, null, { ...options, algorithm: 'none' })}`,
        'other algorithm': `Bearer ${jwt.sign({}, secret, { ...options, algorithm: 'HS512' })}`,
      };

      for (const [name, authorization] of Object.entries(bad)) {
        const response = await me(authorization);
        assert.equal(response.status, 401, name);
        assert.deepEqual(response.body, { error: 'Authentication required' }, name);
      }
    });

    it('never uses anything but a plain ID from a token in a query', async () => {
      await registerUser(request);
      const { exp } = jwt.decode((await registerUser(request)).token);

      // A real token cannot look like this. An object would match any user.
      for (const sub of [{ $ne: null }, 'not-an-id', 5, undefined]) {
        const payload = Buffer.from(JSON.stringify({ sub, exp })).toString('base64url');
        const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
        const signature = createHmac('sha256', process.env.JWT_SECRET)
          .update(`${header}.${payload}`)
          .digest('base64url');
        const response = await me(`Bearer ${header}.${payload}.${signature}`);
        assert.equal(response.status, 401, JSON.stringify(sub));
      }
    });

    it('rejects a valid token whose user no longer exists', async () => {
      const { user, token } = await registerUser(request);
      await User.deleteOne({ _id: user.id });

      assert.equal((await me(`Bearer ${token}`)).status, 401);
    });
  });

  it('limits repeated attempts', async () => {
    const limited = supertest(createApp({ authRateLimit: 2 }));
    const attempt = () =>
      limited.post('/api/auth/login').send({ email: 'a@example.com', password: 'guess' });

    assert.equal((await attempt()).status, 401);
    assert.equal((await attempt()).status, 401);
    const blocked = await attempt();

    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error, 'Too many attempts, try again later');
  });

  it('counts attempts by the address that a trusted proxy reports, and by no other', async () => {
    const attemptFrom = (app) => (address) =>
      app
        .post('/api/auth/login')
        .set('X-Forwarded-For', address)
        .send({ email: 'a@example.com', password: 'guess' });

    // No proxy: anybody can send this header, so it must not give a new count.
    const direct = attemptFrom(supertest(createApp({ authRateLimit: 1 })));
    assert.equal((await direct('203.0.113.1')).status, 401);
    assert.equal((await direct('203.0.113.2')).status, 429);

    // One proxy: it adds the last address. The client can only make up the others.
    const proxied = attemptFrom(supertest(createApp({ authRateLimit: 1, trustedProxies: 1 })));
    assert.equal((await proxied('203.0.113.1')).status, 401);
    assert.equal((await proxied('203.0.113.2')).status, 401);
    assert.equal((await proxied('198.51.100.9, 203.0.113.2')).status, 429);
  });
});
