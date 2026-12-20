import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import dgram from 'node:dgram';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it, mock } from 'node:test';
import ipaddr from 'ipaddr.js';
import { createUrlPolicy, resolveHostname } from '../src/utils/safeUrl.js';

const PUBLIC = '93.184.215.14';
const OWN_ADDRESS = '203.0.114.9';
const unavailable = { code: 'DESTINATION_UNAVAILABLE' };

// A policy whose DNS answers come from this table instead of the internet.
function policyWith(names = {}, options = {}) {
  return createUrlPolicy({
    allowedOrigin: undefined,
    blockedRanges: [ipaddr.parseCIDR('198.41.0.0/24')],
    ownAddresses: () => [OWN_ADDRESS],
    resolve: async (hostname) => {
      if (!names[hostname]) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
      return names[hostname];
    },
    ...options,
  });
}

const BLOCKED_ADDRESSES = [
  '127.0.0.1',
  '127.8.8.8',
  '0.0.0.0',
  '10.0.0.1',
  '172.16.0.1',
  '192.168.1.1',
  '169.254.169.254',
  '100.64.0.1',
  '100.100.100.200',
  '192.0.0.192',
  '198.18.0.1',
  '224.0.0.1',
  '255.255.255.255',
  '168.63.129.16',
  '198.41.0.4',
  OWN_ADDRESS,
  '::',
  '::1',
  'fe80::1',
  'fc00::1',
  'fd00:ec2::254',
  'fec0::1',
  'ff02::1',
  '::ffff:10.0.0.1',
  '::ffff:168.63.129.16',
  '::7f00:1',
  '64:ff9b::7f00:1',
  '64:ff9b:1::1',
  '2002:7f00:1::',
  '2001:db8::1',
];

