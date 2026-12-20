import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Project, TestRun, TestSuite, WebhookEndpoint } from '../models/index.js';
import { createWithinLimit } from '../utils/createWithinLimit.js';
import { HttpError } from '../utils/httpError.js';
import { TargetError } from '../utils/safeUrl.js';
import { createSlots } from '../utils/slots.js';
import {
  inOwnedProject,
  requireChangeableProject,
  requireOwnedEndpoint,
  requireOwnedProject,
} from './access.service.js';
import { buildHeaders, sendRequest } from './delivery.service.js';
import { decrypt, encrypt, UnreadableValueError } from './encryption.service.js';

const MAX_ENDPOINTS_PER_PROJECT = 50;
// Slightly under 10 seconds, to leave time for the database queries.
const CONNECTION_TEST_LIMIT_MS = 9500;
const CREDENTIAL_FIELDS = '+encryptedUrl +headers +encryptedSecret';

// Limits for the whole server process.
const urlCheckSlots = createSlots({ limit: 10, perUser: 2 });
const connectionTestSlots = createSlots({ limit: 5, perUser: 2 });

function invalid(path, message) {
  return new HttpError(400, 'Validation failed', { details: [{ path, message }] });
}

// ---------- Encrypting and decrypting an endpoint's values

const urlContext = (endpointId, origin) => ({ endpointId, field: 'url', origin });
const secretContext = (endpointId, origin) => ({ endpointId, field: 'secret', origin });
const headerContext = (endpointId, origin, headerName) => ({
  endpointId,
  field: 'header',
  headerName,
  origin,
});

const encryptHeader = (endpointId, origin, { name, value }) => ({
  name,
  encryptedValue: encrypt(value, headerContext(endpointId, origin, name)),
});

function decryptUrl({ endpointId, origin, encryptedUrl }) {
  const url = decrypt(encryptedUrl, urlContext(endpointId, origin));
  if (new URL(url).origin !== origin) throw new UnreadableValueError();
  return url;
}

// Returns everything needed to send a request. Throws UnreadableValueError if
// any part cannot be read: a request without its signature must never be sent.
export function decryptTarget({ endpointId, origin, encryptedUrl, headers, encryptedSecret }) {
  return {
    url: decryptUrl({ endpointId, origin, encryptedUrl }),
    headers: headers.map(({ name, encryptedValue }) => ({
      name,
      value: decrypt(encryptedValue, headerContext(endpointId, origin, name)),
    })),
    secret: encryptedSecret
      ? decrypt(encryptedSecret, secretContext(endpointId, origin))
      : undefined,
  };
}

// ---------- Checks shared by create and update

async function checkUrl(userId, urlPolicy, text) {
  try {
    return await urlCheckSlots(userId, () => urlPolicy.check(text));
  } catch (error) {
    if (error instanceof TargetError) throw invalid('url', error.message);
    throw error;
  }
}

function checkSignatureHeader(signatureHeader, headers) {
  if (headers.some(({ name }) => name.toLowerCase() === signatureHeader.toLowerCase())) {
    throw invalid('headers', 'A custom header cannot have the same name as the signature header');
  }
}

// ---------- Operations

export async function listEndpoints(userId, projectId) {
  await requireOwnedProject(userId, projectId);
  return WebhookEndpoint.find({ project: projectId })
    .select(CREDENTIAL_FIELDS)
    .sort({ createdAt: -1 });
}

export async function createEndpoint(userId, projectId, body, urlPolicy) {
  await requireChangeableProject(userId, projectId);
  checkSignatureHeader(body.signatureHeader, body.headers);

  const { href, origin } = await checkUrl(userId, urlPolicy, body.url);
  // Chosen here because the encrypted values are tied to the ID.
  const _id = new mongoose.Types.ObjectId();

  const document = {
    _id,
    project: projectId,
    name: body.name,
    origin,
    encryptedUrl: encrypt(href, urlContext(_id, origin)),
    headers: body.headers.map((header) => encryptHeader(_id, origin, header)),
    ...(body.signingSecret && {
      encryptedSecret: encrypt(body.signingSecret, secretContext(_id, origin)),
    }),
    signatureHeader: body.signatureHeader,
    timeoutMs: body.timeoutMs,
    expectedStatus: body.expectedStatus,
    active: body.active,
    authorisationConfirmedAt: new Date(),
  };
  const endpoint = await createWithinLimit(WebhookEndpoint, document, {
    filter: { project: projectId },
    max: MAX_ENDPOINTS_PER_PROJECT,
    message: `A project can have at most ${MAX_ENDPOINTS_PER_PROJECT} endpoints`,
  });

  // The project may have been deleted while the URL was being checked.
  if (!(await Project.exists({ _id: projectId, deletingAt: null }))) {
    await WebhookEndpoint.deleteOne({ _id });
    throw new HttpError(409, 'Project is being deleted');
  }
  return endpoint;
}

// An unreadable stored URL counts as changed, so it can be replaced.
function isSameUrl(endpoint, href) {
  try {
    const { _id: endpointId, origin, encryptedUrl } = endpoint;
    return decryptUrl({ endpointId, origin, encryptedUrl }) === href;
  } catch {
    return false;
  }
}

async function findNewUrl(userId, endpoint, text, urlPolicy) {
  if (text === undefined) return null;
  // Normalised first, so adding the default port is not treated as a change.
  if (URL.canParse(text) && isSameUrl(endpoint, new URL(text).href)) return null;
  return checkUrl(userId, urlPolicy, text);
}

