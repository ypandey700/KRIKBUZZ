import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, required: true, trim: true, maxlength: 80 },
  text: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 }
}, { timestamps: true, versionKey: false });

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

export default mongoose.model('ChatMessage', chatMessageSchema);
