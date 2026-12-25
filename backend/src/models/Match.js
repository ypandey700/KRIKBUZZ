import mongoose from 'mongoose';

const inningsSchema = new mongoose.Schema({
  innings: { type: Number, default: 1 },
  inningsNo: { type: Number, default: 1 },
  battingTeam: { type: String, default: 'India' },
  runs: { type: Number, default: 0 },
  wickets: { type: Number, default: 0 },
  legalBalls: { type: Number, default: 0 }
}, { _id: false });

const matchSchema = new mongoose.Schema({
  _id: { type: String, default: 'demo' },
  homeTeam: { type: String, required: true },
  awayTeam: { type: String, required: true },
  battingTeam: { type: String, required: true },
  bowlingTeam: { type: String, required: true },
  innings: { type: Number, default: 1 },
  inningsNo: { type: Number, default: 1 },
  lastStartedOverNo: { type: Number, default: 0, min: 0, max: 20 },
  sequence: { type: Number, default: 0 },
  runs: { type: Number, default: 0 },
  wickets: { type: Number, default: 0 },
  legalBalls: { type: Number, default: 0 },
  status: { type: String, enum: ['live'], default: 'live' },
  previousInnings: { type: inningsSchema, default: null }
}, { timestamps: true, versionKey: false });

export default mongoose.model('Match', matchSchema);
