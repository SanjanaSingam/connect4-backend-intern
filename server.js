
import express from "express";
import http from "http";
import { Server } from "socket.io";
import { v4 as uuidv4 } from "uuid";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

const PORT = process.env.PORT || 3000;

// ---- In-memory stores (MVP) ----
const waitingQueue = []; // [{username, socketId, enqueuedAt}]
const games = new Map(); // gameId -> game
const userToGame = new Map(); // username -> gameId
const leaderboard = new Map(); // username -> wins

// Utility: initialize board 6 rows x 7 cols
function createBoard() {
  return Array.from({ length: 6 }, () => Array(7).fill(null));
}

// Drop a disc into a column, return row index or -1 if full
function dropDisc(board, col, symbol) {
  for (let row = 5; row >= 0; row--) {
    if (board[row][col] === null) {
      board[row][col] = symbol;
      return row;
    }
  }
  return -1;
}

// Check win for last move at (r,c)
function checkWin(board, r, c) {
  const target = board[r][c];
  if (target == null) return false;
  const dirs = [
    [0,1],[1,0],[1,1],[1,-1]
  ];
  const inBounds = (rr,cc) => rr>=0 && rr<6 && cc>=0 && cc<7;

  for (let [dr,dc] of dirs) {
    let count = 1;
    // forward
    let rr = r+dr, cc = c+dc;
    while (inBounds(rr,cc) && board[rr][cc] === target) { count++; rr+=dr; cc+=dc; }
    // backward
    rr = r-dr; cc = c-dc;
    while (inBounds(rr,cc) && board[rr][cc] === target) { count++; rr-=dr; cc-=dc; }
    if (count >= 4) return true;
  }
  return false;
}

function isDraw(board) {
  for (let c=0;c<7;c++) if (board[0][c] === null) return false;
  return true;
}

// Simple heuristic bot:
// 1) If can win this turn, do it
// 2) If player can win next turn, block
// 3) Prefer center, then columns with most potential
function cloneBoard(board) {
  return board.map(row => row.slice());
}
function getValidCols(board) {
  const cols = [];
  for (let c=0;c<7;c++) {
    if (board[0][c] === null) cols.push(c);
  }
  return cols;
}
function simulateMove(board, col, symbol) {
  const b = cloneBoard(board);
  const r = dropDisc(b, col, symbol);
  return { b, r };
}

function botChooseColumn(board, botSymbol, playerSymbol) {
  const valid = getValidCols(board);
  if (valid.length === 0) return -1;

  // 1. Try to win
  for (const c of valid) {
    const { b, r } = simulateMove(board, c, botSymbol);
    if (r !== -1 && checkWin(b, r, c)) return c;
  }
  // 2. Block player
  for (const c of valid) {
    const { b, r } = simulateMove(board, c, playerSymbol);
    if (r !== -1 && checkWin(b, r, c)) return c;
  }
  // 3. Heuristic: prefer center then adjacent
  const order = [3,2,4,1,5,0,6];
  for (const c of order) {
    if (valid.includes(c)) return c;
  }
  return valid[0];
}

// Create a new game
function createGame(p1, p2) {
  const id = uuidv4();
  const board = createBoard();
  const symbols = { [p1]: "R", [p2]: "Y" }; // R = first, Y = second
  const now = Date.now();
  const game = {
    id,
    board,
    players: [p1, p2],
    symbols,
    turnIndex: 0, // p1 starts
    status: "playing", // playing | finished
    winner: null,
    lastMoveAt: now,
    disconnects: {}, // username -> timestamp
    timeouts: {},    // username -> timeoutId
    isBotGame: p2 === "__BOT__"
  };
  games.set(id, game);
  userToGame.set(p1, id);
  userToGame.set(p2, id);
  return game;
}

function endGame(game, winner, reason="win") {
  game.status = "finished";
  game.winner = winner;
  // Update leaderboard
  if (winner && winner !== "__BOT__") {
    leaderboard.set(winner, (leaderboard.get(winner) || 0) + 1);
  }
  // Clear reconnection timeouts
  for (const t of Object.values(game.timeouts)) {
    clearTimeout(t);
  }
}

