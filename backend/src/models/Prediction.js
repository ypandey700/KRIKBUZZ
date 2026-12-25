import mongoose from 'mongoose';

const predictionSchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  inningsNo: { type: Number, required: true, min: 1 },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  runsBucket: { type: String, enum: ['under-100', '100-149', '150-199', '200-plus'], required: true },
  settled: { type: Boolean, default: false },
  actualRuns: { type: Number, min: 0 },
  points: { type: Number, default: 0, min: 0 }
}, { timestamps: true, versionKey: false });

predictionSchema.index({ matchId: 1, inningsNo: 1, user: 1 }, { unique: true });

export default mongoose.model('Prediction', predictionSchema);
