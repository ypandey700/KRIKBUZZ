import { Router } from 'express';
import Match from '../models/Match.js';
import Ball from '../models/Ball.js';

const router = Router();

function presentMatch(match) {
  const overs = `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`;
  const runRate = match.legalBalls ? Number((match.runs * 6 / match.legalBalls).toFixed(2)) : 0;
  return {
    id: match.id,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    innings: match.innings,
    inningsNo: match.inningsNo,
    sequence: match.sequence,
    score: { runs: match.runs, wickets: match.wickets, legalBalls: match.legalBalls, overs, runRate },
    previousInnings: match.previousInnings,
    status: match.status
  };
}

router.get('/', async (_req, res, next) => {
  try {
    const matches = await Match.find().sort({ updatedAt: -1 });
    res.json({ matches: matches.map(presentMatch) });
  } catch (error) { next(error); }
});

router.get('/:id/balls', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id).select('_id');
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const sinceRaw = req.query.since ?? '0';
    const since = Number(sinceRaw);
    if (!Number.isSafeInteger(since) || since < 0) return res.status(400).json({ error: 'since must be a non-negative integer' });
    const balls = await Ball.find({ matchId: match.id, seq: { $gt: since } }).sort({ seq: 1 }).lean();
    res.json({ balls: balls.map(({ _id, matchId, ...ball }) => ball) });
  } catch (error) { next(error); }
});

export default router;