// The new list replaces the old one. A header without a value keeps its stored
// value, but never after a URL change: that would send it to a new destination.
function mergeHeaders(endpoint, newHeaders, origin, urlChanged) {
  return newHeaders.map((header, index) => {
    if (header.value !== undefined) return encryptHeader(endpoint._id, origin, header);

    const stored = endpoint.headers.find(
      ({ name }) => name.toLowerCase() === header.name.toLowerCase(),
    );
    if (urlChanged || !stored) throw invalid(`headers.${index}.value`, 'Enter a value');
    return { name: header.name, encryptedValue: stored.encryptedValue };
  });
}

const conflict = () =>
  new HttpError(409, 'This endpoint was changed in the meantime. Reload it and try again', {
    code: 'version_conflict',
  });

export async function updateEndpoint(userId, endpointId, body, urlPolicy) {
  const endpoint = await requireOwnedEndpoint(userId, endpointId);
  await requireChangeableProject(userId, endpoint.project);
  if (endpoint.version !== body.version) throw conflict();

  const set = {};
  const unset = {};
  for (const field of ['name', 'signatureHeader', 'timeoutMs', 'expectedStatus', 'active']) {
    if (body[field] !== undefined) set[field] = body[field];
  }

  const newUrl = await findNewUrl(userId, endpoint, body.url, urlPolicy);
  const origin = newUrl?.origin ?? endpoint.origin;

  if (newUrl) {
    if (!body.authorisationConfirmed) {
      throw invalid('authorisationConfirmed', 'Confirm that you are authorised to test this URL');
    }
    // The old credentials are removed by the same write that saves the new URL,
    // so there is never a moment when they are stored together.
    set.encryptedUrl = encrypt(newUrl.href, urlContext(endpoint._id, origin));
    set.origin = origin;
    set.authorisationConfirmedAt = new Date();
    set.headers = [];
    unset.encryptedSecret = 1;
    // Already true must stay true, so a second change cannot lift the block.
    set.credentialsRequired =
      endpoint.credentialsRequired ||
      Boolean(endpoint.encryptedSecret) ||
      endpoint.headers.length > 0;
  }

  if (body.headers !== undefined) {
    set.headers = mergeHeaders(endpoint, body.headers, origin, Boolean(newUrl));
  }
  if (body.signingSecret) {
    set.encryptedSecret = encrypt(body.signingSecret, secretContext(endpoint._id, origin));
    delete unset.encryptedSecret;
  } else if (body.signingSecret === null) {
    unset.encryptedSecret = 1;
  }
  // Answering both questions lifts the block, even if the answer is "none".
  if (body.headers !== undefined && body.signingSecret !== undefined) {
    set.credentialsRequired = false;
  }

  checkSignatureHeader(
    set.signatureHeader ?? endpoint.signatureHeader,
    set.headers ?? endpoint.headers,
  );

  // The version in the filter makes this safe: if anyone saved the endpoint
  // since it was read above, nothing matches and nothing is written.
  const updated = await WebhookEndpoint.findOneAndUpdate(
    { ...(await inOwnedProject(userId, endpointId)), version: body.version },
    { $set: set, $unset: unset, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true },
  ).select(CREDENTIAL_FIELDS);
  if (!updated) throw conflict();
  return updated;
}

export async function deleteEndpoint(userId, endpointId) {
  const endpoint = await requireOwnedEndpoint(userId, endpointId);

  if (await TestSuite.exists({ endpoint: endpoint._id })) {
    throw new HttpError(409, 'A test suite uses this endpoint. Deactivate it instead');
  }
  if (await TestRun.exists({ endpoint: endpoint._id, status: { $in: ['queued', 'running'] } })) {
    throw new HttpError(409, 'This endpoint has an unfinished test run');
  }
  await WebhookEndpoint.deleteOne(await inOwnedProject(userId, endpointId));
}

// Throws 409 if nothing may be sent to this endpoint.
export function requireUsableEndpoint(endpoint) {
  if (!endpoint.active) throw new HttpError(409, 'This endpoint is not active');
  if (endpoint.credentialsRequired) {
    throw new HttpError(
      409,
      'The URL changed. Enter the signing secret and headers again, or confirm that none are needed',
      { code: 'credentials_required' },
    );
  }
}

function readTarget(endpoint) {
  const { _id: endpointId, origin, encryptedUrl, headers, encryptedSecret } = endpoint;
  try {
    return decryptTarget({ endpointId, origin, encryptedUrl, headers, encryptedSecret });
  } catch {
    throw new HttpError(
      409,
      'The stored URL or credentials cannot be read. Enter the URL and credentials again',
      { code: 'credentials_unreadable' },
    );
  }
}

// Sends one signed ping and returns what happened. Nothing is stored, and the
// receiver's headers and body are not returned.
export async function testConnection(userId, endpoint, urlPolicy) {
  const started = Date.now();
  await requireChangeableProject(userId, endpoint.project);
  requireUsableEndpoint(endpoint);
  if (await TestRun.exists({ endpoint: endpoint._id, status: 'running' })) {
    throw new HttpError(409, 'A test is running on this endpoint. Try again when it has finished');
  }
  const { url, headers, secret } = readTarget(endpoint);

  const event = {
    id: randomUUID(),
    type: 'hookbench.ping',
    body: JSON.stringify({ type: 'hookbench.ping', createdAt: new Date().toISOString() }),
  };
  const { signatureHeader } = endpoint;
  const timeLeft = CONNECTION_TEST_LIMIT_MS - (Date.now() - started);

  return connectionTestSlots(userId, () =>
    sendRequest({
      url,
      urlPolicy,
      headers: buildHeaders({ event, headers, secret, signatureHeader }),
      body: event.body,
      timeoutMs: Math.max(1, Math.min(endpoint.timeoutMs, timeLeft)),
    }),
  );
}
