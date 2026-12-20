import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app.js';

describe('the built client', () => {
  let folder;
  let request;

  before(async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), 'hookbench-client-'));
    await mkdir(path.join(folder, 'assets'));
    await writeFile(path.join(folder, 'index.html'), '<title>HookBench</title>');
    await writeFile(path.join(folder, 'assets', 'index-abc.js'), 'run();');
    request = supertest(createApp({ clientDir: folder }));
  });
  after(() => rm(folder, { recursive: true, force: true }));

  // There is no database here: the page must load without one.
  it('is returned for every page address, and checked for a new version each time', async () => {
    for (const page of ['/', '/index.html', '/login', '/projects/1/runs/2?page=3']) {
      const response = await request.get(page);
      assert.equal(response.status, 200, page);
      assert.match(response.headers['content-type'], /^text\/html/);
      assert.equal(response.headers['cache-control'], 'no-cache');
      assert.match(response.text, /<title>HookBench/);
    }
  });

  it('has assets that can be kept for good, because a new version has a new name', async () => {
    const response = await request.get('/assets/index-abc.js');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /javascript/);
    assert.equal(response.headers['cache-control'], 'public, max-age=31536000, immutable');
  });

  it('does not hide missing files, API routes and other methods behind the page', async () => {
    for (const [method, address, status] of [
      ['get', '/assets/old.js', 404],
      ['get', '/api/nope', 503], // No database in this test.
      ['post', '/login', 404],
    ]) {
      const response = await request[method](address);
      assert.equal(response.status, status, address);
      assert.equal(typeof response.body.error, 'string', address);
    }
  });

  it('gives access to no file outside its folder', async () => {
    for (const address of [
      '/..%2f..%2fpackage.json',
      '/%2e%2e/package.json',
      '/assets/..%5c..%5cx',
    ]) {
      assert.doesNotMatch((await request.get(address)).text, /"name"|"version"/, address);
    }
  });

  it('may also be opened over plain HTTP', async () => {
    const policy = (await request.get('/')).headers['content-security-policy'];
    assert.match(policy, /script-src 'self'/);
    assert.doesNotMatch(policy, /upgrade-insecure-requests/);
  });

  it('is not served in development, where Vite does that', async () => {
    assert.equal((await supertest(createApp()).get('/login')).status, 404);
  });
});
