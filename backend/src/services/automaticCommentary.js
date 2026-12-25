import AiCommentary from '../models/AiCommentary.js';
import { configuredModel, generateText, hasAiProviderKey } from './aiProviders.js';
import { publishMatchEvent } from './liveUpdates.js';

const queue = [];
let draining = false;
const instructions = [
  'Write one short, lively cricket commentary line using only this single delivery record.',
  'Do not infer player names, score totals, match context, or events that are not in the record.',
  'Keep it suitable for a broad audience.'
].join(' ');

export function queueBallCommentary(ball) {
  if (!hasAiProviderKey()) return;
  queue.push(ball);
  if (!draining) void drainQueue();
}

async function drainQueue() {
  draining = true;
  while (queue.length) {
    const ball = queue.shift();
    let reservation;
    try {
      reservation = await AiCommentary.create({
        matchId: ball.matchId, inningsNo: ball.inningsNo, seq: ball.seq, model: configuredModel(), status: 'pending'
      });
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
      if (error?.code !== 11000) console.error('Automatic ball commentary failed:', error.message);
    }
  }
  draining = false;
}
