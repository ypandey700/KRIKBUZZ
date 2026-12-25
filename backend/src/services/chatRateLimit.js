const recentSends = new Map();
const WINDOW_MS = 10_000;
const MAX_MESSAGES = 5;

export function consumeChatRateLimit(matchId, userId, now = Date.now()) {
  const key = `${matchId}:${userId}`;
  const timestamps = (recentSends.get(key) || []).filter(timestamp => now - timestamp < WINDOW_MS);
  if (timestamps.length >= MAX_MESSAGES) {
    recentSends.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  recentSends.set(key, timestamps);
  return true;
}
