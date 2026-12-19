import mongoose from 'mongoose';
import { encryptedHeader } from './shared/encryptedHeader.js';

const { ObjectId } = mongoose.Schema.Types;

const webhookEndpointSchema = new mongoose.Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true, immutable: true },
    name: { type: String, required: true, trim: true },
    // The full URL may contain tokens, so it is encrypted. The origin (scheme,
    // host and port) stays readable: it is needed to decrypt the rest, to limit
    // requests per destination and to show where the endpoint points.
    encryptedUrl: { type: String, required: true, select: false },
    origin: { type: String, required: true },
    method: { type: String, enum: ['POST'], default: 'POST' },
    headers: { type: [encryptedHeader], select: false },
    encryptedSecret: { type: String, select: false },
    signatureHeader: { type: String, default: 'X-HookBench-Signature' },
    // True after a URL change cleared the stored credentials. Nothing is sent
    // until the user enters new ones or states that none are needed.
    credentialsRequired: { type: Boolean, default: false },
    timeoutMs: { type: Number, required: true, default: 5000 },
    expectedStatus: {
      min: { type: Number, default: 200 },
      max: { type: Number, default: 299 },
    },
    authorisationConfirmedAt: { type: Date, required: true },
    active: { type: Boolean, default: true },
    // Increased on every edit, and checked so two edits cannot be mixed.
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

webhookEndpointSchema.index({ project: 1, createdAt: -1 });

export const WebhookEndpoint = mongoose.model('WebhookEndpoint', webhookEndpointSchema);
