# Krikbuzz Live

Krikbuzz Live is a cricket match centre built with MongoDB, Express, React, and Node.js. It includes a looping demo match, sequenced ball history, WebSocket updates, fan predictions, chat moderation, and an AI match desk.

**Live website:** [View Krikbuzz Live](https://krikbuzz-nyjx.onrender.com/)

## Local setup

Requirements: Node.js 20 or newer and a running MongoDB instance (local MongoDB or an Atlas connection string).

1. Copy `.env.example` to `.env` and set the MongoDB URI. Keep the real `.env` private; it is ignored by Git.
2. Install dependencies and start both apps:

   ```sh
   npm install
   npm run dev
   ```

The React app in `frontend/` runs at `http://localhost:5173`; the API in `backend/` runs at `http://localhost:4000`. To run them separately use `npm run dev:server` and `npm run dev:client`.

## Docker deployment

Docker Compose runs MongoDB, the API, and the built React app. The database stays on the private Compose network and keeps data in the `mongo_data` volume.

1. Copy `.env.example` to `.env`. Leave the AI keys blank to run without AI, or add provider keys for the AI match desk.
2. For the Compose app, set `CLIENT_ORIGIN=http://localhost:8080` in `.env`. Set `KRIKBUZZ_ADMIN_EMAIL` and a private `KRIKBUZZ_ADMIN_PASSWORD` if you want an admin account; leave both blank otherwise.
3. Build and start the stack:

   ```sh
   docker compose up --build -d
   ```

4. Open `http://localhost:8080`. Check `http://localhost:8080/api/health` for the API health response.

The web container serves the production build and proxies `/api` and `/ws` to the API, so the browser uses the same origin for HTTP and WebSocket traffic. For a public host, set `CLIENT_ORIGIN` to the exact HTTPS site origin and put the Compose web service behind an HTTPS reverse proxy. Keep `.env` private and back up the `mongo_data` volume. `docker compose down` keeps database data; `docker compose down -v` deletes it.

To provision an administrator, set `KRIKBUZZ_ADMIN_EMAIL` and `KRIKBUZZ_ADMIN_PASSWORD` in the server environment before starting the API. Public signup always creates a `fan`; clients cannot request the `admin` role.

## Render deployment

The root `render.yaml` defines a free Render Node web service for the API and a Render static site for the React frontend. Create a MongoDB Atlas free cluster and a database user first, then create a Render Blueprint from this repository. Set the Atlas connection string as `MONGODB_URI` when Render prompts for it; keep it in Render's environment settings and out of Git. In Atlas Network Access, allow the outbound IP ranges shown for the Render API service. The Blueprint wires `VITE_API_URL` to the API's public Render URL and `CLIENT_ORIGIN` to the frontend's public URL.

The static site build uses `npm ci && npm --workspace frontend run build` and publishes `frontend/dist`. The API uses `npm ci` and `npm --workspace backend start`. Render provides HTTPS and the backend's `/api/health` endpoint is configured as its health check. Add `GEMINI_API_KEY` to the backend service's private environment settings to enable Gemini; the model is `gemini-3.1-flash-lite`. No AI key is included in the Blueprint. Automatic commentary is capped at 10 generations in any rolling 24-hour period by `AI_AUTO_COMMENTARY_MAX_PER_24H`; set it to `0` to turn automatic commentary off. Failed automatic attempts count toward the cap. Manual commentary, match questions, and chat moderation are separate provider requests.

Render's free web service can spin down after idle time, so its first request after sleeping may take about a minute. MongoDB Atlas free clusters have development-scale limits; check current provider limits before relying on the app for sustained traffic.

## Auth API

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/api/health` | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Accepts `{ "email", "password", "name" }`; returns a bearer token and fan user |
| `POST` | `/api/auth/login` | Accepts `{ "email", "password" }`; returns a bearer token and user |
| `GET` | `/api/auth/me` | Requires `Authorization: Bearer <token>`; returns authenticated user and server role |
| `POST` | `/api/auth/logout` | Requires bearer token and revokes its session |
| `GET` | `/api/matches` | Returns live matches with runs, wickets, legal-ball overs, and run rate |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Returns every persisted ball with a greater sequence, in order |

## Live WebSocket API

Connect to `/ws?matchId=<id>&since=<seq>` using the browser WebSocket protocol. This contract route accepts a connection without a session token; if a token is supplied, it is validated. The older `/ws/matches/:id?since=<seq>` route requires the `krikbuzz` and `krikbuzz-token.<session-token>` subprotocols and is used by the current client. The server sends the current match, then every persisted ball after `since` in sequence order, followed by a `ready` message. Each ball event has `type: "ball"` and a top-level increasing integer `seq`; the event also includes a `ball` object for the current client. New balls, match snapshots, and chat messages are broadcast as they are recorded. Clients should reconnect with the last ball sequence they received; the web client retries with an increasing delay capped at 15 seconds.

Messages are JSON objects with `type` values `match`, `ball`, `ready`, or `error`. A `ball` message contains the same ball fields as the HTTP ball feed. A `match` message contains the same match shape as `GET /api/matches`.

## Predictions API

The required contract is `POST /api/matches/:id/predictions` with `{ "innings": 1, "over": 2, "bucket": "0-5" }`. Buckets are `0-5`, `6-10`, and `11+`. A fan can submit once for an upcoming over; the server rejects a pick after that over starts. Exact buckets earn 10 points and an adjacent bucket earns 3. `GET /api/matches/:id/leaderboard` returns the scored leaderboard. Both routes require a bearer session; prediction submission is limited to fans.

The UI also has an additional per-user over-question flow at `/api/predictions/:matchId`, with optional wicket and six questions. Its answer and skip endpoints remain available for the current frontend.

## Fan chat API

`POST /api/matches/:id/chat` accepts `{ "text": "..." }` and requires a bearer session. Messages are limited to 500 characters and five per user per match in ten seconds. Moderation returns HTTP 422 for blocked text. The current client routes also remain available: `GET`/`POST /api/chat/:matchId` and admin-only `DELETE /api/chat/:matchId/:messageId`. When a Gemini or Groq key is configured, the server asks the LLM to check for insults, harassment, hate, threats, and sexual content; if the LLM is unavailable, the local insult filter remains active. Chat additions and removals are broadcast over the match WebSocket.

## AI match desk

AI routes require a bearer session. Gemini Flash-Lite is primary and Groq is tried if Gemini fails. Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL` (default `gemini-3.1-flash-lite`); set `GROQ_API_KEY` and optionally `GROQ_MODEL` (default `openai/gpt-oss-20b`) for fallback. `GET /api/ai/:matchId/commentary` returns recent generated commentary. The simulator queues stored deliveries for background commentary, capped at 10 generations per rolling 24 hours by default; it uses only each delivery's stored data and broadcasts ready results. `POST /api/ai/:matchId/commentary` can request a short update for the latest delivery. `POST /api/matches/:id/ask` accepts `{ "question": "..." }` and returns `{ "answer": "..." }`; the existing `/api/ai/:matchId/questions` alias is also available. AI work does not block ball delivery. Without a provider key, AI endpoints return 503 and automatic commentary is skipped.

## Test logins

There are no shared credentials checked into the repository. Create a fan account through the signup screen or `POST /api/auth/signup`. To test admin-only actions locally, set `KRIKBUZZ_ADMIN_EMAIL` and `KRIKBUZZ_ADMIN_PASSWORD` in your private `.env` before starting the API, then sign in with those configured values. Public signup cannot assign the admin role.

## AI usage log

- Match Q&A sends the current match summary, up to 12 recent stored deliveries, and the fan's question to the configured Gemini/Groq provider. The prompt instructs the model to refuse questions the supplied match data cannot answer.
- Automatic commentary sends selected stored deliveries to the configured provider from a background in-process queue. It is stored by match and delivery sequence and capped at 10 generations per rolling 24 hours by default. Failed automatic attempts count. A fan can also request commentary for the latest delivery; manual commentary, Q&A, and chat moderation are outside this automatic cap.
- Chat moderation sends a single message for classification when a provider is configured. A local insult filter remains as a fallback.
- Provider calls are made by the server. API keys are read from environment variables and are not sent to the browser. No prompts or provider secrets are committed as credentials.

Passwords use bcrypt. Random session tokens are stored as SHA-256 hashes in MongoDB and expire after 14 days. Authenticated routes use server-side session and role middleware.

## Feature status

- [x] Auth and roles (M1)
- [x] Live feed, ball sequencing, and scorecard (M2)
- [x] WebSocket replay and fan-out (M3)
- [x] Predictions and leaderboard (M4)
- [x] Fan chat and moderation (M5)
- [~] AI commentary and match Q&A (M6; grounded prompts, Q&A refusal instructions, asynchronous commentary with a rolling daily cap, and match-grounded Q&A are implemented; the in-process queue is not durable across restarts)
- [~] Product quality and engineering docs (M7; responsive UI, loading/error states, Compose setup, and architecture doc are present; multi-instance Redis fan-out is not implemented)

The `demo` match is seeded on server startup and keeps generating a ball every two seconds. `POST /api/matches/:id/simulate` is available to admins for manual demo deliveries. Ball history expires after seven days. See [ARCHITECTURE.md](ARCHITECTURE.md) for the system diagram, data model, reconnect flow, and trade-offs.
