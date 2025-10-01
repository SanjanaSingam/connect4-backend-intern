
const socket = io();
let state = null;
let me = null;
let mySymbol = null;
let gameId = null;

const usernameEl = document.getElementById("username");
const statusEl = document.getElementById("status");
const resultEl = document.getElementById("result");
const boardEl = document.getElementById("board");
const joinBtn = document.getElementById("joinBtn");
const lbBody = document.getElementById("lbBody");

function renderBoard(board) {
  boardEl.innerHTML = "";
  // clickable columns on top
  for (let r=0; r<6; r++) {
    for (let c=0; c<7; c++) {
      const cell = document.createElement("div");
      cell.className = "cell col";
      if (r===0) cell.dataset.col = c;
      const val = board[r][c];
      if (val) cell.classList.add(val);
      boardEl.appendChild(cell);
    }
  }
}

function updateStatus() {
  if (!state) return;
  if (state.status === "finished") {
    if (state.winner === null) {
      resultEl.textContent = "Result: Draw!";
    } else if (state.winner === "__BOT__") {
      resultEl.textContent = "Result: Bot wins 😵";
    } else if (state.winner === me) {
      resultEl.textContent = "Result: You win 🎉";
    } else {
      resultEl.textContent = `Result: ${state.winner} wins`;
    }
    statusEl.textContent = "Game over";
  } else {
    resultEl.textContent = "";
    const turnUser = state.players[state.turnIndex];
    statusEl.textContent = `Your symbol: ${mySymbol || "-"} | Turn: ${turnUser}`;
  }
}

function refreshLeaderboard() {
  fetch("/leaderboard").then(r => r.json()).then(rows => {
    lbBody.innerHTML = "";
    rows.forEach(({username, wins}) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${username}</td><td>${wins}</td>`;
      lbBody.appendChild(tr);
    });
  });
}

boardEl.addEventListener("click", (e) => {
  const col = e.target.dataset?.col;
  if (col == null) return;
  if (!state || state.status !== "playing") return;
  const turnUser = state.players[state.turnIndex];
  if (turnUser !== me) return;
  socket.emit("move", { gameId, col: parseInt(col,10) });
});

joinBtn.addEventListener("click", () => {
  me = usernameEl.value.trim();
  if (!me) { alert("Enter username"); return; }
  socket.emit("join", { username: me });
});

socket.on("match_found", ({ gameId: gid, opponent, you, symbol }) => {
  gameId = gid;
  me = you;
  mySymbol = symbol;
});

socket.on("state", (s) => {
  state = s;
  // join the game room to keep updates flowing
  if (gameId && s.id !== gameId) {
    gameId = s.id;
  }
  renderBoard(state.board);
  updateStatus();
  refreshLeaderboard();
});

// Initial leaderboard
refreshLeaderboard();
