import mongoose from 'mongoose';

const aiCommentarySchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  inningsNo: { type: Number, required: true, min: 1 },
  seq: { type: Number, required: true, min: 1 },
  text: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'ready'], default: 'pending' },
  provider: { type: String, enum: ['Gemini', 'Groq'] },
  model: { type: String, required: true }
}, { timestamps: true, versionKey: false });

aiCommentarySchema.index({ matchId: 1, seq: 1 }, { unique: true });
aiCommentarySchema.index({ matchId: 1, createdAt: -1 });

export default mongoose.model('AiCommentary', aiCommentarySchema);
