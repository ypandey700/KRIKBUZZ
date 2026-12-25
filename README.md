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

Passwords use bcrypt. Random session tokens are stored as SHA-256 hashes in MongoDB and expire after 14 days. Authenticated routes use server-side session and role middleware.

## Feature sequence

- [x] Auth and roles (M1)
- [x] Live feed, ball sequencing, and scorecard (M2)
- [ ] WebSocket replay and fan-out (M3)
- [ ] Predictions and leaderboard (M4)
- [ ] Fan chat and moderation (M5)
- [ ] AI commentary and match Q&A (M6)
- [ ] Remaining product quality, deployment, and engineering docs (M7)

The `demo` match is seeded on server startup and keeps generating a ball at least every three seconds. The current client refreshes the score and ball feed over HTTP; WebSocket delivery and reconnect fan-out are the next feature.
