import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import Session from '../models/Session.js';

const clients = new Map();

function send(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function ballMessage(ball) {
  return { type: 'ball', ...ball, ball };
}

export function publishBall(ball) {
  const sockets = clients.get(ball.matchId);
  if (!sockets) return;
  for (const client of sockets) {
    if (client.replaying) client.pending.set(ball.seq, ball);
    else if (ball.seq > client.lastSeq) {
      send(client.socket, ballMessage(ball));
      client.lastSeq = ball.seq;
    }
  }
}

export function publishMatch(match) {
  const sockets = clients.get(match.id);
  if (!sockets) return;
  for (const client of sockets) send(client.socket, { type: 'match', match });
}

export function publishMatchEvent(matchId, payload) {
  const sockets = clients.get(matchId);
  if (!sockets) return;
  for (const client of sockets) send(client.socket, payload);
}

export function publishChat(matchId, payload) {
  publishMatchEvent(matchId, payload);
}

function presentMatch(match) {
  const overs = `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`;
  const runRate = match.legalBalls ? Number((match.runs * 6 / match.legalBalls).toFixed(2)) : 0;
  return {
    id: match.id || String(match._id), homeTeam: match.homeTeam, awayTeam: match.awayTeam,
    battingTeam: match.battingTeam, bowlingTeam: match.bowlingTeam,
    innings: match.innings, inningsNo: match.inningsNo, sequence: match.sequence,
    score: { runs: match.runs, wickets: match.wickets, legalBalls: match.legalBalls, overs, runRate },
    previousInnings: match.previousInnings, status: match.status
  };
}

export function attachLiveUpdates(server, allowedOrigin) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, handleProtocols: protocols => protocols.has('krikbuzz') ? 'krikbuzz' : false });
  server.on('upgrade', (request, socket, head) => {
    void (async () => {
      try {
    let url;
    try { url = new URL(request.url, 'http://localhost'); }
    catch { socket.destroy(); return; }
    const legacyMatch = url.pathname.match(/^\/ws\/matches\/([a-zA-Z0-9_-]+)$/);
    const contractPath = url.pathname === '/ws';
    const matchId = url.pathname === '/ws' ? url.searchParams.get('matchId') : legacyMatch?.[1];
    if (!matchId || !/^[a-zA-Z0-9_-]+$/.test(matchId) || (request.headers.origin && request.headers.origin !== allowedOrigin)) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    const protocols = (request.headers['sec-websocket-protocol'] || '').split(',').map(value => value.trim());
    const tokenProtocol = protocols.find(value => value.startsWith('krikbuzz-token.'));
    if (!contractPath && (!protocols.includes('krikbuzz') || !tokenProtocol)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    if (tokenProtocol) {
      const token = tokenProtocol.slice('krikbuzz-token.'.length);
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const session = await Session.findOne({ tokenHash, expiresAt: { $gt: new Date() } }).select('_id');
      if (!session) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
    }
    const rawSince = url.searchParams.get('since') || '0';
    const since = Number(rawSince);
    if (!Number.isSafeInteger(since) || since < 0) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, ws => {
      wss.emit('connection', ws, { matchId, since });
    });
      } catch (error) {
        console.error('WebSocket upgrade failed:', error.message);
        socket.destroy();
      }
    })();
  });

  wss.on('connection', async (socket, { matchId, since }) => {
    const client = { socket, lastSeq: since, replaying: true, pending: new Map() };
    if (!clients.has(matchId)) clients.set(matchId, new Set());
    clients.get(matchId).add(client);
    socket.on('close', () => {
      const matchClients = clients.get(matchId);
      matchClients?.delete(client);
      if (matchClients?.size === 0) clients.delete(matchId);
    });
    try {
      const match = await Match.findById(matchId).lean();
      if (!match) {
        send(socket, { type: 'error', error: 'Match not found' });
        socket.close(1008, 'Match not found');
        return;
      }
      send(socket, { type: 'match', match: presentMatch(match) });
      const replay = await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean();
      for (const ball of replay) {
        if (socket.readyState !== WebSocket.OPEN) return;
        const { _id, matchId: _matchId, ...publicBall } = ball;
        send(socket, ballMessage(publicBall));
        client.lastSeq = ball.seq;
      }
      const queued = [...client.pending.values()].sort((a, b) => a.seq - b.seq);
      client.pending.clear();
      client.replaying = false;
      for (const ball of queued) {
        if (ball.seq <= client.lastSeq) continue;
        send(socket, ballMessage(ball));
        client.lastSeq = ball.seq;
      }
      send(socket, { type: 'ready', sequence: client.lastSeq });
    } catch (error) {
      console.error('WebSocket replay failed:', error.message);
      send(socket, { type: 'error', error: 'Could not replay match updates' });
      socket.close(1011, 'Replay failed');
    }
  });
}