// Attempt to match a waiting player or start bot after 10s
function enqueueOrMatch(username, socketId) {
  // If another player is waiting, pair immediately
  if (waitingQueue.length > 0) {
    const opponent = waitingQueue.shift();
    const game = createGame(opponent.username, username);
    io.to(opponent.socketId).emit("match_found", { gameId: game.id, opponent: username, you: opponent.username, symbol: game.symbols[opponent.username] });
    io.to(socketId).emit("match_found", { gameId: game.id, opponent: opponent.username, you: username, symbol: game.symbols[username] });
    io.to(opponent.socketId).emit("state", game);
    io.to(socketId).emit("state", game);
    return;
  }
  // else, enqueue and start a 10s timer to launch bot
  const entry = { username, socketId, enqueuedAt: Date.now(), timer: null };
  entry.timer = setTimeout(() => {
    // Still waiting? start bot game
    const idx = waitingQueue.findIndex(w => w.username === username);
    if (idx !== -1) {
      waitingQueue.splice(idx, 1);
      const game = createGame(username, "__BOT__");
      const sock = io.sockets.sockets.get(socketId);
      if (sock) {
        sock.emit("match_found", { gameId: game.id, opponent: "BOT", you: username, symbol: game.symbols[username] });
        sock.emit("state", game);
      }
      // If bot starts second, nothing to do. If bot starts first (rare), make a move.
      // Here human always starts first.
    }
  }, 10000);
  waitingQueue.push(entry);
}

app.use(express.static("public"));

app.get("/leaderboard", (req, res) => {
  const arr = Array.from(leaderboard.entries())
    .map(([username, wins]) => ({ username, wins }))
    .sort((a,b) => b.wins - a.wins)
    .slice(0, 20);
  res.json(arr);
});

io.on("connection", (socket) => {
  socket.on("join", ({ username }) => {
    socket.data.username = username;
    // Rejoin if user has an active game
    const gameId = userToGame.get(username);
    if (gameId) {
      const game = games.get(gameId);
      if (game && game.status === "playing") {
        // cancel forfeit timer if any
        if (game.timeouts[username]) {
          clearTimeout(game.timeouts[username]);
          delete game.timeouts[username];
        }
        game.disconnects[username] = null;
        socket.join(game.id);
        socket.emit("match_found", { gameId: game.id, opponent: game.players.find(p=>p!==username), you: username, symbol: game.symbols[username] });
        io.to(game.id).emit("state", game);
        return;
      }
    }
    // Else enter matchmaking
    enqueueOrMatch(username, socket.id);
  });

  socket.on("move", ({ gameId, col }) => {
    const username = socket.data.username;
    const game = games.get(gameId);
    if (!game || game.status !== "playing") return;

    // validate turn
    const currentPlayer = game.players[game.turnIndex];
    if (username !== currentPlayer) return;

    const symbol = game.symbols[username];
    const row = dropDisc(game.board, col, symbol);
    if (row === -1) return; // invalid column

    game.lastMoveAt = Date.now();

    if (checkWin(game.board, row, col)) {
      endGame(game, username, "win");
      io.to(game.id).emit("state", game);
      return;
    }
    if (isDraw(game.board)) {
      endGame(game, null, "draw");
      io.to(game.id).emit("state", game);
      return;
    }

    // switch turn
    game.turnIndex = 1 - game.turnIndex;
    io.to(game.id).emit("state", game);

    // If bot's turn, make a quick move
    const nextPlayer = game.players[game.turnIndex];
    if (nextPlayer === "__BOT__" && game.status === "playing") {
      setTimeout(() => {
        const botCol = botChooseColumn(game.board, game.symbols["__BOT__"] || "Y", game.symbols[username] || "R");
        const r = dropDisc(game.board, botCol, game.symbols["__BOT__"] || "Y");
        if (r !== -1) {
          if (checkWin(game.board, r, botCol)) {
            endGame(game, "__BOT__", "win");
          } else if (isDraw(game.board)) {
            endGame(game, null, "draw");
          } else {
            game.turnIndex = 1 - game.turnIndex;
          }
        }
        io.to(game.id).emit("state", game);
      }, 300); // quick response
    }
  });

  socket.on("watch", ({ gameId }) => {
    socket.join(gameId);
    const game = games.get(gameId);
    if (game) socket.emit("state", game);
  });

  socket.on("disconnect", () => {
    const username = socket.data.username;
    if (!username) return;

    // Remove from waiting queue if present
    const idx = waitingQueue.findIndex(w => w.username === username);
    if (idx !== -1) {
      const entry = waitingQueue[idx];
      clearTimeout(entry.timer);
      waitingQueue.splice(idx, 1);
      return;
    }

    // If in a game, start 30s reconnection window
    const gameId = userToGame.get(username);
    const game = games.get(gameId);
    if (game && game.status === "playing") {
      game.disconnects[username] = Date.now();
      if (game.timeouts[username]) clearTimeout(game.timeouts[username]);
      game.timeouts[username] = setTimeout(() => {
        // Forfeit after 30s
        const opponent = game.players.find(p => p !== username);
        endGame(game, opponent, "forfeit");
        io.to(game.id).emit("state", game);
      }, 30000);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log("Open http://localhost:3000 to play locally.");
});
