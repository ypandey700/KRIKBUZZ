import mongoose from 'mongoose';

const overPredictionSchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  inningsNo: { type: Number, required: true, min: 1 },
  overNo: { type: Number, required: true, min: 1, max: 20 },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  runsBucket: { type: String, enum: ['0-5', '6-10', '11-15', '16-plus'], required: true },
  settled: { type: Boolean, default: false },
  actualRuns: { type: Number, min: 0 },
  points: { type: Number, default: 0, min: 0 }
}, { timestamps: true, versionKey: false });

overPredictionSchema.index({ matchId: 1, inningsNo: 1, overNo: 1, user: 1 }, { unique: true });

export default mongoose.model('OverPrediction', overPredictionSchema);
