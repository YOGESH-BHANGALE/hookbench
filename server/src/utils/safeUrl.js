import { lookup as lookupWithSystem, Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import os from 'node:os';
import ipaddr from 'ipaddr.js';
import { env } from '../config/env.js';

const MAX_URL_LENGTH = 2048;
const DNS_TIMEOUT_MS = 3000;
const MAX_SYSTEM_LOOKUPS = 10;
const PUBLIC_IPV6 = ipaddr.IPv6.parseCIDR('2000::/3');
// Azure's internal platform address. It looks like an ordinary public address.
const ALWAYS_BLOCKED = [ipaddr.parseCIDR('168.63.129.16/32')];

// Private, blocked and nonexistent destinations all get this one message and
// code, so HookBench cannot be used to find out which internal names exist.
export class TargetError extends Error {
  constructor(
    message = "This URL can't be used. Check that it is a public HTTPS address.",
    code = 'DESTINATION_UNAVAILABLE',
  ) {
    super(message);
    this.name = 'TargetError';
    this.code = code;
  }
}

const invalidUrl = (message) => new TargetError(message, 'INVALID_URL');

// Lookups by the operating system that have not finished yet, by hostname. They
// keep running after a timeout, so they are counted until they really end.
const systemLookups = new Map();

async function askSystem(hostname, systemLookup) {
  if (!systemLookups.has(hostname)) {
    if (systemLookups.size >= MAX_SYSTEM_LOOKUPS) return [];
    const lookup = systemLookup(hostname, { all: true })
      .catch(() => [])
      .finally(() => systemLookups.delete(hostname));
    systemLookups.set(hostname, lookup);
  }
  const found = await systemLookups.get(hostname);
  return found.map(({ address }) => address);
}

// Returns a list of IP addresses, or an empty list. The operating system's own
// lookup is only a fallback, because it cannot be cancelled and shares a small
// thread pool: a few names that never answer could hold up everything else.
export async function resolveHostname(
  hostname,
  { timeoutMs = DNS_TIMEOUT_MS, servers, systemLookup = lookupWithSystem } = {},
) {
  const resolver = new Resolver({ timeout: 1000, tries: 2 });
  if (servers) resolver.setServers(servers);

  let timer;
  const timeUp = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolver.cancel();
      resolve([]);
    }, timeoutMs);
  });

  async function query() {
    const answers = await Promise.allSettled([
      resolver.resolve4(hostname),
      resolver.resolve6(hostname),
    ]);
    // No DNS server could be reached. Some Node versions fail to read the DNS
    // settings on Windows and then ask this computer, which does not answer.
    if (answers.every(({ reason }) => reason?.code === 'ECONNREFUSED')) {
      return askSystem(hostname, systemLookup);
    }
    return answers.flatMap((answer) => answer.value ?? []);
  }

  try {
    return await Promise.race([query(), timeUp]);
  } finally {
    clearTimeout(timer);
  }
}

function getOwnAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .map(({ address }) => address);
}

function inRange(address, [network, prefixLength]) {
  return address.kind() === network.kind() && address.match(network, prefixLength);
}

// Decides where HookBench may send requests. Everything it depends on is a
// parameter, so tests need no internet access and no global settings.
export function createUrlPolicy({
  allowedOrigin = env.DEV_ALLOWED_TARGET_ORIGIN,
  blockedRanges = env.BLOCKED_TARGET_RANGES,
  resolve = resolveHostname,
  ownAddresses = getOwnAddresses,
} = {}) {
  function isPublicAddress(text) {
    if (!ipaddr.isValid(text)) return false;
    // process() turns an IPv4 address written as IPv6 back into IPv4.
    const address = ipaddr.process(text);

    if (address.range() !== 'unicast') return false;
    // Also rejects old IPv6 forms such as ::7f00:1, which means 127.0.0.1.
    if (address.kind() === 'ipv6' && !address.match(PUBLIC_IPV6)) return false;
    if ([...ALWAYS_BLOCKED, ...blockedRanges].some((range) => inRange(address, range))) return false;

    return !ownAddresses().some(
      (own) => ipaddr.isValid(own) && ipaddr.process(own).toString() === address.toString(),
    );
  }

  // Checks everything that can be checked without DNS and returns a URL object.
  // new URL() also normalises disguises, such as http://2130706433 for 127.0.0.1.
  function parse(text) {
    if (!URL.canParse(text)) throw invalidUrl('Enter a complete URL, starting with https://');

    const url = new URL(text);
    // Measured after parsing, because encoding can make the URL longer.
    if (url.href.length > MAX_URL_LENGTH) {
      throw invalidUrl(`The URL can be at most ${MAX_URL_LENGTH} characters`);
    }
    if (url.username || url.password) {
      throw invalidUrl('The URL must not contain a username or password');
    }
    if (text.includes('#')) throw invalidUrl('The URL must not contain a # fragment');

    if (allowedOrigin && url.origin === allowedOrigin) return url;

    if (url.protocol !== 'https:') throw invalidUrl('The URL must start with https://');
    if (url.hostname.endsWith('.')) throw new TargetError();

    const address = url.hostname.replace(/^\[|\]$/g, '');
    if (ipaddr.isValid(address) && !isPublicAddress(address)) throw new TargetError();
    return url;
  }

  // One private address among several is enough to refuse the name.
  async function resolvePublic(hostname) {
    const addresses = await resolve(hostname).catch(() => []);
    if (addresses.length === 0 || !addresses.every(isPublicAddress)) throw new TargetError();
    return addresses;
  }

  // Used when an endpoint is saved, to report a mistake early. It does not make
  // later requests safe, because DNS can change; lookup() below does that.
  async function check(text) {
    const url = parse(text);
    const isAddress = ipaddr.isValid(url.hostname.replace(/^\[|\]$/g, ''));
    if (!isAddress) await resolvePublic(url.hostname);
    return url;
  }

  // Called by the network layer while connecting. The socket can only use the
  // addresses returned here, so nothing can change between check and use. It is
  // not called for a URL with an IP address, which parse() has already checked.
  function lookup(hostname, options, callback) {
    resolvePublic(hostname).then(
      (addresses) => {
        const list = addresses.map((address) => ({ address, family: isIP(address) }));
        if (options.all) callback(null, list);
        else callback(null, list[0].address, list[0].family);
      },
      (error) => callback(error),
    );
  }

  return { parse, check, lookup };
}
