import AiCommentary from '../models/AiCommentary.js';
import AiUsage from '../models/AiUsage.js';
import { configuredModel, generateText, hasAiProviderKey } from './aiProviders.js';
import { publishMatchEvent } from './liveUpdates.js';

const queue = [];
let draining = false;
const DEFAULT_AUTO_COMMENTARY_LIMIT = 10;
const AUTO_COMMENTARY_WINDOW_MS = 24 * 60 * 60 * 1000;
const instructions = [
  'Write one short, lively cricket commentary line using only this single delivery record.',
  'Do not infer player names, score totals, match context, or events that are not in the record.',
  'Keep it suitable for a broad audience.'
].join(' ');

export function queueBallCommentary(ball) {
  if (!hasAiProviderKey() || maxAutomaticCommentariesPer24h() === 0) return;
  queue.push(ball);
  if (!draining) void drainQueue();
}

function maxAutomaticCommentariesPer24h() {
  const configured = process.env.AI_AUTO_COMMENTARY_MAX_PER_24H;
  if (configured === undefined) return DEFAULT_AUTO_COMMENTARY_LIMIT;
  const limit = Number(configured);
  return Number.isSafeInteger(limit) && limit >= 0 ? limit : DEFAULT_AUTO_COMMENTARY_LIMIT;
}

async function drainQueue() {
  draining = true;
  while (queue.length) {
    const limit = maxAutomaticCommentariesPer24h();
    const cutoff = new Date(Date.now() - AUTO_COMMENTARY_WINDOW_MS);
    const ball = queue.shift();
    let reservation;
    let budgetReserved = false;
    try {
      const used = await AiUsage.countDocuments({ kind: 'automatic-commentary', createdAt: { $gte: cutoff } });
      if (used >= limit) {
        queue.length = 0;
        break;
      }
      reservation = await AiCommentary.create({
        matchId: ball.matchId, inningsNo: ball.inningsNo, seq: ball.seq, model: configuredModel(), status: 'pending'
      });
      await AiUsage.create({ kind: 'automatic-commentary' });
      budgetReserved = true;
      const input = {
        innings: ball.innings,
        over: ball.over,
        ballInOver: ball.ballInOver,
        legal: ball.legal,
        batterRuns: ball.batterRuns,
        extras: ball.extras,
        totalRuns: ball.totalRuns,
        wicket: ball.wicket,
        kind: ball.kind,
        deliveryDescription: ball.text
      };
      const generated = await generateText(instructions, JSON.stringify(input), 100);
      await AiCommentary.updateOne({ _id: reservation._id }, {
        $set: { text: generated.text, provider: generated.provider, model: generated.model, status: 'ready' }
      });
      publishMatchEvent(ball.matchId, {
        type: 'commentary',
        commentary: {
          id: String(reservation._id), matchId: ball.matchId, inningsNo: ball.inningsNo,
          seq: ball.seq, text: generated.text, provider: generated.provider, createdAt: reservation.createdAt
        }
      });
    } catch (error) {
      if (reservation) await AiCommentary.deleteOne({ _id: reservation._id }).catch(() => {});
      if (error?.code === 11000) continue;
      console.error(budgetReserved ? 'Automatic ball commentary failed:' : 'Automatic commentary budget reservation failed:', error.message);
      if (!budgetReserved) {
        queue.length = 0;
        break;
      }
    }
  }
  draining = false;
}