describe('URL policy', () => {
  it('rejects blocked addresses in the URL and in DNS answers', async () => {
    for (const address of BLOCKED_ADDRESSES) {
      const host = address.includes(':') ? `[${address}]` : address;
      assert.throws(() => policyWith().parse(`https://${host}/`), unavailable, address);

      const policy = policyWith({ 'a.example': [address] });
      await assert.rejects(policy.check('https://a.example/'), unavailable, address);
    }
  });

  it('rejects disguised loopback addresses', () => {
    for (const host of [
      '2130706433',
      '0x7f000001',
      '0177.0.0.1',
      '127.1',
      '１２７.0.0.1',
      '127.0.0.1.',
      'localhost.',
    ]) {
      assert.throws(() => policyWith().parse(`https://${host}/`), unavailable, host);
    }
  });

  it('rejects malformed and unsafe URLs with a helpful message', () => {
    const cases = {
      'not a url': /complete URL/,
      '//example.com': /complete URL/,
      'http://example.com/': /https/,
      'ftp://example.com/': /https/,
      'javascript:alert(1)': /https/,
      'https://user:pass@example.com/': /username/,
      'https://user@example.com/': /username/,
      'https://example.com/#top': /fragment/,
      'https://example.com/#': /fragment/,
      [`https://example.com/${'a'.repeat(2048)}`]: /2048/,
      // 520 characters as typed, but over 3,000 once encoded.
      [`https://example.com/${'é'.repeat(500)}`]: /2048/,
    };
    for (const [url, message] of Object.entries(cases)) {
      assert.throws(() => policyWith().parse(url), { code: 'INVALID_URL', message }, url);
    }
  });

  it('accepts public addresses and names', async () => {
    const policy = policyWith({ 'a.example': [PUBLIC, '2606:4700::1111'] });

    assert.equal((await policy.check('HTTPS://A.example:443/Hook?x=1')).href, 'https://a.example/Hook?x=1');
    for (const url of ['https://8.8.8.8/', 'https://[2606:4700::1111]:8443/']) {
      assert.ok(await policy.check(url), url);
    }
  });

  it('rejects a name if even one of its addresses is not public', async () => {
    const policy = policyWith({ 'mixed.example': [PUBLIC, '10.0.0.1'] });
    await assert.rejects(policy.check('https://mixed.example/'), unavailable);
  });

  it('gives the same error for private and nonexistent names', async () => {
    const policy = policyWith({ 'private.example': ['10.0.0.1'] });
    const errorFor = (host) => policy.check(`https://${host}/`).catch((error) => error);

    const hidden = await errorFor('private.example');
    const missing = await errorFor('missing.example');

    assert.equal(hidden.message, missing.message);
    assert.equal(hidden.code, missing.code);
  });

  it('allows one exact local origin and nothing else local', () => {
    const policy = policyWith({}, { allowedOrigin: 'http://127.0.0.1:4000' });

    assert.ok(policy.parse('http://127.0.0.1:4000/ok?x=1'));
    for (const url of [
      'http://127.0.0.1:4001/',
      'http://127.0.0.1/',
      'http://localhost:4000/',
      'https://127.0.0.1:4000/',
      'http://127.0.0.2:4000/',
    ]) {
      assert.throws(() => policy.parse(url), url);
    }
    assert.throws(() => policyWith().parse('http://127.0.0.1:4000/'));
  });

  it("blocks this computer's own addresses by default", () => {
    // A public address, so only the own-address rule can block it.
    const networks = mock.method(os, 'networkInterfaces', () => ({
      eth0: [{ address: OWN_ADDRESS }],
    }));
    const policy = createUrlPolicy({ allowedOrigin: undefined });
    try {
      assert.throws(() => policy.parse(`https://${OWN_ADDRESS}/`), unavailable);
    } finally {
      networks.mock.restore();
    }
    assert.ok(policy.parse(`https://${OWN_ADDRESS}/`));
  });

  it('blocks the ranges in BLOCKED_TARGET_RANGES, in every notation', () => {
    const script = `
      import { createUrlPolicy } from './src/utils/safeUrl.js';
      const policy = createUrlPolicy();
      const isBlocked = (host) => {
        try { policy.parse('https://' + host + '/'); return false; } catch { return true; }
      };
      console.log(JSON.stringify(process.argv.slice(1).map(isBlocked)));
    `;
    const hosts = ['203.0.114.7', '198.41.0.4', '198.41.1.4', '93.184.215.14', '8.8.8.8'];
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', script, ...hosts],
      {
        cwd: path.resolve(import.meta.dirname, '..'),
        encoding: 'utf8',
        env: {
          ...process.env,
          BLOCKED_TARGET_RANGES: '203.0.114.7, 198.41.0.0/24, ::ffff:93.184.215.14/128',
        },
      },
    );
    assert.deepEqual(JSON.parse(result.stdout), [true, true, false, true, false]);
  });

  it('answers the network layer with checked addresses only', async () => {
    const policy = policyWith({
      'a.example': [PUBLIC, '2606:4700::1111'],
      'private.example': ['10.0.0.1'],
    });
    const lookup = (hostname, options) =>
      new Promise((resolve) => {
        policy.lookup(hostname, options, (error, ...result) => resolve(error ?? result));
      });

    assert.deepEqual(await lookup('a.example', { all: true }), [
      [
        { address: PUBLIC, family: 4 },
        { address: '2606:4700::1111', family: 6 },
      ],
    ]);
    assert.deepEqual(await lookup('a.example', {}), [PUBLIC, 4]);
    assert.equal((await lookup('private.example', { all: true })).code, 'DESTINATION_UNAVAILABLE');
  });
});

