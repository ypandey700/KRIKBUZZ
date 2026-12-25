import Prediction from '../models/Prediction.js';

export function runsBucket(runs) {
  if (runs < 100) return 'under-100';
  if (runs < 150) return '100-149';
  if (runs < 200) return '150-199';
  return '200-plus';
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
