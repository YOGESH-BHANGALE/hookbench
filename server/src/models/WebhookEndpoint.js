import mongoose from 'mongoose';
import { encryptedHeader } from './shared/encryptedHeader.js';

const { ObjectId } = mongoose.Schema.Types;

const webhookEndpointSchema = new mongoose.Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true, immutable: true },
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true },
    method: { type: String, enum: ['POST'], default: 'POST' },
    headers: { type: [encryptedHeader], select: false },
    encryptedSecret: { type: String, select: false },
    signatureHeader: { type: String, default: 'X-HookBench-Signature' },
    // True after the URL's origin changed and stored credentials were cleared.
    credentialsRequired: { type: Boolean, default: false },
    timeoutMs: { type: Number, required: true, default: 5000 },
    expectedStatus: {
      min: { type: Number, default: 200 },
      max: { type: Number, default: 299 },
    },
    authorisationConfirmedAt: { type: Date, required: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

webhookEndpointSchema.index({ project: 1, createdAt: -1 });

export const WebhookEndpoint = mongoose.model('WebhookEndpoint', webhookEndpointSchema);
