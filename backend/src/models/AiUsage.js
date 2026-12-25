import mongoose from 'mongoose';

const aiUsageSchema = new mongoose.Schema({
  kind: { type: String, enum: ['automatic-commentary'], required: true }
}, { timestamps: true, versionKey: false });

aiUsageSchema.index({ kind: 1, createdAt: 1 });
aiUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 172800 });

export default mongoose.model('AiUsage', aiUsageSchema);
