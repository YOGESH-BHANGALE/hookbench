import mongoose from 'mongoose';
import { SCENARIO_TYPES } from './shared/scenario.js';

const { ObjectId } = mongoose.Schema.Types;

// The verdict on one scenario. Inserted once when the case ends, never updated.
const testCaseResultSchema = new mongoose.Schema(
  {
    run: { type: ObjectId, ref: 'TestRun', required: true, immutable: true },
    scenarioId: { type: ObjectId, required: true },
    position: { type: Number, required: true },
    scenarioName: { type: String, required: true },
    scenarioType: { type: String, enum: SCENARIO_TYPES, required: true },
    status: { type: String, enum: ['passed', 'failed', 'inconclusive'], required: true },
    reason: String,
    assertionResults: [
      { _id: false, name: String, passed: Boolean, expected: String, actual: String },
    ],
    attemptCount: { type: Number, default: 0 },
    totalDurationMs: Number,
    startedAt: Date,
    completedAt: Date,
  },
  { timestamps: true },
);

testCaseResultSchema.index({ run: 1, position: 1 }, { unique: true });

export const TestCaseResult = mongoose.model('TestCaseResult', testCaseResultSchema);
