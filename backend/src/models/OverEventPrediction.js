import mongoose from 'mongoose';

const overEventPredictionSchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  inningsNo: { type: Number, required: true, min: 1 },
  overNo: { type: Number, required: true, min: 1, max: 20 },
  eventType: { type: String, enum: ['wicket', 'six'], required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  willOccur: { type: Boolean, required: true },
  settled: { type: Boolean, default: false },
  occurred: { type: Boolean },
  points: { type: Number, default: 0, min: 0 }
}, { timestamps: true, versionKey: false });

overEventPredictionSchema.index({ matchId: 1, inningsNo: 1, overNo: 1, eventType: 1, user: 1 }, { unique: true });

export default mongoose.model('OverEventPrediction', overEventPredictionSchema);
