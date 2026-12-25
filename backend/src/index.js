import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import authRoutes from './routes/auth.js';
import matchRoutes from './routes/matches.js';
import matchContractRoutes from './routes/matchContract.js';
import predictionRoutes from './routes/predictions.js';
import chatRoutes from './routes/chat.js';
import aiRoutes from './routes/ai.js';
import { ensureDemoMatch, startDemoSimulator } from './services/demoSimulator.js';
import User from './models/User.js';
import Ball from './models/Ball.js';
import Prediction from './models/Prediction.js';
import OverPrediction from './models/OverPrediction.js';
import OverEventPrediction from './models/OverEventPrediction.js';
import OverQuestion from './models/OverQuestion.js';
import ChatMessage from './models/ChatMessage.js';
import AiCommentary from './models/AiCommentary.js';
import AiUsage from './models/AiUsage.js';
import { attachLiveUpdates } from './services/liveUpdates.js';

const backendDirectory = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(backendDirectory, '../../.env') });
dotenv.config({ path: resolve(backendDirectory, '../.env') });

const app = express();
const server = createServer(app);
const port = Number(process.env.PORT || 4000);
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
app.use(cors({ origin: clientOrigin }));
attachLiveUpdates(server, clientOrigin);
app.use(express.json({ limit: '16kb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/matches', matchContractRoutes);
app.use('/api/predictions', predictionRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/ai', aiRoutes);
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'An unexpected server error occurred' });
});

async function bootstrapAdmin() {
  const email = process.env.KRIKBUZZ_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.KRIKBUZZ_ADMIN_PASSWORD;
  if (!email || !password) return;
  if (password.length < 8) throw new Error('KRIKBUZZ_ADMIN_PASSWORD must be at least 8 characters');
  const passwordHash = await bcrypt.hash(password, 12);
  await User.findOneAndUpdate(
    { email },
    { $set: { role: 'admin' }, $setOnInsert: { name: 'Krikbuzz Admin', passwordHash } },
    { upsert: true, new: true, runValidators: true }
  );
}

try {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz_live');
  await Ball.createIndexes();
  await Prediction.createIndexes();
  await OverPrediction.createIndexes();
  await OverEventPrediction.createIndexes();
  await OverQuestion.createIndexes();
  await ChatMessage.createIndexes();
  await AiCommentary.createIndexes();
  await AiUsage.createIndexes();
  await bootstrapAdmin();
  await ensureDemoMatch();
  startDemoSimulator();
  server.listen(port, () => console.log(`Krikbuzz API listening on http://localhost:${port}`));
} catch (error) {
  console.error('Could not start Krikbuzz API:', error.message);
  process.exit(1);
}
