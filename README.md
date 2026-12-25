# Krikbuzz Live

Krikbuzz Live is being built feature by feature in the MERN stack: MongoDB, Express, React, and Node.js. Feature 1 provides the account flow and server-enforced fan/admin roles.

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

Connect to `/ws/matches/:id?since=<seq>` using the browser WebSocket protocol and offer the `krikbuzz` and `krikbuzz-token.<session-token>` subprotocols. The server sends the current match, then every persisted ball after `since` in sequence order, followed by a `ready` message. New balls, match snapshots, and chat messages are broadcast as they are recorded. Clients should reconnect with the last ball sequence they received; the web client retries with an increasing delay capped at 15 seconds.

Messages are JSON objects with `type` values `match`, `ball`, `ready`, or `error`. A `ball` message contains the same ball fields as the HTTP ball feed. A `match` message contains the same match shape as `GET /api/matches`.

## Predictions API

Prediction routes require a bearer session. `GET /api/predictions/:matchId` returns the signed-in fan's active over question, its lock or result state, and the top ten leaderboard. The server rotates through runs in the over (`0-5`, `6-10`, `11-15`, `16-plus`), wicket yes/no, and six yes/no. `POST /api/predictions/:matchId/over-question` accepts the active question's `questionId` and its answer. `POST /api/predictions/:matchId/over-question/skip` accepts `{ "questionId": "..." }`; the next question appears when the skipped over starts. A picked question stays locked until its over settles, then shows its result for three seconds before the next upcoming-over question. Correct answers earn 10 points. The server stores active, skipped, locked, and result states so reconnects restore the current state.

## Fan chat API

All chat routes require a bearer session. `GET /api/chat/:matchId` returns the latest 50 messages, `POST /api/chat/:matchId` accepts `{ "text": "..." }` with a 500-character limit, and `DELETE /api/chat/:matchId/:messageId` is available to admins for moderation. New messages pass a small local insult filter; when a Gemini or Groq key is configured, the server also asks the LLM to check for insults, harassment, hate, threats, and sexual content. If the LLM is unavailable, the local filter remains active. Chat additions and removals are broadcast over the match WebSocket.

## AI match desk

AI routes require a bearer session. Gemini Flash-Lite is the primary provider, and Groq is tried if Gemini fails. Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL` (default `gemini-3.1-flash-lite`); set `GROQ_API_KEY` and optionally `GROQ_MODEL` (default `openai/gpt-oss-20b`) for fallback. `GET /api/ai/:matchId/commentary` returns recent generated commentary. `POST /api/ai/:matchId/commentary` creates one short update for the latest delivery and broadcasts it to match WebSocket clients. `POST /api/ai/:matchId/questions` accepts `{ "question": "..." }` and answers from the current score and latest deliveries. Commentary and questions are on demand; they do not make model calls when the page loads. Without either key, AI endpoints return 503 and the UI explains how to enable them.

Passwords use bcrypt. Random session tokens are stored as SHA-256 hashes in MongoDB and expire after 14 days. Authenticated routes use server-side session and role middleware.

## Feature sequence

- [x] Auth and roles (M1)
- [x] Live feed, ball sequencing, and scorecard (M2)
- [x] WebSocket replay and fan-out (M3)
- [x] Predictions and leaderboard (M4)
- [x] Fan chat and moderation (M5)
- [x] AI commentary and match Q&A (M6)
- [ ] Product quality, deployment, and engineering docs (M7; Compose baseline and connection feedback are in place)

The `demo` match is seeded on server startup and keeps generating a ball every two seconds. Ball history expires after seven days. The client loads the initial match over HTTP, then receives up to the latest 30 ball events and live score and chat updates over WebSocket.
