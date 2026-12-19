import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// The only model that stores an owner. Everything else belongs to a project.
const projectSchema = new mongoose.Schema(
  {
    owner: { type: ObjectId, ref: 'User', required: true, immutable: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    // Set while the project and its records are being deleted.
    deletingAt: { type: Date, default: null },
  },
  { timestamps: true },
);

projectSchema.index({ owner: 1, createdAt: -1 });

export const Project = mongoose.model('Project', projectSchema);
