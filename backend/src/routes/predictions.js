import { Router } from 'express';
import Match from '../models/Match.js';
import Prediction from '../models/Prediction.js';
import { requireAuth } from '../middleware/auth.js';
import { runsBucket } from '../services/predictionScoring.js';

const router = Router();
const validBuckets = new Set(['under-100', '100-149', '150-199', '200-plus']);

async function leaderboard(matchId) {
  const rows = await Prediction.aggregate([
    { $match: { matchId, settled: true } },
    { $group: { _id: '$user', points: { $sum: '$points' }, predictions: { $sum: 1 }, correct: { $sum: { $cond: [{ $gt: ['$points', 0] }, 1, 0] } } } },
    { $sort: { points: -1, correct: -1, predictions: -1, _id: 1 } },
    { $limit: 10 },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
    { $unwind: '$user' },
    { $project: { _id: 0, userId: { $toString: '$_id' }, name: '$user.name', points: 1, predictions: 1, correct: 1 } }
  ]);
  return rows.map((row, index) => ({ rank: index + 1, ...row }));
}

router.use(requireAuth);

router.get('/:matchId', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.matchId).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const matchId = String(match._id);
    const prediction = await Prediction.findOne({ matchId, inningsNo: match.inningsNo, user: req.user._id }).lean();
    const recentResult = await Prediction.findOne({ matchId, user: req.user._id, settled: true }).sort({ inningsNo: -1 }).lean();
    res.json({
      innings: match.innings,
      inningsNo: match.inningsNo,
      battingTeam: match.battingTeam,
      predictionOpen: match.status === 'live' && match.legalBalls < 30,
      prediction: prediction ? { runsBucket: prediction.runsBucket, settled: prediction.settled, actualRuns: prediction.actualRuns, points: prediction.points } : null,
      recentResult: recentResult ? { inningsNo: recentResult.inningsNo, runsBucket: recentResult.runsBucket, actualRuns: recentResult.actualRuns, points: recentResult.points } : null,
      leaderboard: await leaderboard(matchId)
    });
  } catch (error) { next(error); }
});

router.post('/:matchId', async (req, res, next) => {
  try {
    const { inningsNo, runsBucket: bucket } = req.body;
    if (!Number.isSafeInteger(inningsNo) || inningsNo < 1 || !validBuckets.has(bucket)) {
      return res.status(400).json({ error: 'Choose a valid innings and score range' });
    }
    const match = await Match.findById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (match.legalBalls >= 30) return res.status(409).json({ error: 'Predictions close after 5 overs' });
    if (match.inningsNo !== inningsNo || match.status !== 'live') {
      return res.status(409).json({ error: 'This innings is no longer open for predictions' });
    }
    try {
      const prediction = await Prediction.create({ matchId: match.id, inningsNo, user: req.user._id, runsBucket: bucket });
      const latest = await Match.findById(match.id).lean();
      if (latest?.inningsNo !== inningsNo) {
        const completedRuns = latest?.previousInnings?.inningsNo === inningsNo ? latest.previousInnings.runs : match.runs;
        await Prediction.updateOne({ _id: prediction._id, settled: false }, { $set: { settled: true, actualRuns: completedRuns, points: runsBucket(completedRuns) === bucket ? 10 : 0 } });
      }
      const saved = await Prediction.findById(prediction._id).lean();
      return res.status(201).json({ prediction: { runsBucket: saved.runsBucket, settled: saved.settled, actualRuns: saved.actualRuns, points: saved.points } });
    } catch (error) {
      if (error?.code === 11000) return res.status(409).json({ error: 'You already predicted this innings' });
      throw error;
    }
  } catch (error) { next(error); }
});

export default router;
