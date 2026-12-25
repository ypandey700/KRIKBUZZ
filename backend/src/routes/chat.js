import { Router } from 'express';
import mongoose from 'mongoose';
import ChatMessage from '../models/ChatMessage.js';
import Match from '../models/Match.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { publishChat } from '../services/liveUpdates.js';
import { isChatMessageBlocked } from '../services/chatModeration.js';

const router = Router();
router.use(requireAuth);

function presentMessage(message) {
  return {
    id: String(message._id),
    matchId: message.matchId,
    userId: String(message.user),
    userName: message.userName,
    text: message.text,
    createdAt: message.createdAt
  };
}

router.get('/:matchId', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.matchId).select('_id');
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const messages = await ChatMessage.find({ matchId: match.id }).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ messages: messages.reverse().map(presentMessage) });
  } catch (error) { next(error); }
});

router.post('/:matchId', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.matchId).select('_id');
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 500) return res.status(400).json({ error: 'Message must be between 1 and 500 characters' });
    const recentMessage = await ChatMessage.exists({ matchId: match.id, user: req.user._id, createdAt: { $gte: new Date(Date.now() - 1500) } });
    if (recentMessage) return res.status(429).json({ error: 'Wait a moment before sending another message' });
    if (await isChatMessageBlocked(text)) return res.status(422).json({ error: 'Message blocked by moderation' });
    const message = await ChatMessage.create({ matchId: match.id, user: req.user._id, userName: req.user.name, text });
    const publicMessage = presentMessage(message);
    publishChat(match.id, { type: 'chat', message: publicMessage });
    res.status(201).json({ message: publicMessage });
  } catch (error) { next(error); }
});

router.delete('/:matchId/:messageId', requireRole('admin'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.messageId)) return res.status(404).json({ error: 'Message not found' });
    const message = await ChatMessage.findOneAndDelete({ _id: req.params.messageId, matchId: req.params.matchId });
    if (!message) return res.status(404).json({ error: 'Message not found' });
    publishChat(req.params.matchId, { type: 'chat:delete', messageId: String(message._id) });
    res.json({ status: 'ok' });
  } catch (error) { next(error); }
});

export default router;
