import Prediction from '../models/Prediction.js';
import OverPrediction from '../models/OverPrediction.js';
import OverEventPrediction from '../models/OverEventPrediction.js';
import OverQuestion from '../models/OverQuestion.js';

export function runsBucket(runs) {
  if (runs < 100) return 'under-100';
  if (runs < 150) return '100-149';
  if (runs < 200) return '150-199';
  return '200-plus';
}

export function overRunsBucket(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  if (runs <= 15) return '11-15';
  return '16-plus';
}

export function nextPredictionOverNo(legalBalls) {
  if (legalBalls <= 0) return 1;
  return Math.floor((legalBalls - 1) / 6) + 2;
}

export async function settlePredictions(matchId, inningsNo, actualRuns) {
  const predictions = await Prediction.find({ matchId, inningsNo, settled: false }).select('_id runsBucket').lean();
  if (!predictions.length) return;
  const actualBucket = runsBucket(actualRuns);
  await Prediction.bulkWrite(predictions.map(prediction => ({
    updateOne: {
      filter: { _id: prediction._id, settled: false },
      update: { $set: { settled: true, actualRuns, points: prediction.runsBucket === actualBucket ? 10 : 0 } }
    }
  })));
}

export async function settleOverPredictions(matchId, inningsNo, overNo, actualRuns) {
  const predictions = await OverPrediction.find({ matchId, inningsNo, overNo, settled: false }).select('_id runsBucket').lean();
  if (!predictions.length) return;
  const actualBucket = overRunsBucket(actualRuns);
  await OverPrediction.bulkWrite(predictions.map(prediction => ({
    updateOne: {
      filter: { _id: prediction._id, settled: false },
      update: { $set: { settled: true, actualRuns, points: prediction.runsBucket === actualBucket ? 10 : 0 } }
    }
  })));
}

export async function settleOverEventPredictions(matchId, inningsNo, overNo, eventType, occurred) {
  const predictions = await OverEventPrediction.find({ matchId, inningsNo, overNo, eventType, settled: false }).select('_id willOccur').lean();
  if (!predictions.length) return;
  await OverEventPrediction.bulkWrite(predictions.map(prediction => ({
    updateOne: {
      filter: { _id: prediction._id, settled: false },
      update: { $set: { settled: true, occurred, points: prediction.willOccur === occurred ? 10 : 0 } }
    }
  })));
}

export async function settleOverQuestions(matchId, inningsNo, overNo, summary, inningsEnded = false) {
  const questions = await OverQuestion.find({ matchId, inningsNo, active: true, status: 'locked' }).lean();
  const resultUntil = new Date(Date.now() + 3000);
  const updates = [];
  for (const question of questions) {
    const targetsCompletedOver = question.overNo === overNo;
    const targetNeverStarted = inningsEnded && question.overNo > overNo;
    if (!targetsCompletedOver && !targetNeverStarted) continue;

    const actualRuns = targetsCompletedOver ? summary.runs : undefined;
    const occurred = targetsCompletedOver
      ? question.questionType === 'wicket' ? Boolean(summary.hasWicket) : question.questionType === 'six' ? Boolean(summary.hasSix) : undefined
      : undefined;
    const correct = targetsCompletedOver && (question.questionType === 'runs'
      ? overRunsBucket(actualRuns) === question.runsBucket
      : occurred === question.willOccur);
    updates.push({
      updateOne: {
        filter: { _id: question._id, active: true, status: 'locked' },
        update: { $set: {
          status: 'result', settled: true, missed: !targetsCompletedOver,
          actualRuns, occurred, points: correct ? 10 : 0, resultUntil, settledAt: new Date()
        } }
      }
    });
  }
  if (updates.length) await OverQuestion.bulkWrite(updates);
}