describe('DNS lookups', () => {
  // Two tiny local DNS servers: one never answers, the other always gives PUBLIC.
  const silent = dgram.createSocket('udp4');
  const working = dgram.createSocket('udp4');
  const address = (socket) => [`127.0.0.1:${socket.address().port}`];

  before(async () => {
    working.on('message', (query, client) => {
      const questionEnd = query.indexOf(0, 12) + 5;
      const wantsIPv4 = query.readUInt16BE(questionEnd - 4) === 1;
      const header = Buffer.from(query.subarray(0, 12));
      header.writeUInt16BE(0x8180, 2);
      header.writeUInt16BE(wantsIPv4 ? 1 : 0, 6);
      header.writeUInt16BE(0, 10);
      const answer = [0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 1, 0, 4, ...PUBLIC.split('.').map(Number)];
      working.send(
        Buffer.concat([
          header,
          query.subarray(12, questionEnd),
          Buffer.from(wantsIPv4 ? answer : []),
        ]),
        client.port,
        client.address,
      );
    });
    for (const socket of [silent, working]) {
      await new Promise((resolve) => socket.bind(0, '127.0.0.1', resolve));
    }
  });
  after(() => {
    silent.close();
    working.close();
  });

  it('gives up on time, and slow names do not hold up others', async () => {
    const started = performance.now();
    const slow = Array.from({ length: 12 }, (_, n) =>
      resolveHostname(`slow${n}.example`, { timeoutMs: 1500, servers: address(silent) }),
    );

    // The fast one must win the race, however busy the computer is.
    const fast = resolveHostname('a.example', { servers: address(working) });
    assert.deepEqual(await Promise.race([fast, ...slow]), [PUBLIC]);

    // All at once: in groups of four, for example, they would need 4.5 seconds.
    assert.deepEqual((await Promise.all(slow)).flat(), []);
    const time = performance.now() - started;
    assert.ok(time < 4000, `took ${time} ms`);
  });

  it('asks the operating system only if no DNS server can be reached', async () => {
    const closed = dgram.createSocket('udp4');
    await new Promise((resolve) => closed.bind(0, '127.0.0.1', resolve));
    const unreachable = address(closed);
    closed.close();

    const asked = [];
    const systemLookup = async (hostname) => {
      asked.push(hostname);
      return [{ address: '10.0.0.1', family: 4 }];
    };

    await resolveHostname('a.example', { servers: address(working), systemLookup });
    await resolveHostname('b.example', { servers: address(silent), systemLookup, timeoutMs: 200 });
    assert.deepEqual(asked, []);

    const options = { servers: unreachable, systemLookup };
    assert.deepEqual(await resolveHostname('c.example', options), ['10.0.0.1']);
    assert.deepEqual(asked, ['c.example']);

    // Its answers are checked like any others, and it has the same time limit.
    const policy = policyWith({}, { resolve: (name) => resolveHostname(name, options) });
    await assert.rejects(policy.check('https://c.example/'), unavailable);
    const stuck = { ...options, systemLookup: () => new Promise(() => {}), timeoutMs: 200 };
    assert.deepEqual(await resolveHostname('d.example', stuck), []);
  });

  it('never has more than 10 unfinished system lookups', async () => {
    const closed = dgram.createSocket('udp4');
    await new Promise((resolve) => closed.bind(0, '127.0.0.1', resolve));
    const servers = address(closed);
    closed.close();

    const finish = [];
    const systemLookup = () => new Promise((resolve) => finish.push(resolve));
    const options = { servers, systemLookup, timeoutMs: 100 };
    const before = resolveHostname('same.example', options);
    const same = resolveHostname('same.example', options);
    await Promise.all([before, same]);
    assert.equal(finish.length, 1, 'the same name is only looked up once at a time');

    for (let round = 0; round < 3; round += 1) {
      await Promise.all(
        Array.from({ length: 10 }, (_, n) => resolveHostname(`r${round}n${n}.example`, options)),
      );
    }
    // One place is still taken by the stuck lookup of the previous test.
    assert.equal(finish.length, 9);

    // A place becomes free when its lookup really ends.
    for (const resolve of finish) resolve([]);
    await resolveHostname('later.example', options);
    assert.equal(finish.length, 10);
    finish.at(-1)([]);
  });
});
