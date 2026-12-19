import mongoose from 'mongoose';
import { statusRange } from './statusRange.js';

export const SCENARIO_TYPES = [
  'valid',
  'invalid_signature',
  'missing_signature',
  'duplicate',
  'retry',
  'timeout',
  'out_of_order',
];

export const ASSERTION_TYPES = ['max_latency', 'header_equals', 'json_path_equals'];

// Fields named "type" must be written as { type: { type: String } }.
// Mongoose reads { type: String, ... } as "this whole object is a string".
export const scenarioSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  type: { type: String, enum: SCENARIO_TYPES, required: true },
  enabled: { type: Boolean, default: true },
  events: [
    {
      _id: false,
      eventType: { type: String, required: true },
      // The exact text to sign and send. Never store the parsed object:
      // that would reorder keys, round large numbers and drop empty objects.
      payloadJson: { type: String, required: true },
    },
  ],
  expectedStatuses: [statusRange],
  // Used by timeout scenarios only.
  expectedOutcome: { type: String, enum: ['response', 'timeout'] },
  timeoutMs: Number,
  maxAttempts: Number,
  retryDelaysMs: { type: [Number], default: undefined },
  duplicateCount: Number,
  sequenceOrder: { type: [Number], default: undefined },
  assertions: [
    {
      _id: false,
      type: { type: String, enum: ASSERTION_TYPES, required: true },
      path: String,
      expected: { type: String, required: true },
    },
  ],
});
