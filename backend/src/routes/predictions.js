import { Router } from 'express';
import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import Prediction from '../models/Prediction.js';
import OverPrediction from '../models/OverPrediction.js';
import OverEventPrediction from '../models/OverEventPrediction.js';
import OverQuestion from '../models/OverQuestion.js';
import { requireAuth } from '../middleware/auth.js';
import { nextPredictionOverNo, overRunsBucket, scoreOverBucket } from '../services/predictionScoring.js';

const router = Router();
const validOverBuckets = new Set(['0-5', '6-10', '11+']);
const validQuestionId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);

async function leaderboardRows(model, matchId) {
  return model.aggregate([
    { $match: { matchId, settled: true } },
    { $group: { _id: '$user', points: { $sum: '$points' }, predictions: { $sum: 1 }, correct: { $sum: { $cond: [{ $gt: ['$points', 0] }, 1, 0] } } } },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
    { $unwind: '$user' },
    { $project: { _id: 0, userId: { $toString: '$_id' }, name: '$user.name', points: 1, predictions: 1, correct: 1 } }
  ]);
}

async function leaderboard(matchId) {
  const [inningsRows, overRows, overEventRows, questionRows] = await Promise.all([
    leaderboardRows(Prediction, matchId),
    leaderboardRows(OverPrediction, matchId),
    leaderboardRows(OverEventPrediction, matchId),
    leaderboardRows(OverQuestion, matchId)
  ]);
  const combined = new Map();
  for (const row of [...inningsRows, ...overRows, ...overEventRows, ...questionRows]) {
    const current = combined.get(row.userId) || { userId: row.userId, name: row.name, points: 0, predictions: 0, correct: 0 };
    current.points += row.points;
    current.predictions += row.predictions;
    current.correct += row.correct;
    combined.set(row.userId, current);
  }
  return [...combined.values()]
    .sort((left, right) => right.points - left.points || right.correct - left.correct || right.predictions - left.predictions || left.userId.localeCompare(right.userId))
    .slice(0, 10)
    .map((row, index) => ({ rank: index + 1, ...row }));
}

async function nextOpenOverNo(match) {
  const targetOverNo = nextPredictionOverNo(match.legalBalls);
  if (targetOverNo > 20) return targetOverNo;
  if (match.lastStartedOverNo >= targetOverNo) return targetOverNo + 1;
  const started = await Ball.exists({
    matchId: String(match._id),
    inningsNo: match.inningsNo,
    over: targetOverNo - 1
  });
  return started ? targetOverNo + 1 : targetOverNo;
}

function serializeOverQuestion(question) {
  if (!question) return null;
  return {
    id: String(question._id),
    innings: question.innings,
    inningsNo: question.inningsNo,
    overNo: question.overNo,
    questionType: question.questionType,
    status: question.status,
    skipRequested: question.skipRequested,
    runsBucket: question.runsBucket,
    willOccur: question.willOccur,
    actualRuns: question.actualRuns,
    occurred: question.occurred,
    missed: question.missed,
    points: question.points,
    resultUntil: question.resultUntil
  };
}

async function questionOverStarted(match, question) {
  if (match.inningsNo !== question.inningsNo) return true;
  if (match.lastStartedOverNo >= question.overNo) return true;
  return Boolean(await Ball.exists({
    matchId: String(match._id),
    inningsNo: question.inningsNo,
    over: question.overNo - 1
  }));
}

async function questionOverSummary(matchId, inningsNo, overNo) {
  const [summary] = await Ball.aggregate([
    { $match: { matchId, inningsNo, over: overNo - 1 } },
    { $group: {
      _id: null,
      deliveries: { $sum: 1 },
      runs: { $sum: '$totalRuns' },
      hasWicket: { $max: { $cond: ['$wicket', 1, 0] } },
      hasSix: { $max: { $cond: [{ $eq: ['$kind', 'six'] }, 1, 0] } }
    } }
  ]);
  return summary || { deliveries: 0, runs: 0, hasWicket: 0, hasSix: 0 };
}

async function settleLockedQuestion(matchId, question, summary) {
  const hasDelivery = summary.deliveries > 0;
  const occurred = question.questionType === 'wicket' ? Boolean(summary.hasWicket)
    : question.questionType === 'six' ? Boolean(summary.hasSix)
      : undefined;
  const points = hasDelivery && (question.questionType === 'runs'
    ? scoreOverBucket(question.runsBucket, overRunsBucket(summary.runs))
    : occurred === question.willOccur);
  return OverQuestion.findOneAndUpdate(
    { _id: question._id, matchId, active: true, status: 'locked' },
    { $set: {
      status: 'result', settled: true, missed: !hasDelivery,
      actualRuns: hasDelivery ? summary.runs : undefined,
      occurred: hasDelivery ? occurred : undefined,
      points: question.questionType === 'runs' ? points || 0 : points ? 10 : 0,
      resultUntil: new Date(Date.now() + 3000),
      settledAt: new Date()
    } },
    { new: true }
  ).lean();
}

function nextQuestionType(previousType) {
  return previousType === 'runs' ? 'wicket' : previousType === 'wicket' ? 'six' : 'runs';
}

