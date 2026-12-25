# Krikbuzz Live Architecture

## System overview

```mermaid
flowchart LR
  Fan[Fan browser] -->|Load frontend| UI[React + Vite<br/>Render Static Site or Nginx]
  Fan -->|HTTPS JSON<br/>direct on Render; proxy in Compose| API[Express API + WebSocket hub]
  Fan <-->|WSS<br/>direct on Render; proxy in Compose| API
  API --> DB[(MongoDB<br/>match data and AI usage budget)]
  Sim[Demo ball simulator<br/>one process timer] --> API
  API -->|commentary, Q&A, moderation| Models[Gemini Flash-Lite<br/>Groq optional fallback]
```

In Docker Compose, Nginx serves the React build and proxies `/api` and `/ws`
to the Express API on the same origin. On Render, the Static Site serves the
React build and the browser connects directly to the API Web Service using
build-time `VITE_API_URL`; `CLIENT_ORIGIN` restricts HTTP and WebSocket
connections to that site. The API connects to MongoDB and hosts the WebSocket
server. On startup, it ensures the `demo` match exists and starts a simulator
that attempts to record a delivery every two seconds.

## Main data model

| Collection | Purpose and key fields |
| --- | --- |
| `users` | Email, display name, bcrypt password hash, and server-side `fan` or `admin` role. |
| `sessions` | SHA-256 hash of a random bearer token, user reference, and expiry. Raw tokens are returned only at login/signup. |
| `matches` | Match teams, current innings, sequence, runs, wickets, legal-ball count, and previous innings summary. The demo match uses `_id: "demo"`. |
| `balls` | One delivery per document with match ID, monotonically increasing sequence, innings, over, legal-ball flag, runs, wicket, and description. `(matchId, seq)` is unique. Documents expire after seven days. |
| `predictions`, `overPredictions`, `overEventPredictions`, `overQuestions` | Prediction answers and state, linked to match and user; settled entries store points and results. Unique indexes prevent duplicate user picks for the relevant prediction period. |
| `chatmessages` | Match, user, display name, message text, and timestamp. |
| `aicommentaries` | Match and ball sequence, generated text, provider/model, and pending/ready state. |
| `aiusages` | Timestamped automatic-commentary budget reservations, retained for two days by a TTL index. |

## Live delivery and reconnect flow

1. The simulator reserves the next match sequence with a conditional MongoDB update, then stores the delivery and updates the scoreboard.
2. The API publishes the ball and updated match snapshot to connected sockets for that match.
3. The browser tracks its latest ball sequence. On reconnect, it supplies that sequence; the server reads later persisted balls in ascending order.
4. While replay is being read, new live balls are buffered for that socket. After replay, the server sends buffered balls newer than the replay cursor, then a `ready` message.

This provides ordered replay within one API process. The contract route is
`/ws?matchId=<id>&since=<seq>`; it can be used without a session token. The
legacy `/ws/matches/:id?since=<seq>` route requires `krikbuzz` plus a
`krikbuzz-token.<token>` subprotocol and is used by the current web client.

## API organization

The Express app mounts these route groups:

| Route group | Responsibility |
| --- | --- |
| `GET /api/health` | Process health response. |
| `/api/auth` | Signup, login, current user, logout. |
| `GET /api/matches`, `GET /api/matches/:id/balls` | Match list and sequenced ball history. |
| `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard` | Contract-compatible over picks and scored standings. |
| `POST /api/matches/:id/chat`, `POST /api/matches/:id/ask` | Contract-compatible fan chat and grounded Q&A. |
| `POST /api/matches/:id/simulate` | Admin-only manual demo delivery. |
| `GET /api/predictions/:matchId`, `POST /api/predictions/:matchId/over-question`, `POST /api/predictions/:matchId/over-question/skip` | Active over question, answer/skip, and leaderboard data. |
| `GET`/`POST /api/chat/:matchId`, `DELETE /api/chat/:matchId/:messageId` | Match chat history, posting, and admin deletion. |
| `GET`/`POST /api/ai/:matchId/commentary`, `POST /api/ai/:matchId/questions` | Commentary retrieval/generation and match questions. |

Authenticated HTTP requests use bearer sessions. Public signup assigns the
`fan` role; admin provisioning is controlled by server environment variables.
Admin-only chat deletion checks the role in middleware.

Over predictions use three buckets (`0-5`, `6-10`, `11+`), lock when the
target over starts, award 10 points for an exact bucket, and 3 for an adjacent
bucket. Chat limits each user to five messages per match in ten seconds.

## AI behavior

AI requests use supplied match state and recent stored deliveries as context.
The Q&A instructions tell the model to state when context cannot answer and
not to invent facts. Gemini is attempted first and Groq is used as fallback
when configured. Chat moderation checks a small local insult list and, when a
provider key is set, asks the model to classify the message. If model
moderation fails, the local filter is used.

Every stored demo delivery is added to an in-process background commentary
queue. The worker sends only that delivery's stored fields to the provider,
saves one result per match and sequence, and broadcasts it when ready. This
work does not block ball publishing. Automatic requests are capped at 10
generations per rolling 24-hour period by default
(`AI_AUTO_COMMENTARY_MAX_PER_24H`); failed attempts count toward the cap. A fan
can also request commentary for the latest delivery. Match Q&A and moderation can fail or be
unavailable when providers are not configured, and their requests are not part
of the automatic commentary cap.

## Trade-offs and scaling

- MongoDB keeps match state, deliveries, users, predictions, chat, and AI
  commentary in one persistent store. Ball history uses a seven-day TTL to
  limit storage growth.
- The WebSocket hub and simulator run in the API process. This keeps the demo
  deployment simple, but socket fan-out is local to one instance. Multiple API
  instances need shared pub/sub (for example Redis) and simulator leader
  election or a separate worker to avoid fragmented fan-out and duplicate
  simulation.
- The simulator uses a two-second timer and a sequence compare-and-set. A
  slow database operation can make the interval longer; it is not a hard
  real-time scheduler.
- Chat currently applies a short per-user send cooldown backed by recent
  MongoDB messages, rather than a distributed rate-limit store. At higher
  traffic, use a shared atomic rate limiter.
- AI calls run outside the ball delivery path. The commentary queue is in
  process and not durable: a restart can drop queued deliveries. A production
  deployment should use a durable job queue, bounded concurrency, and retries.
- Nginx, the API, and MongoDB are described by Docker Compose for a single-host
  baseline. Production multi-instance deployment should add managed MongoDB,
  Redis pub/sub, centralized logs/metrics, and explicit capacity limits.

## Local deployment configuration

Copy `.env.example` to `.env`, set `MONGODB_URI`, and optionally configure the
AI provider and admin bootstrap variables. `docker compose up --build -d`
starts MongoDB, the API, and the Nginx-served frontend. For a public HTTPS
deployment, set `CLIENT_ORIGIN` to the site origin and terminate TLS at the
reverse proxy.

## Render deployment

The root `render.yaml` defines a free Node web service for the API and a static
site for the frontend. The Blueprint connects their public HTTPS URLs through
`CLIENT_ORIGIN` and build-time `VITE_API_URL`. The MongoDB Atlas URI is entered
as a private Render environment variable; provider API keys are not stored in
the Blueprint.
