import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  seq: { type: Number, required: true },
  innings: { type: Number, required: true },
  inningsNo: { type: Number, min: 1 },
  over: { type: Number, required: true },
  ballInOver: { type: Number, required: true },
  legal: { type: Boolean, required: true },
  batterRuns: { type: Number, required: true, min: 0 },
  extras: { type: Number, default: 0, min: 0 },
  totalRuns: { type: Number, required: true, min: 0 },
  wicket: { type: Boolean, default: false },
  kind: { type: String, required: true },
  text: { type: String, required: true }
}, { timestamps: true, versionKey: false });

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export default mongoose.model('Ball', ballSchema);
