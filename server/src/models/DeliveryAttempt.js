import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const redactedHeader = { _id: false, name: String, value: String };

// One HTTP request. Inserted once, never updated.
const deliveryAttemptSchema = new mongoose.Schema(
  {
    run: { type: ObjectId, ref: 'TestRun', required: true, immutable: true },
    caseResult: { type: ObjectId, ref: 'TestCaseResult', required: true, immutable: true },
    // deliveryIndex tells duplicates and ordered events apart;
    // attemptNumber counts the retries of one delivery.
    deliveryIndex: { type: Number, required: true },
    attemptNumber: { type: Number, required: true },
    eventId: { type: String, required: true },
    deliveryId: { type: String, required: true },
    eventType: String,
    sequence: Number,
    requestMethod: String,
    requestUrlHost: String,
    requestHeadersRedacted: [redactedHeader],
    requestBodyPreview: String,
    responseStatus: Number,
    responseHeadersRedacted: [redactedHeader],
    responseBodyPreview: String,
    responseBodyTruncated: Boolean,
    latencyMs: Number,
    outcome: {
      type: String,
      // A blocked address is a network_error, like a name that does not exist.
      enum: ['response', 'timeout', 'network_error', 'aborted'],
      required: true,
    },
    errorCode: String,
    sentAt: Date,
  },
  { timestamps: true },
);

deliveryAttemptSchema.index(
  { caseResult: 1, deliveryIndex: 1, attemptNumber: 1 },
  { unique: true },
);
deliveryAttemptSchema.index({ run: 1 });

export const DeliveryAttempt = mongoose.model('DeliveryAttempt', deliveryAttemptSchema);
