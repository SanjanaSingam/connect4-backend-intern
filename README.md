
# 4 in a Row — 2‑Hour MVP (Node.js + Socket.IO)

This is a minimal, time‑boxed implementation that satisfies the **core** requirements:
- Realtime play via **WebSockets**
- **Matchmaking** (pairs two players or starts a **bot** after 10 seconds)
- **In‑memory** game state for active games
- **Rejoin within 30s** after disconnect (by username)
- **Leaderboard** (in‑memory wins per player)
- Very simple **frontend** served by the backend

> **Omissions (left as TODO for a full submission):**
> - Postgres persistence of completed games
> - Kafka analytics producer/consumer
> - Auth/session hardening
> - Load tests and horizontal scaling

## Quick Start (Local)

```bash
# 1) Install
npm install

# 2) Run
npm start

# 3) Open
# In your browser:
http://localhost:3000
```

## How to Use
1. Open the app in two browser tabs.
2. Enter different usernames and click **Join / Rejoin**.
3. If a 2nd player does not join within **10 seconds**, a **bot** will start the game.
4. Click a cell in the desired column to drop your disc.
5. If you close a tab mid‑game, **reopen within 30 seconds** using the *same username* to rejoin.
6. Check **Leaderboard** at the bottom (top 20 players by wins, stored in memory).

## Tech Notes
- **Stack**: Node.js, Express, Socket.IO
- **Structure**:
  - `server.js`: server, matchmaking, game loop, reconnection, bot logic.
  - `public/index.html`, `public/client.js`: minimal UI + socket client.
- **Bot logic (greedy heuristic)**:
  1. Win if possible this turn.
  2. Otherwise, block opponent’s immediate win.
  3. Otherwise, prefer center columns for better chances.

## Next Steps (to reach full spec)
- Persist finished games in **Postgres** (e.g., via Supabase/Neon) and expose `/api/history`.
- Add **Kafka** producer for events (move/game_start/game_end) and a tiny consumer to compute:
  - average game duration
  - frequent winners
  - games per day/hour
- Add **auth** (JWT) or at least a nonce to avoid username collisions.
- Deploy:
  - Backend → Render/Railway/Heroku (free tier)
  - Frontend → use the same Express static hosting (already done) or Vercel.
  - DB → Supabase/Neon (Postgres).
  - Kafka → Confluent Cloud or Redpanda (optional for MVP).

## Notes for Reviewers
This code is intentionally compact to be achievable in ~2 hours. It demonstrates:
- correct board rules and winner/draw detection
- real‑time turns via WebSockets
- simple but **non‑random** competitive bot
- reconnection window handling
- leaderboard tracking
