import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import OverQuestion from '../models/OverQuestion.js';
import { publishBall, publishMatch } from './liveUpdates.js';
import { settlePredictions, settleOverEventPredictions, settleOverPredictions, settleOverQuestions } from './predictionScoring.js';
import { queueBallCommentary } from './automaticCommentary.js';

const MAX_LEGAL_BALLS = 120;

function pickBall(match) {
  const draw = Math.random();
  const legalBalls = match.legalBalls;
  const over = Math.floor(legalBalls / 6);
  const ballInOver = (legalBalls % 6) + 1;
  if (draw < 0.045) return { over, ballInOver, legal: false, batterRuns: 0, extras: 1, totalRuns: 1, wicket: false, kind: 'wide', text: 'Wide down the leg side. One extra run.' };
  if (draw < 0.07) return { over, ballInOver, legal: false, batterRuns: 0, extras: 1, totalRuns: 1, wicket: false, kind: 'no-ball', text: 'No-ball called. One extra run, and the ball will be bowled again.' };
  const outcome = Math.random();
  if (outcome < 0.045) return { over, ballInOver, legal: true, batterRuns: 0, extras: 0, totalRuns: 0, wicket: true, kind: 'wicket', text: 'Bowled him! The stumps are disturbed and a wicket falls.' };
  if (outcome < 0.20) return { over, ballInOver, legal: true, batterRuns: 0, extras: 0, totalRuns: 0, wicket: false, kind: 'dot', text: 'Good line and length. No run from that one.' };
  if (outcome < 0.53) return { over, ballInOver, legal: true, batterRuns: 1, extras: 0, totalRuns: 1, wicket: false, kind: 'single', text: 'Worked into the gap for a single.' };
  if (outcome < 0.70) return { over, ballInOver, legal: true, batterRuns: 2, extras: 0, totalRuns: 2, wicket: false, kind: 'two', text: 'They come back for two. Excellent running.' };
  if (outcome < 0.84) return { over, ballInOver, legal: true, batterRuns: 3, extras: 0, totalRuns: 3, wicket: false, kind: 'three', text: 'Three runs taken with sharp running.' };
  if (outcome < 0.94) return { over, ballInOver, legal: true, batterRuns: 4, extras: 0, totalRuns: 4, wicket: false, kind: 'four', text: 'Cracked through the covers. Four runs!' };
  return { over, ballInOver, legal: true, batterRuns: 6, extras: 0, totalRuns: 6, wicket: false, kind: 'six', text: 'Up in the air and over the rope. Six!' };
}

export async function ensureDemoMatch() {
  await Match.findByIdAndUpdate('demo', { $setOnInsert: {
    homeTeam: 'India', awayTeam: 'Australia', battingTeam: 'India', bowlingTeam: 'Australia',
    innings: 1, inningsNo: 1, sequence: 0, runs: 0, wickets: 0, legalBalls: 0, status: 'live'
  } }, { upsert: true, new: true, setDefaultsOnInsert: true });
}

export async function simulateDemoBall() {
  const current = await Match.findById('demo');
  if (!current) return;

  const event = pickBall(current);
  const nextInningsBalls = current.legalBalls + (event.legal ? 1 : 0);
  const nextRuns = current.runs + event.totalRuns;
  const nextWickets = current.wickets + (event.wicket ? 1 : 0);
  const seq = current.sequence + 1;
  const reserved = await Match.findOneAndUpdate(
    { _id: 'demo', sequence: current.sequence },
    { $set: { sequence: seq, lastStartedOverNo: event.over + 1 } },
    { new: true }
  );
  if (!reserved) return;

  await OverQuestion.updateMany(
    { matchId: 'demo', inningsNo: current.inningsNo, overNo: event.over + 1, active: true, status: 'open' },
    { $set: { active: false, status: 'skipped' } }
  );
  await Ball.create({ matchId: 'demo', seq, innings: current.innings, inningsNo: current.inningsNo, ...event });
  queueBallCommentary({ matchId: 'demo', seq, innings: current.innings, inningsNo: current.inningsNo, ...event });
  const overEnded = event.legal && nextInningsBalls % 6 === 0;
  const inningsEnded = nextInningsBalls >= MAX_LEGAL_BALLS || nextWickets >= 10;
  if (overEnded || inningsEnded) {
    const [overTotals] = await Ball.aggregate([
      { $match: { matchId: 'demo', inningsNo: current.inningsNo, over: event.over } },
      { $group: { _id: null, deliveries: { $sum: 1 }, runs: { $sum: '$totalRuns' }, hasWicket: { $max: { $cond: ['$wicket', 1, 0] } }, hasSix: { $max: { $cond: [{ $eq: ['$kind', 'six'] }, 1, 0] } } } }
    ]);
    await settleOverPredictions('demo', current.inningsNo, event.over + 1, overTotals?.runs || 0);
    await settleOverEventPredictions('demo', current.inningsNo, event.over + 1, 'wicket', Boolean(overTotals?.hasWicket));
    await settleOverEventPredictions('demo', current.inningsNo, event.over + 1, 'six', Boolean(overTotals?.hasSix));
    await settleOverQuestions('demo', current.inningsNo, event.over + 1, {
      deliveries: overTotals?.deliveries || 0,
      runs: overTotals?.runs || 0,
      hasWicket: Boolean(overTotals?.hasWicket),
      hasSix: Boolean(overTotals?.hasSix)
    }, inningsEnded);
  }
  if (!inningsEnded) {
    const updated = await Match.findOneAndUpdate({ _id: 'demo', sequence: seq }, { $set: { runs: nextRuns, wickets: nextWickets, legalBalls: nextInningsBalls } }, { new: true });
    publishBall({ matchId: 'demo', seq, innings: current.innings, ...event });
    if (updated) publishMatch(presentMatch(updated));
    return;
  }

  const nextInnings = current.innings === 1 ? 2 : 1;
  const battingTeam = nextInnings === 1 ? current.homeTeam : current.awayTeam;
  const bowlingTeam = nextInnings === 1 ? current.awayTeam : current.homeTeam;
  const updated = await Match.findOneAndUpdate({ _id: 'demo', sequence: seq }, { $set: {
    innings: nextInnings, battingTeam, bowlingTeam, runs: 0, wickets: 0, legalBalls: 0,
    lastStartedOverNo: 0,
    previousInnings: { innings: current.innings, inningsNo: current.inningsNo, battingTeam: current.battingTeam, runs: nextRuns, wickets: nextWickets, legalBalls: nextInningsBalls }
  }, $inc: { inningsNo: 1 } }, { new: true });
  await settlePredictions('demo', current.inningsNo, nextRuns);
  publishBall({ matchId: 'demo', seq, innings: current.innings, ...event });
  if (updated) publishMatch(presentMatch(updated));
}

function presentMatch(match) {
  const overs = `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`;
  const runRate = match.legalBalls ? Number((match.runs * 6 / match.legalBalls).toFixed(2)) : 0;
  return { id: match.id, homeTeam: match.homeTeam, awayTeam: match.awayTeam, battingTeam: match.battingTeam, bowlingTeam: match.bowlingTeam, innings: match.innings, inningsNo: match.inningsNo, sequence: match.sequence, score: { runs: match.runs, wickets: match.wickets, legalBalls: match.legalBalls, overs, runRate }, previousInnings: match.previousInnings, status: match.status };
}

export function startDemoSimulator() {
  const tick = async () => {
    try { await simulateDemoBall(); }
    catch (error) { console.error('Demo ball simulation failed:', error.message); }
    setTimeout(tick, 2000).unref?.();
  };
  setTimeout(tick, 2000).unref?.();
}
