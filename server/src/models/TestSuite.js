import mongoose from 'mongoose';
import { scenarioSchema } from './shared/scenario.js';

const { ObjectId } = mongoose.Schema.Types;

const testSuiteSchema = new mongoose.Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true, immutable: true },
    endpoint: { type: ObjectId, ref: 'WebhookEndpoint', required: true },
    name: { type: String, required: true, trim: true },
    // Increased on every edit, and checked so two edits cannot overwrite each other.
    version: { type: Number, default: 1 },
    scenarios: [scenarioSchema],
  },
  { timestamps: true },
);

testSuiteSchema.index({ project: 1, updatedAt: -1 });
testSuiteSchema.index({ endpoint: 1 });

export const TestSuite = mongoose.model('TestSuite', testSuiteSchema);
