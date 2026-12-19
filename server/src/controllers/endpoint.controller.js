import * as endpointService from '../services/endpoint.service.js';
import { presentEndpoint } from '../utils/present.js';

export function createEndpointController({ urlPolicy }) {
  return {
    async list(req, res) {
      const { projectId } = req.validated.params;
      const endpoints = await endpointService.listEndpoints(req.user.id, projectId);
      res.json({ endpoints: endpoints.map(presentEndpoint) });
    },

    async create(req, res) {
      const { params, body } = req.validated;
      const endpoint = await endpointService.createEndpoint(
        req.user.id,
        params.projectId,
        body,
        urlPolicy,
      );
      res.status(201).json({ endpoint: presentEndpoint(endpoint) });
    },

    get(req, res) {
      res.json({ endpoint: presentEndpoint(req.endpoint) });
    },

    async update(req, res) {
      const { params, body } = req.validated;
      const endpoint = await endpointService.updateEndpoint(
        req.user.id,
        params.endpointId,
        body,
        urlPolicy,
      );
      res.json({ endpoint: presentEndpoint(endpoint) });
    },

    async remove(req, res) {
      await endpointService.deleteEndpoint(req.user.id, req.validated.params.endpointId);
      res.status(204).end();
    },

    // Reports what happened, not "passed" or "failed": this is not a test run.
    async testConnection(req, res) {
      const { outcome, status, latencyMs, errorCode } = await endpointService.testConnection(
        req.user.id,
        req.endpoint,
        urlPolicy,
      );
      res.json({ result: { outcome, status, latencyMs, errorCode } });
    },
  };
}
