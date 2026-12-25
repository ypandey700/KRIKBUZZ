import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Session from '../models/Session.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sessionLifetimeMs = 14 * 24 * 60 * 60 * 1000;

function safeUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

async function issueSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await Session.create({ tokenHash, user: user._id, expiresAt: new Date(Date.now() + sessionLifetimeMs) });
  return token;
}

router.post('/signup', async (req, res, next) => {
  try {
    const { email, password, name } = req.body;
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!emailPattern.test(normalizedEmail)) return res.status(400).json({ error: 'Enter a valid email address' });
    if (!cleanName || cleanName.length > 80) return res.status(400).json({ error: 'Name must be between 1 and 80 characters' });
    if (typeof password !== 'string' || password.length < 8 || password.length > 256) {
      return res.status(400).json({ error: 'Password must be between 8 and 256 characters' });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ email: normalizedEmail, name: cleanName, passwordHash, role: 'fan' });
    res.status(201).json({ token: await issueSession(user), user: safeUser(user) });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: 'An account with that email already exists' });
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body.password;
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || typeof password !== 'string' || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Email or password is incorrect' });
    }
    res.json({ token: await issueSession(user), user: safeUser(user) });
  } catch (error) { next(error); }
});

router.get('/me', requireAuth, (req, res) => res.json({ user: safeUser(req.user) }));

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await req.session.deleteOne();
    res.json({ status: 'ok' });
  } catch (error) { next(error); }
});

export default router;
