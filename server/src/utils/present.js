// Shown in place of a stored value. It is never accepted as input.
export const MASK = '••••••';

// Every response lists its fields here, so a new model field (such as a
// password hash or a secret) is never sent to the client by accident.

export function presentUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

export function presentProject(project) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

// The URL's path is always hidden, because some providers put tokens in it.
export function presentEndpoint(endpoint) {
  return {
    id: endpoint.id,
    projectId: String(endpoint.project),
    name: endpoint.name,
    url: `${endpoint.origin}/${MASK}`,
    method: endpoint.method,
    headers: endpoint.headers.map(({ name }) => ({ name, value: MASK })),
    hasSecret: Boolean(endpoint.encryptedSecret),
    signatureHeader: endpoint.signatureHeader,
    credentialsRequired: endpoint.credentialsRequired,
    timeoutMs: endpoint.timeoutMs,
    expectedStatus: { min: endpoint.expectedStatus.min, max: endpoint.expectedStatus.max },
    active: endpoint.active,
    authorisationConfirmedAt: endpoint.authorisationConfirmedAt,
    version: endpoint.version,
    createdAt: endpoint.createdAt,
    updatedAt: endpoint.updatedAt,
  };
}
