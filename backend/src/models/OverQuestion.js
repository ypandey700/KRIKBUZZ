import mongoose from 'mongoose';

const overQuestionSchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  innings: { type: Number, required: true, min: 1 },
  inningsNo: { type: Number, required: true, min: 1 },
  overNo: { type: Number, required: true, min: 1, max: 20 },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  questionType: { type: String, enum: ['runs', 'wicket', 'six'], required: true },
  status: { type: String, enum: ['open', 'locked', 'result', 'skipped'], default: 'open', required: true },
  active: { type: Boolean, default: true, required: true },
  skipRequested: { type: Boolean, default: false },
  runsBucket: { type: String, enum: ['0-5', '6-10', '11-15', '16-plus'] },
  willOccur: { type: Boolean },
  actualRuns: { type: Number, min: 0 },
  occurred: { type: Boolean },
  missed: { type: Boolean, default: false },
  settled: { type: Boolean, default: false },
  points: { type: Number, default: 0, min: 0 },
  resultUntil: { type: Date },
  settledAt: { type: Date }
}, { timestamps: true, versionKey: false });

overQuestionSchema.index({ matchId: 1, inningsNo: 1, overNo: 1, user: 1 }, { unique: true });
overQuestionSchema.index({ matchId: 1, user: 1 }, { unique: true, partialFilterExpression: { active: true } });

export default mongoose.model('OverQuestion', overQuestionSchema);