async function currentOverQuestion(match, userId) {
  const matchId = String(match._id);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const liveMatch = await Match.findById(matchId).lean();
    if (!liveMatch) return null;
    let question = await OverQuestion.findOne({ matchId, user: userId, active: true }).lean();
    if (question?.status === 'result') {
      if (question.resultUntil && new Date(question.resultUntil).getTime() > Date.now()) return question;
      await OverQuestion.updateOne({ _id: question._id, active: true, status: 'result' }, { $set: { active: false } });
      continue;
    }
    if (question?.status === 'locked') {
      const overFinished = liveMatch.inningsNo !== question.inningsNo
        || (liveMatch.inningsNo === question.inningsNo && (liveMatch.legalBalls >= question.overNo * 6 || liveMatch.wickets >= 10 || liveMatch.status !== 'live'));
      if (overFinished) {
        const summary = await questionOverSummary(matchId, question.inningsNo, question.overNo);
        question = await settleLockedQuestion(matchId, question, summary);
        if (question) return question;
        continue;
      }
      return question;
    }
    if (question?.status === 'open') {
      const targetStarted = await questionOverStarted(liveMatch, question);
      const matchEnded = liveMatch.status !== 'live' || liveMatch.wickets >= 10 || liveMatch.legalBalls >= 120 || liveMatch.inningsNo !== question.inningsNo;
      if (targetStarted || matchEnded) {
        await OverQuestion.updateOne({ _id: question._id, active: true, status: 'open' }, { $set: { active: false, status: 'skipped' } });
        continue;
      }
      return question;
    }
    if (question) {
      await OverQuestion.updateOne({ _id: question._id, active: true }, { $set: { active: false } });
      continue;
    }

    if (liveMatch.status !== 'live' || liveMatch.wickets >= 10 || liveMatch.legalBalls >= 120) return null;
    const overNo = await nextOpenOverNo(liveMatch);
    if (overNo > 20) return null;
    const previous = await OverQuestion.findOne({ matchId, user: userId }).sort({ createdAt: -1, _id: -1 }).lean();
    try {
      question = await OverQuestion.create({
        matchId, innings: liveMatch.innings, inningsNo: liveMatch.inningsNo, overNo, user: userId,
        questionType: nextQuestionType(previous?.questionType)
      });
      return question.toObject();
    } catch (error) {
      if (error?.code !== 11000) throw error;
      question = await OverQuestion.findOne({ matchId, user: userId, active: true }).lean();
      if (question) return question;
    }
  }
  return null;
}

router.use(requireAuth);

router.get('/:matchId', async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.matchId).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const matchId = String(match._id);
    const overQuestion = await currentOverQuestion(match, req.user._id);
    res.json({
      innings: match.innings,
      inningsNo: match.inningsNo,
      battingTeam: match.battingTeam,
      overQuestion: serializeOverQuestion(overQuestion),
      leaderboard: await leaderboard(matchId)
    });
  } catch (error) { next(error); }
});

router.post('/:matchId/over-question/skip', async (req, res, next) => {
  try {
    const { questionId } = req.body;
    if (!validQuestionId(questionId)) return res.status(400).json({ error: 'Question not found' });
    const match = await Match.findById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const question = await OverQuestion.findOne({ _id: questionId, matchId: match.id, user: req.user._id, active: true });
    if (!question || question.status !== 'open') return res.status(409).json({ error: 'This question is no longer open' });
    if (await questionOverStarted(match, question)) {
      const nextQuestion = await currentOverQuestion(match, req.user._id);
      return res.json({ question: serializeOverQuestion(nextQuestion) });
    }
    const saved = await OverQuestion.findOneAndUpdate(
      { _id: question._id, active: true, status: 'open' },
      { $set: { skipRequested: true } },
      { new: true }
    ).lean();
    if (saved) return res.json({ question: serializeOverQuestion(saved) });
    const latestMatch = await Match.findById(match.id).lean();
    const latestQuestion = latestMatch ? await currentOverQuestion(latestMatch, req.user._id) : null;
    return res.json({ question: serializeOverQuestion(latestQuestion) });
  } catch (error) { next(error); }
});

router.post('/:matchId/over-question', async (req, res, next) => {
  try {
    const { questionId, runsBucket: bucket, willOccur } = req.body;
    if (!validQuestionId(questionId)) return res.status(400).json({ error: 'Question not found' });
    const match = await Match.findById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const question = await OverQuestion.findOne({ _id: questionId, matchId: match.id, user: req.user._id, active: true });
    if (!question || question.status !== 'open' || question.skipRequested) return res.status(409).json({ error: 'This question is no longer open' });
    if (match.status !== 'live' || match.inningsNo !== question.inningsNo || await questionOverStarted(match, question)) {
      const current = await currentOverQuestion(match, req.user._id);
      return res.status(409).json({ error: 'This over has started; the question is closed', question: serializeOverQuestion(current) });
    }
    const answer = question.questionType === 'runs'
      ? validOverBuckets.has(bucket) ? { runsBucket: bucket } : null
      : typeof willOccur === 'boolean' ? { willOccur } : null;
    if (!answer) return res.status(400).json({ error: 'Choose one of the shown answers' });
    const saved = await OverQuestion.findOneAndUpdate(
      { _id: question._id, active: true, status: 'open', skipRequested: false },
      { $set: { ...answer, status: 'locked' } },
      { new: true }
    ).lean();
    if (!saved) {
      const latestMatch = await Match.findById(match.id).lean();
      const latestQuestion = latestMatch ? await currentOverQuestion(latestMatch, req.user._id) : null;
      return res.status(409).json({ error: 'This question is no longer open', question: serializeOverQuestion(latestQuestion) });
    }
    const latestMatch = await Match.findById(match.id).lean();
    const latestQuestion = latestMatch ? await currentOverQuestion(latestMatch, req.user._id) : saved;
    return res.status(201).json({ question: serializeOverQuestion(latestQuestion) });
  } catch (error) { next(error); }
});

router.post('/:matchId', (_req, res) => res.status(410).json({ error: 'Innings-total picks are closed. Use the active over question.' }));

export default router;
