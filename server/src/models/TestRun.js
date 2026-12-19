import mongoose from 'mongoose';
import { encryptedHeader } from './shared/encryptedHeader.js';
import { scenarioSchema } from './shared/scenario.js';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

export const RUN_STATUSES = ['queued', 'running', 'passed', 'failed', 'inconclusive', 'cancelled'];

// caseResultId is chosen when the run is created, so delivery attempts can
// refer to a case before its result has been saved.
const scenarioSnapshotSchema = scenarioSchema
  .clone()
  .add({ caseResultId: { type: ObjectId, required: true } });

const endpointSnapshotSchema = new Schema(
  {
    name: String,
    // Without the path and query string, which may contain tokens.
    origin: String,
    method: String,
    signatureHeader: String,
  },
  { _id: false },
);

// Needed to execute the run, never shown, and removed when the run ends.
const executionSchema = new Schema(
  { encryptedUrl: String, headers: [encryptedHeader], encryptedSecret: String },
  { _id: false },
);

const retryOfSchema = new Schema(
  {
    run: { type: ObjectId, ref: 'TestRun' },
    caseResult: { type: ObjectId, ref: 'TestCaseResult' },
  },
  { _id: false },
);

const testRunSchema = new Schema(
  {
    project: { type: ObjectId, ref: 'Project', required: true, immutable: true },
    suite: { type: ObjectId, ref: 'TestSuite', required: true, immutable: true },
    endpoint: { type: ObjectId, ref: 'WebhookEndpoint', required: true, immutable: true },
    triggeredBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
    suiteName: { type: String, immutable: true },
    suiteVersion: { type: Number, required: true, immutable: true },
    // immutable does not stop nested updates or $push. Reports are protected by
    // updating a run only while its status is queued or running.
    endpointSnapshot: { type: endpointSnapshotSchema, immutable: true },
    scenarios: { type: [scenarioSnapshotSchema], immutable: true },
    retryOf: { type: retryOfSchema, immutable: true },
    execution: { type: executionSchema, select: false },
    status: { type: String, enum: RUN_STATUSES, default: 'queued', required: true },
    failureReason: String,
    summary: {
      total: { type: Number, default: 0 },
      passed: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      inconclusive: { type: Number, default: 0 },
    },
    claimToken: { type: String, select: false },
    leaseExpiresAt: Date,
    startedAt: Date,
    completedAt: Date,
  },
  { timestamps: true },
);

testRunSchema.index({ project: 1, createdAt: -1 });
testRunSchema.index({ endpoint: 1, createdAt: -1 });
testRunSchema.index({ status: 1, createdAt: 1 });
// The database itself guarantees at most one running run per endpoint.
testRunSchema.index(
  { endpoint: 1 },
  {
    name: 'one_running_run_per_endpoint',
    unique: true,
    partialFilterExpression: { status: 'running' },
  },
);

export const TestRun = mongoose.model('TestRun', testRunSchema);
