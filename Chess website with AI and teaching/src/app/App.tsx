import { useState, useCallback, useEffect, useRef } from "react";

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

type Color = "w" | "b";
type PieceType = "K" | "Q" | "R" | "B" | "N" | "P";
type Square = { type: PieceType; color: Color } | null;
type Board = Square[][];
type Pos = [number, number];
type Diff = "easy" | "medium" | "hard";
type Screen = "home" | "game" | "lessons";

interface CastleRights { wK: boolean; wQ: boolean; bK: boolean; bQ: boolean; }
interface HistoryEntry { from: Pos; to: Pos; san: string; }

interface GameState {
  board: Board;
  turn: Color;
  castle: CastleRights;
  ep: Pos | null;
  status: "playing" | "check" | "checkmate" | "stalemate";
  capW: PieceType[];
  capB: PieceType[];
  history: HistoryEntry[];
}

interface Lesson {
  id: string;
  emoji: string;
  title: string;
  category: string;
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  description: string;
  steps: string[];
}

// ═══════════════════════════════════════════════════════════════════════════════
// CHESS ENGINE
// ═══════════════════════════════════════════════════════════════════════════════

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"];

function makeBoard(): Board {
  const b: Board = Array(8).fill(null).map(() => Array(8).fill(null));
  const back: PieceType[] = ["R", "N", "B", "Q", "K", "B", "N", "R"];
  for (let c = 0; c < 8; c++) {
    b[0][c] = { type: back[c], color: "b" };
    b[1][c] = { type: "P", color: "b" };
    b[6][c] = { type: "P", color: "w" };
    b[7][c] = { type: back[c], color: "w" };
  }
  return b;
}

function initGame(): GameState {
  return {
    board: makeBoard(),
    turn: "w",
    castle: { wK: true, wQ: true, bK: true, bQ: true },
    ep: null,
    status: "playing",
    capW: [],
    capB: [],
    history: [],
  };
}

function inB(r: number, c: number) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
function opp(color: Color): Color { return color === "w" ? "b" : "w"; }

function pseudoMoves(board: Board, r: number, c: number, ep: Pos | null): Pos[] {
  const piece = board[r][c];
  if (!piece) return [];
  const { type, color } = piece;
  const moves: Pos[] = [];

  const push = (nr: number, nc: number) => {
    if (inB(nr, nc) && board[nr][nc]?.color !== color) moves.push([nr, nc]);
  };
  const slide = (dr: number, dc: number) => {
    let nr = r + dr, nc = c + dc;
    while (inB(nr, nc)) {
      if (board[nr][nc]) { if (board[nr][nc]!.color !== color) moves.push([nr, nc]); break; }
      moves.push([nr, nc]);
      nr += dr; nc += dc;
    }
  };

  if (type === "P") {
    const d = color === "w" ? -1 : 1;
    const start = color === "w" ? 6 : 1;
    if (inB(r + d, c) && !board[r + d][c]) {
      moves.push([r + d, c]);
      if (r === start && !board[r + 2 * d][c]) moves.push([r + 2 * d, c]);
    }
    for (const dc of [-1, 1]) {
      if (inB(r + d, c + dc)) {
        if (board[r + d][c + dc]?.color === opp(color)) moves.push([r + d, c + dc]);
        if (ep && ep[0] === r + d && ep[1] === c + dc) moves.push([r + d, c + dc]);
      }
    }
  } else if (type === "N") {
    [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]].forEach(([dr, dc]) => push(r+dr, c+dc));
  } else if (type === "B") {
    [[-1,-1],[-1,1],[1,-1],[1,1]].forEach(([dr, dc]) => slide(dr, dc));
  } else if (type === "R") {
    [[-1,0],[1,0],[0,-1],[0,1]].forEach(([dr, dc]) => slide(dr, dc));
  } else if (type === "Q") {
    [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]].forEach(([dr, dc]) => slide(dr, dc));
  } else if (type === "K") {
    [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]].forEach(([dr, dc]) => push(r+dr, c+dc));
  }
  return moves;
}

function isAttacked(board: Board, r: number, c: number, byColor: Color): boolean {
  for (let fr = 0; fr < 8; fr++)
    for (let fc = 0; fc < 8; fc++) {
      const p = board[fr][fc];
      if (p?.color === byColor && pseudoMoves(board, fr, fc, null).some(([mr, mc]) => mr === r && mc === c))
        return true;
    }
  return false;
}

function findKing(board: Board, color: Color): Pos | null {
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++)
      if (board[r][c]?.type === "K" && board[r][c]?.color === color) return [r, c];
  return null;
}

function applyMove(board: Board, from: Pos, to: Pos, promo: PieceType = "Q"): Board {
  const nb = board.map(row => [...row]);
  const [fr, fc] = from; const [tr, tc] = to;
  const piece = nb[fr][fc]!;
  if (piece.type === "P" && fc !== tc && !nb[tr][tc]) nb[fr][tc] = null;
  nb[tr][tc] = piece.type === "P" && (tr === 0 || tr === 7) ? { type: promo, color: piece.color } : piece;
  nb[fr][fc] = null;
  if (piece.type === "K") {
    if (tc - fc === 2) { nb[tr][5] = nb[tr][7]; nb[tr][7] = null; }
    if (fc - tc === 2) { nb[tr][3] = nb[tr][0]; nb[tr][0] = null; }
  }
  return nb;
}

function legalMoves(state: GameState, r: number, c: number): Pos[] {
  const piece = state.board[r][c];
  if (!piece || piece.color !== state.turn) return [];

  const legal: Pos[] = [];
  for (const [tr, tc] of pseudoMoves(state.board, r, c, state.ep)) {
    const nb = applyMove(state.board, [r, c], [tr, tc]);
    const k = findKing(nb, piece.color);
    if (k && !isAttacked(nb, k[0], k[1], opp(piece.color))) legal.push([tr, tc]);
  }

  if (piece.type === "K" && !isAttacked(state.board, r, c, opp(piece.color))) {
    const cr = piece.color === "w" ? 7 : 0;
    if (r === cr) {
      const canKS = piece.color === "w" ? state.castle.wK : state.castle.bK;
      const canQS = piece.color === "w" ? state.castle.wQ : state.castle.bQ;
      if (canKS && !state.board[cr][5] && !state.board[cr][6] &&
          !isAttacked(state.board, cr, 5, opp(piece.color)) &&
          !isAttacked(state.board, cr, 6, opp(piece.color)))
        legal.push([cr, 6]);
      if (canQS && !state.board[cr][1] && !state.board[cr][2] && !state.board[cr][3] &&
          !isAttacked(state.board, cr, 2, opp(piece.color)) &&
          !isAttacked(state.board, cr, 3, opp(piece.color)))
        legal.push([cr, 2]);
    }
  }
  return legal;
}

function doMove(state: GameState, from: Pos, to: Pos, promo: PieceType = "Q"): GameState {
  const [fr, fc] = from; const [tr, tc] = to;
  const piece = state.board[fr][fc]!;
  const captured = state.board[tr][tc];
  const nb = applyMove(state.board, from, to, promo);

  const castle = { ...state.castle };
  if (piece.type === "K") {
    if (piece.color === "w") { castle.wK = false; castle.wQ = false; }
    else { castle.bK = false; castle.bQ = false; }
  }
  if (fr === 7 && fc === 7) castle.wK = false;
  if (fr === 7 && fc === 0) castle.wQ = false;
  if (fr === 0 && fc === 7) castle.bK = false;
  if (fr === 0 && fc === 0) castle.bQ = false;
  if (tr === 7 && tc === 7) castle.wK = false;
  if (tr === 7 && tc === 0) castle.wQ = false;
  if (tr === 0 && tc === 7) castle.bK = false;
  if (tr === 0 && tc === 0) castle.bQ = false;

  const ep: Pos | null = piece.type === "P" && Math.abs(tr - fr) === 2 ? [(fr + tr) / 2, fc] : null;
  const nextTurn = opp(state.turn);
  const tempState: GameState = { ...state, board: nb, turn: nextTurn, castle, ep, capW: [], capB: [], history: [], status: "playing" };

  let hasLegal = false;
  outer: for (let rr = 0; rr < 8; rr++)
    for (let cc = 0; cc < 8; cc++) {
      if (nb[rr][cc]?.color === nextTurn && legalMoves(tempState, rr, cc).length > 0) { hasLegal = true; break outer; }
    }

  const k = findKing(nb, nextTurn);
  const inCheck = k ? isAttacked(nb, k[0], k[1], state.turn) : false;
  let status: GameState["status"] = "playing";
  if (!hasLegal) status = inCheck ? "checkmate" : "stalemate";
  else if (inCheck) status = "check";

  const capW = [...state.capW];
  const capB = [...state.capB];
  if (captured) { captured.color === "w" ? capW.push(captured.type) : capB.push(captured.type); }
  if (piece.type === "P" && fc !== tc && !state.board[tr][tc]) {
    piece.color === "w" ? capB.push("P") : capW.push("P");
  }

  const san = `${FILES[fc]}${RANKS[fr]}-${FILES[tc]}${RANKS[tr]}`;
  return { board: nb, turn: nextTurn, castle, ep, status, capW, capB, history: [...state.history, { from, to, san }] };
}

// ═══════════════════════════════════════════════════════════════════════════════
// AI ENGINE
// ═══════════════════════════════════════════════════════════════════════════════

const PIECE_VAL: Record<PieceType, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };

const PST: Record<PieceType, number[][]> = {
  P: [[0,0,0,0,0,0,0,0],[50,50,50,50,50,50,50,50],[10,10,20,30,30,20,10,10],[5,5,10,25,25,10,5,5],[0,0,0,20,20,0,0,0],[5,-5,-10,0,0,-10,-5,5],[5,10,10,-20,-20,10,10,5],[0,0,0,0,0,0,0,0]],
  N: [[-50,-40,-30,-30,-30,-30,-40,-50],[-40,-20,0,0,0,0,-20,-40],[-30,0,10,15,15,10,0,-30],[-30,5,15,20,20,15,5,-30],[-30,0,15,20,20,15,0,-30],[-30,5,10,15,15,10,5,-30],[-40,-20,0,5,5,0,-20,-40],[-50,-40,-30,-30,-30,-30,-40,-50]],
  B: [[-20,-10,-10,-10,-10,-10,-10,-20],[-10,0,0,0,0,0,0,-10],[-10,0,5,10,10,5,0,-10],[-10,5,5,10,10,5,5,-10],[-10,0,10,10,10,10,0,-10],[-10,10,10,10,10,10,10,-10],[-10,5,0,0,0,0,5,-10],[-20,-10,-10,-10,-10,-10,-10,-20]],
  R: [[0,0,0,0,0,0,0,0],[5,10,10,10,10,10,10,5],[-5,0,0,0,0,0,0,-5],[-5,0,0,0,0,0,0,-5],[-5,0,0,0,0,0,0,-5],[-5,0,0,0,0,0,0,-5],[-5,0,0,0,0,0,0,-5],[0,0,0,5,5,0,0,0]],
  Q: [[-20,-10,-10,-5,-5,-10,-10,-20],[-10,0,0,0,0,0,0,-10],[-10,0,5,5,5,5,0,-10],[-5,0,5,5,5,5,0,-5],[0,0,5,5,5,5,0,-5],[-10,5,5,5,5,5,0,-10],[-10,0,5,0,0,0,0,-10],[-20,-10,-10,-5,-5,-10,-10,-20]],
  K: [[-30,-40,-40,-50,-50,-40,-40,-30],[-30,-40,-40,-50,-50,-40,-40,-30],[-30,-40,-40,-50,-50,-40,-40,-30],[-30,-40,-40,-50,-50,-40,-40,-30],[-20,-30,-30,-40,-40,-30,-30,-20],[-10,-20,-20,-20,-20,-20,-20,-10],[20,20,0,0,0,0,20,20],[20,30,10,0,0,10,30,20]],
};

function evalBoard(board: Board): number {
  let s = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = board[r][c];
    if (!p) continue;
    const v = PIECE_VAL[p.type] + PST[p.type][p.color === "b" ? r : 7 - r][c];
    s += p.color === "b" ? v : -v;
  }
  return s;
}

function allMoves(state: GameState): [Pos, Pos][] {
  const moves: [Pos, Pos][] = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++)
    if (state.board[r][c]?.color === state.turn)
      legalMoves(state, r, c).forEach(to => moves.push([[r, c], to]));
  return moves;
}

function minimax(state: GameState, depth: number, alpha: number, beta: number, isMax: boolean): number {
  if (depth === 0) return evalBoard(state.board);
  if (state.status === "checkmate") return isMax ? -25000 - depth : 25000 + depth;
  if (state.status === "stalemate") return 0;
  const moves = allMoves(state);
  if (!moves.length) return evalBoard(state.board);

  if (isMax) {
    let best = -Infinity;
    for (const [f, t] of moves) {
      best = Math.max(best, minimax(doMove(state, f, t), depth - 1, alpha, beta, false));
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const [f, t] of moves) {
      best = Math.min(best, minimax(doMove(state, f, t), depth - 1, alpha, beta, true));
      beta = Math.min(beta, best);
      if (beta <= alpha) break;
    }
    return best;
  }
}

function getBestMove(state: GameState, diff: Diff): [Pos, Pos] | null {
  const moves = allMoves(state);
  if (!moves.length) return null;

  if (diff === "easy") {
    if (Math.random() < 0.55) return moves[Math.floor(Math.random() * moves.length)];
    let best = -Infinity, bestMove = moves[0];
    for (const [f, t] of moves) {
      const v = evalBoard(doMove(state, f, t).board) * (state.turn === "b" ? 1 : -1);
      if (v > best) { best = v; bestMove = [f, t]; }
    }
    return bestMove;
  }

  const depth = diff === "medium" ? 2 : 3;
  const isBlack = state.turn === "b";
  let bestVal = isBlack ? -Infinity : Infinity;
  let bestMove = moves[0];

  for (const [f, t] of moves) {
    const v = minimax(doMove(state, f, t), depth - 1, -Infinity, Infinity, !isBlack);
    if (isBlack ? v > bestVal : v < bestVal) { bestVal = v; bestMove = [f, t]; }
  }
  return bestMove;
}

// ═══════════════════════════════════════════════════════════════════════════════
// TEACHER ENGINE
// ═══════════════════════════════════════════════════════════════════════════════

const PIECE_NAMES: Record<PieceType, string> = { K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight", P: "pawn" };
const sqName = ([r, c]: Pos) => `${FILES[c]}${RANKS[r]}`;

function getHint(before: GameState, after: GameState, from: Pos, to: Pos): string {
  const piece = before.board[from[0]][from[1]];
  if (!piece) return "Keep thinking about your position!";

  const playerColor = piece.color;
  const enemyColor = opp(playerColor);

  if (after.status === "checkmate") return "Brilliant! Checkmate delivered — a perfect finish!";
  if (after.status === "stalemate") return "The game ends in stalemate — be careful not to trap your opponent's king without checkmating!";
  if (after.status === "check") return `Check! You've put the opponent's king in check. Keep the pressure on!`;

  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = after.board[r][c];
    if (p?.color === playerColor && p.type !== "K") {
      if (isAttacked(after.board, r, c, enemyColor) && !isAttacked(after.board, r, c, playerColor)) {
        return `Your ${PIECE_NAMES[p.type]} on ${sqName([r, c])} is now undefended — your opponent could capture it next move! Consider protecting or retreating it.`;
      }
    }
  }

  const positives = [
    `Good ${PIECE_NAMES[piece.type]} move to ${sqName(to)}! Keep developing and controlling key squares.`,
    "Solid move! Always look one step ahead and consider your opponent's best response.",
    "Well played! Think about how to activate your remaining pieces.",
    "Nice move! Remember: control the center, keep your king safe, and coordinate your pieces.",
    `The ${PIECE_NAMES[piece.type]} is well-placed on ${sqName(to)}. Now look for threats and opportunities!`,
  ];
  return positives[Math.floor(Math.random() * positives.length)];
}

// ═══════════════════════════════════════════════════════════════════════════════
// LESSONS DATA
// ═══════════════════════════════════════════════════════════════════════════════

const LESSONS: Lesson[] = [
  {
    id: "fork", emoji: "⚔️", title: "The Fork", category: "Tactics", difficulty: "Beginner",
    description: "A single piece attacks two enemy pieces simultaneously, winning material.",
    steps: [
      "A fork is when one piece attacks two or more of your opponent's pieces at the same time. This forces them to lose one of them.",
      "Knights are the best forking pieces — their unpredictable L-shaped moves make forks very hard to see coming. A knight fork can turn the game around instantly.",
      "Look for 'royal forks': a knight that simultaneously attacks the king and queen. The opponent must deal with the check, losing the queen for free!",
      "To spot fork opportunities: visualize where your knight would land and what squares it would attack from there. Practice this pattern recognition until it becomes instinct.",
    ],
  },
  {
    id: "pin", emoji: "📌", title: "The Pin", category: "Tactics", difficulty: "Beginner",
    description: "Immobilize a piece by threatening the more valuable piece standing behind it.",
    steps: [
      "A pin is when moving a piece would expose a more valuable piece behind it to capture — so it becomes 'pinned' in place.",
      "An absolute pin is when a piece is pinned to the king — it literally cannot move legally, as it would leave the king in check. Use these ruthlessly!",
      "A relative pin is when moving would lose something valuable but is technically legal. These can be broken more easily by the opponent.",
      "How to break a pin: move the piece that was behind it out of the line of attack, interpose a piece to block, or capture the pinning piece. Understanding this helps you exploit pins and escape them.",
    ],
  },
  {
    id: "skewer", emoji: "🗡️", title: "The Skewer", category: "Tactics", difficulty: "Intermediate",
    description: "Attack a valuable piece, force it to move, then capture the weaker piece behind it.",
    steps: [
      "A skewer is the reverse of a pin. You attack a valuable piece — often the king — forcing it to move and exposing a weaker piece behind it.",
      "When the front piece retreats, you capture the piece that was hiding behind it. Unlike a pin, the front piece must move, so you always win material.",
      "The most common skewer involves checking the king with a bishop, rook, or queen — when the king moves to safety, you take the rook or queen that was sheltering behind it.",
      "Look for skewer opportunities whenever enemy pieces are lined up on ranks, files, or diagonals. X-ray attacks are the key concept to master here.",
    ],
  },
  {
    id: "discovery", emoji: "💥", title: "Discovered Attack", category: "Tactics", difficulty: "Intermediate",
    description: "Move one piece to reveal a devastating attack by the piece behind it.",
    steps: [
      "A discovered attack occurs when moving one piece uncovers an attack by a different piece that was hidden behind it.",
      "The power lies in the double threat: the moving piece can create its own threat while simultaneously uncovering a second attack. The opponent can only deal with one at a time.",
      "Discovered checks are the most powerful: the moving piece can go almost anywhere because the opponent must respond to the check first — often losing material in the process.",
      "To find discoveries in your games: look for pieces that are 'X-raying' through one of your own pieces toward enemy targets. Move the blocking piece to unleash the hidden attacker.",
    ],
  },
  {
    id: "scholars", emoji: "🎓", title: "Scholar's Mate", category: "Openings", difficulty: "Beginner",
    description: "The fastest checkmate — 4 moves. Learn to execute it and defend against it.",
    steps: [
      "Scholar's Mate targets f7 (or f2 for Black) — the weakest point in the starting position, defended only by the king. White's attack involves the queen and bishop.",
      "The setup: 1.e4 (control the center), 2.Bc4 (aim the bishop at f7), 3.Qh5 (bring the queen — now threatening 4.Qxf7#, checkmate!)",
      "If Black plays carelessly with 3...Nc6? then 4.Qxf7# is checkmate! The queen on f7 is protected by the bishop on c4 and the king cannot escape.",
      "The essential defense: 3...g6! attacks the queen and neutralizes the threat. After 4.Qf3, Black is fine. The lesson: always watch for early Bc4 + Qh5 attacks, and develop your own pieces to counter threats.",
    ],
  },
  {
    id: "castle", emoji: "🏰", title: "Castling & King Safety", category: "Strategy", difficulty: "Beginner",
    description: "The most important move for king safety. Learn when and how to castle effectively.",
    steps: [
      "Castling is a special move where your king and rook move simultaneously — the king slides two squares toward the rook, and the rook jumps to the square the king passed over. Always castle within the first 10 moves!",
      "Kingside (short) castling: king goes to g1, rook to f1. This is usually faster and safer because only two pieces need to move off the first rank first.",
      "Queenside (long) castling: king goes to c1, rook to d1. The rook becomes very active quickly, but three pieces must move first and the king can be more exposed on the queenside.",
      "You cannot castle if: the king is currently in check, any square the king passes through is attacked, pieces stand between king and rook, or either piece has previously moved. Castle early and keep your king safe!",
    ],
  },
  {
    id: "center", emoji: "🎯", title: "Control the Center", category: "Strategy", difficulty: "Beginner",
    description: "Dominate the four central squares from move one — it is the foundation of chess strategy.",
    steps: [
      "The four central squares (e4, d4, e5, d5) are the most important squares on the board. Pieces in the center control more squares, restrict the opponent, and coordinate better.",
      "Open with 1.e4 or 1.d4 — these are the strongest first moves because they immediately claim central space and open lines for your bishops and queen.",
      "Develop your knights toward the center: Nf3 and Nc3 (or Nf6, Nc6 for Black) are ideal. Remember: 'A knight on the rim is dim!' — edge knights control only 2-4 squares.",
      "After claiming the center, develop your bishops behind the pawn chain, castle your king to safety, and connect your rooks. Central control gives you the initiative — use it to launch your attack!",
    ],
  },
  {
    id: "endgame", emoji: "♟", title: "Basic Endgame Principles", category: "Endgame", difficulty: "Intermediate",
    description: "Learn the key principles for converting advantages in the endgame.",
    steps: [
      "In the endgame, your king transforms from a liability into a powerful attacking piece. Activate it immediately — march it toward the center or the action.",
      "Passed pawns (pawns with no opposing pawns blocking their path to promotion) are incredibly valuable. Push them relentlessly; your opponent must use resources to stop them.",
      "The key endgame rule: king and rook vs. king is always a win. King and pawn vs. king depends on pawn position and king placement. King and bishop/knight vs. king is usually a draw.",
      "The 'opposition' is crucial in king-and-pawn endgames: two kings are in opposition when they face each other with one square between them. Having the opposition lets your king make progress — study this concept to win pawn endgames!",
    ],
  },
];

// ═══════════════════════════════════════════════════════════════════════════════
// CHESS PIECE SYMBOLS (styled Unicode)
// ═══════════════════════════════════════════════════════════════════════════════

const SYM: Record<string, string> = {
  wK: "♔", wQ: "♕", wR: "♖", wB: "♗", wN: "♘", wP: "♙",
  bK: "♚", bQ: "♛", bR: "♜", bB: "♝", bN: "♞", bP: "♟",
};

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════════════════════════════

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [mode, setMode] = useState<"pvp" | "pvc">("pvp");
  const [diff, setDiff] = useState<Diff>("medium");
  const [game, setGame] = useState<GameState>(initGame);
  const [sel, setSel] = useState<Pos | null>(null);
  const [legal, setLegal] = useState<Pos[]>([]);
  const [hint, setHint] = useState("Welcome! I'm Magnus, your chess teacher. Click any piece to see its legal moves highlighted on the board.");
  const [thinking, setThinking] = useState(false);
  const [lastMove, setLastMove] = useState<{ from: Pos; to: Pos } | null>(null);
  const [promo, setPromo] = useState<{ from: Pos; to: Pos } | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [lessonStep, setLessonStep] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  // AI move
  useEffect(() => {
    if (screen !== "game" || mode !== "pvc" || game.turn !== "b") return;
    if (game.status === "checkmate" || game.status === "stalemate") return;
    setThinking(true);
    timerRef.current = setTimeout(() => {
      const mv = getBestMove(game, diff);
      if (mv) {
        const [f, t] = mv;
        const ng = doMove(game, f, t);
        setLastMove({ from: f, to: t });
        setGame(ng);
        if (ng.status === "check") setHint("The computer puts you in check! You must get out of check — your king is in danger.");
        else if (ng.status === "checkmate") setHint("Checkmate! The computer wins this time. Study the position and try again — you'll improve!");
        else setHint("The computer has moved. Now it's your turn — take your time and think carefully about the position.");
      }
      setThinking(false);
    }, 800);
    return () => clearTimeout(timerRef.current);
  }, [game.turn, game.status, mode, screen, diff]);

  const clickSquare = useCallback((r: number, c: number) => {
    if (thinking || game.status === "checkmate" || game.status === "stalemate") return;
    if (mode === "pvc" && game.turn !== "w") return;

    const piece = game.board[r][c];

    if (sel) {
      const isLeg = legal.some(([lr, lc]) => lr === r && lc === c);
      if (isLeg) {
        const movingPiece = game.board[sel[0]][sel[1]]!;
        if (movingPiece.type === "P" && (r === 0 || r === 7)) {
          setPromo({ from: sel, to: [r, c] });
          setSel(null); setLegal([]);
          return;
        }
        const ng = doMove(game, sel, [r, c]);
        setHint(getHint(game, ng, sel, [r, c]));
        setLastMove({ from: sel, to: [r, c] });
        setGame(ng);
        setSel(null); setLegal([]);
        return;
      }
      if (piece?.color === game.turn && !(sel[0] === r && sel[1] === c)) {
        setSel([r, c]);
        const moves = legalMoves(game, r, c);
        setLegal(moves);
        const pn = PIECE_NAMES[piece.type];
        setHint(`${pn.charAt(0).toUpperCase() + pn.slice(1)} selected — ${moves.length} legal move${moves.length !== 1 ? "s" : ""} available. Green dots show valid destinations.`);
        return;
      }
    }

    if (piece?.color === game.turn) {
      setSel([r, c]);
      const moves = legalMoves(game, r, c);
      setLegal(moves);
      const pn = PIECE_NAMES[piece.type];
      setHint(`${pn.charAt(0).toUpperCase() + pn.slice(1)} selected — ${moves.length} legal move${moves.length !== 1 ? "s" : ""} available. Green dots show valid destinations.`);
    } else {
      setSel(null); setLegal([]);
    }
  }, [game, sel, legal, thinking, mode]);

  const doPromo = (type: PieceType) => {
    if (!promo) return;
    const ng = doMove(game, promo.from, promo.to, type);
    setHint(getHint(game, ng, promo.from, promo.to));
    setLastMove({ from: promo.from, to: promo.to });
    setGame(ng);
    setPromo(null);
  };

  const newGame = () => {
    setGame(initGame()); setSel(null); setLegal([]); setLastMove(null); setPromo(null);
    setHint("New game started! Remember: control the center, develop your pieces, and castle to keep your king safe.");
  };

  if (screen === "home") return <HomeScreen setScreen={setScreen} mode={mode} setMode={setMode} diff={diff} setDiff={setDiff} />;
  if (screen === "lessons") return <LessonsScreen setScreen={setScreen} lesson={lesson} setLesson={setLesson} step={lessonStep} setStep={setLessonStep} />;

  const sqSize = 68;

  return (
    <div style={{ minHeight: "100vh", background: "var(--background)", color: "var(--foreground)", display: "flex", flexDirection: "column", fontFamily: "'Inter', sans-serif" }}>
      {/* Header */}
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 24px", borderBottom: "1px solid var(--border)", background: "var(--card)" }}>
        <button onClick={() => setScreen("home")} style={{ fontFamily: "'Cinzel', serif", fontSize: 22, fontWeight: 700, color: "var(--primary)", background: "none", border: "none", cursor: "pointer", letterSpacing: "0.04em", display: "flex", alignItems: "center", gap: 8 }}>
          ♟ ChessMaster
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 13, color: "var(--muted-foreground)", background: "var(--muted)", padding: "4px 12px", borderRadius: 99 }}>
            {mode === "pvc" ? `vs Computer • ${diff.charAt(0).toUpperCase() + diff.slice(1)}` : "Player vs Player"}
          </span>
          <button onClick={() => setScreen("lessons")} style={{ padding: "7px 14px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--secondary)", color: "var(--secondary-foreground)", cursor: "pointer", fontSize: 13, fontFamily: "inherit", fontWeight: 500 }}>📚 Academy</button>
          <button onClick={newGame} style={{ padding: "7px 16px", borderRadius: 9, border: "none", background: "var(--primary)", color: "var(--primary-foreground)", cursor: "pointer", fontSize: 13, fontFamily: "inherit", fontWeight: 600 }}>New Game</button>
        </div>
      </header>

      {/* Main */}
      <div style={{ flex: 1, display: "flex", alignItems: "flex-start", justifyContent: "center", gap: 20, padding: "20px 16px", overflowX: "auto" }}>

        {/* Left Panel */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, width: 176, minWidth: 176, paddingTop: 4 }}>
          <CaptPanel pieces={game.capW} label="Black captured" color="w" />
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 12, flex: 1 }}>
            <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.09em", fontWeight: 600 }}>Move History</div>
            <div style={{ maxHeight: 200, overflowY: "auto", fontSize: 12, fontFamily: "monospace", lineHeight: 2 }}>
              {game.history.length === 0 && <div style={{ color: "var(--muted-foreground)", fontStyle: "italic" }}>No moves yet</div>}
              {game.history.map((h, i) => i % 2 === 0 ? (
                <div key={i} style={{ display: "flex", gap: 6 }}>
                  <span style={{ color: "var(--muted-foreground)", minWidth: 22 }}>{Math.floor(i / 2) + 1}.</span>
                  <span style={{ color: "var(--foreground)" }}>{h.san}</span>
                  {game.history[i + 1] && <span style={{ color: "var(--muted-foreground)" }}>{game.history[i + 1].san}</span>}
                </div>
              ) : null)}
            </div>
          </div>
          <CaptPanel pieces={game.capB} label="White captured" color="b" />
        </div>

        {/* Board */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          {/* Status bar */}
          <div style={{ height: 40, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 6 }}>
            {game.status === "checkmate" && (
              <div style={{ fontFamily: "'Cinzel', serif", fontSize: 20, fontWeight: 700, color: "var(--primary)", textShadow: "0 0 20px rgba(201,168,76,0.4)" }}>
                🏆 {opp(game.turn) === "w" ? "White" : "Black"} wins by Checkmate!
              </div>
            )}
            {game.status === "stalemate" && (
              <div style={{ fontFamily: "'Cinzel', serif", fontSize: 18, fontWeight: 600, color: "var(--muted-foreground)" }}>Stalemate — Draw!</div>
            )}
            {game.status === "check" && (
              <div style={{ fontSize: 17, fontWeight: 700, color: "#ef4444", display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ animation: "pulse 0.8s ease-in-out infinite" }}>⚠️</span> Check! Your king is under attack!
              </div>
            )}
            {game.status === "playing" && (
              <div style={{ fontSize: 14, color: "var(--muted-foreground)", display: "flex", alignItems: "center", gap: 8 }}>
                {thinking
                  ? <><span>🤖</span> Computer is calculating...</>
                  : <><span style={{ fontSize: 16 }}>{game.turn === "w" ? "⬜" : "⬛"}</span> {game.turn === "w" ? "White" : "Black"} to move</>}
              </div>
            )}
          </div>

          <div style={{ position: "relative" }}>
            {/* Rank labels */}
            <div style={{ position: "absolute", left: -22, top: 0, height: "100%", display: "flex", flexDirection: "column" }}>
              {RANKS.map(rk => <div key={rk} style={{ width: 18, flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, color: "var(--muted-foreground)", fontFamily: "monospace" }}>{rk}</div>)}
            </div>
            {/* File labels */}
            <div style={{ position: "absolute", bottom: -20, left: 0, width: "100%", display: "flex" }}>
              {FILES.map(f => <div key={f} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, color: "var(--muted-foreground)", fontFamily: "monospace" }}>{f}</div>)}
            </div>

            {/* Board grid */}
            <div style={{
              display: "grid",
              gridTemplateColumns: `repeat(8, ${sqSize}px)`,
              boxShadow: "0 16px 64px rgba(0,0,0,0.8), 0 0 0 5px #2c1f10, 0 0 0 9px #150f06, 0 0 0 10px rgba(201,168,76,0.15)",
              borderRadius: 3,
              overflow: "hidden",
            }}>
              {game.board.map((row, r) => row.map((sq, c) => {
                const isLight = (r + c) % 2 === 0;
                const isSel = sel?.[0] === r && sel?.[1] === c;
                const isLeg = legal.some(([lr, lc]) => lr === r && lc === c);
                const isCapLeg = isLeg && !!sq;
                const isLastFrom = lastMove?.from[0] === r && lastMove?.from[1] === c;
                const isLastTo = lastMove?.to[0] === r && lastMove?.to[1] === c;

                let bg = isLight ? "#f0d9b5" : "#b58863";
                if (isSel) bg = "#f5f033";
                else if (isLastFrom || isLastTo) bg = isLight ? "#cdd16a" : "#a9a228";

                return (
                  <div
                    key={`${r}-${c}`}
                    onClick={() => clickSquare(r, c)}
                    style={{
                      width: sqSize, height: sqSize,
                      backgroundColor: bg,
                      position: "relative",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      cursor: "pointer",
                      transition: "background-color 0.1s",
                    }}
                  >
                    {/* Legal move dot */}
                    {isLeg && !isCapLeg && (
                      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", zIndex: 1 }}>
                        <div style={{ width: 20, height: 20, borderRadius: "50%", backgroundColor: "rgba(0,0,0,0.18)", boxShadow: "0 0 0 1px rgba(0,0,0,0.06)" }} />
                      </div>
                    )}
                    {/* Capture highlight */}
                    {isCapLeg && (
                      <div style={{ position: "absolute", inset: 0, boxShadow: "inset 0 0 0 5px rgba(0,0,0,0.22)", borderRadius: "50%", pointerEvents: "none", zIndex: 1 }} />
                    )}
                    {/* Piece */}
                    {sq && (
                      <div style={{
                        position: "relative", zIndex: 2,
                        fontSize: 50, lineHeight: 1,
                        userSelect: "none",
                        color: sq.color === "w" ? "#fdf6e3" : "#1a0d02",
                        textShadow: sq.color === "w"
                          ? "0 1px 0 #c8a050, 0 2px 5px rgba(0,0,0,0.6), 0 0 2px rgba(0,0,0,0.85)"
                          : "0 0 1px rgba(255,210,120,0.1), 0 2px 5px rgba(0,0,0,0.85), 0 1px 0 rgba(0,0,0,0.7)",
                        filter: isSel
                          ? "drop-shadow(0 0 10px rgba(255,210,0,0.75)) brightness(1.08)"
                          : "drop-shadow(0 3px 6px rgba(0,0,0,0.5))",
                        transform: isSel ? "scale(1.2) translateY(-4px)" : "scale(1)",
                        transition: "all 0.12s ease",
                      }}>
                        {SYM[`${sq.color}${sq.type}`]}
                      </div>
                    )}
                  </div>
                );
              }))}
            </div>
          </div>
        </div>

        {/* Right Panel — Teacher */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, width: 248, minWidth: 248 }}>
          {/* Teacher card */}
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 14, padding: 16, boxShadow: "0 4px 24px rgba(0,0,0,0.3)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <div style={{ width: 40, height: 40, borderRadius: "50%", background: "linear-gradient(135deg,#c9a84c,#8b6914)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0, boxShadow: "0 2px 8px rgba(201,168,76,0.3)" }}>🎓</div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, fontFamily: "'Cinzel', serif", color: "var(--primary)" }}>Magnus AI</div>
                <div style={{ fontSize: 11, color: "var(--muted-foreground)" }}>Your Chess Teacher</div>
              </div>
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.65, background: "var(--muted)", borderRadius: 10, padding: "10px 12px", color: "var(--foreground)", borderLeft: "3px solid var(--primary)" }}>
              {thinking ? "Hmm... analyzing the position carefully. Chess requires deep thought!" : hint}
            </div>
          </div>

          {/* Difficulty */}
          {mode === "pvc" && (
            <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 14, padding: 14 }}>
              <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.09em", fontWeight: 600 }}>AI Difficulty</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 7 }}>
                {(["easy", "medium", "hard"] as Diff[]).map(d => (
                  <button key={d} onClick={() => setDiff(d)} style={{
                    padding: "8px 4px", borderRadius: 9, border: `2px solid ${diff === d ? "var(--primary)" : "transparent"}`,
                    background: diff === d ? "rgba(201,168,76,0.14)" : "var(--secondary)",
                    color: diff === d ? "var(--primary)" : "var(--secondary-foreground)",
                    cursor: "pointer", fontSize: 11, fontFamily: "inherit", fontWeight: 600, transition: "all 0.15s",
                    textTransform: "capitalize",
                  }}>
                    {d === "easy" ? "🌱" : d === "medium" ? "⚔️" : "🔥"} {d.charAt(0).toUpperCase() + d.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Principles */}
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 14, padding: 14 }}>
            <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.09em", fontWeight: 600 }}>Chess Principles</div>
            {[
              ["🎯", "Control the center (e4, d4)"],
              ["🏰", "Castle within the first 10 moves"],
              ["⚡", "Develop all pieces before attacking"],
              ["👁️", "Always check opponent's threats first"],
              ["⚔️", "Look for forks, pins, and skewers"],
              ["♟", "Passed pawns must be pushed!"],
            ].map(([icon, tip], i) => (
              <div key={i} style={{ display: "flex", gap: 8, marginBottom: 7, fontSize: 12, color: "var(--secondary-foreground)", alignItems: "flex-start" }}>
                <span style={{ flexShrink: 0 }}>{icon}</span>
                <span>{tip}</span>
              </div>
            ))}
          </div>

          {/* Academy button */}
          <button onClick={() => setScreen("lessons")} style={{
            width: "100%", padding: "13px 0", background: "linear-gradient(135deg,#c9a84c,#8b6914)",
            color: "#0d0d14", borderRadius: 12, border: "none", cursor: "pointer",
            fontSize: 14, fontWeight: 700, fontFamily: "'Cinzel', serif", letterSpacing: "0.04em",
            boxShadow: "0 4px 20px rgba(201,168,76,0.25)", transition: "opacity 0.15s",
          }}>
            📚 Open Chess Academy
          </button>
        </div>
      </div>

      {/* Promotion Modal */}
      {promo && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.82)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, backdropFilter: "blur(4px)" }}>
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 20, padding: 28, textAlign: "center", boxShadow: "0 32px 80px rgba(0,0,0,0.9)" }}>
            <div style={{ fontSize: 13, color: "var(--muted-foreground)", marginBottom: 4 }}>Your pawn has reached the last rank!</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 18, fontFamily: "'Cinzel', serif", color: "var(--primary)" }}>Pawn Promotion</div>
            <div style={{ display: "flex", gap: 12 }}>
              {(["Q", "R", "B", "N"] as PieceType[]).map(t => (
                <button key={t} onClick={() => doPromo(t)} style={{
                  width: 70, height: 70, borderRadius: 14, border: "2px solid var(--border)",
                  background: "var(--secondary)", cursor: "pointer", fontSize: 46,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  color: game.turn === "w" ? "#fdf6e3" : "#1a0d02",
                  textShadow: game.turn === "w" ? "0 2px 5px rgba(0,0,0,0.6)" : "0 2px 5px rgba(0,0,0,0.9)",
                  transition: "all 0.12s",
                }}>
                  {SYM[`${game.turn}${t}`]}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 10 }}>
              {(["Q", "R", "B", "N"] as const).map(t => (
                <span key={t} style={{ fontSize: 11, color: "var(--muted-foreground)", width: 70, textAlign: "center" }}>
                  {t === "Q" ? "Queen" : t === "R" ? "Rook" : t === "B" ? "Bishop" : "Knight"}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      <style>{`@keyframes pulse { 0%,100%{opacity:1}50%{opacity:0.5} }`}</style>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SUB-COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

function CaptPanel({ pieces, label, color }: { pieces: PieceType[]; label: string; color: Color }) {
  return (
    <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 12 }}>
      <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.09em", fontWeight: 600 }}>{label}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 2, minHeight: 26 }}>
        {pieces.length === 0 && <span style={{ fontSize: 12, color: "var(--muted-foreground)", fontStyle: "italic" }}>None</span>}
        {[...pieces].sort().map((t, i) => (
          <span key={i} style={{
            fontSize: 22,
            color: color === "w" ? "#fdf6e3" : "#1a0d02",
            textShadow: color === "w" ? "0 1px 3px rgba(0,0,0,0.6)" : "0 1px 3px rgba(0,0,0,0.4)",
            filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))",
          }}>
            {SYM[`${color}${t}`]}
          </span>
        ))}
      </div>
    </div>
  );
}

function HomeScreen({ setScreen, mode, setMode, diff, setDiff }: {
  setScreen: (s: Screen) => void;
  mode: "pvp" | "pvc";
  setMode: (m: "pvp" | "pvc") => void;
  diff: Diff;
  setDiff: (d: Diff) => void;
}) {
  const modes = [
    { key: "pvp" as const, icon: "👥", label: "Player vs Player", desc: "Play against a friend locally" },
    { key: "pvc" as const, icon: "🤖", label: "vs Computer", desc: "Challenge our AI opponent" },
  ];
  const difficulties = [
    { key: "easy" as const, icon: "🌱", label: "Easy", desc: "Perfect for beginners" },
    { key: "medium" as const, icon: "⚔️", label: "Medium", desc: "A worthy challenge" },
    { key: "hard" as const, icon: "🔥", label: "Hard", desc: "Master-level play" },
  ];

  return (
    <div style={{ minHeight: "100vh", background: "var(--background)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 36, padding: 24, fontFamily: "'Inter', sans-serif" }}>
      {/* Hero */}
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 88, marginBottom: 10, filter: "drop-shadow(0 6px 20px rgba(201,168,76,0.45))", lineHeight: 1 }}>♛</div>
        <h1 style={{ fontSize: 52, fontWeight: 900, fontFamily: "'Cinzel', serif", color: "var(--primary)", margin: 0, letterSpacing: "0.05em", textShadow: "0 2px 20px rgba(201,168,76,0.25)" }}>ChessMaster</h1>
        <p style={{ color: "var(--muted-foreground)", fontSize: 16, marginTop: 10, letterSpacing: "0.12em", textTransform: "uppercase", fontWeight: 500 }}>Master the Royal Game</p>
      </div>

      <div style={{ width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Mode */}
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 18, padding: 20 }}>
          <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginBottom: 12, textTransform: "uppercase", letterSpacing: "0.12em", fontWeight: 600 }}>Game Mode</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {modes.map(({ key, icon, label, desc }) => (
              <button key={key} onClick={() => setMode(key)} style={{
                padding: "16px 12px", borderRadius: 13, cursor: "pointer", fontFamily: "inherit",
                border: `2px solid ${mode === key ? "var(--primary)" : "var(--border)"}`,
                background: mode === key ? "rgba(201,168,76,0.1)" : "var(--secondary)",
                color: mode === key ? "var(--primary)" : "var(--secondary-foreground)",
                display: "flex", flexDirection: "column", alignItems: "center", gap: 6, transition: "all 0.18s",
                boxShadow: mode === key ? "0 0 0 1px rgba(201,168,76,0.2), inset 0 0 20px rgba(201,168,76,0.04)" : "none",
              }}>
                <span style={{ fontSize: 30 }}>{icon}</span>
                <span style={{ fontSize: 13, fontWeight: 700 }}>{label}</span>
                <span style={{ fontSize: 11, opacity: 0.7, fontWeight: 400 }}>{desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Difficulty */}
        {mode === "pvc" && (
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 18, padding: 20 }}>
            <div style={{ fontSize: 10, color: "var(--muted-foreground)", marginBottom: 12, textTransform: "uppercase", letterSpacing: "0.12em", fontWeight: 600 }}>AI Difficulty</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              {difficulties.map(({ key, icon, label, desc }) => (
                <button key={key} onClick={() => setDiff(key)} style={{
                  padding: "14px 8px", borderRadius: 13, cursor: "pointer", fontFamily: "inherit",
                  border: `2px solid ${diff === key ? "var(--primary)" : "var(--border)"}`,
                  background: diff === key ? "rgba(201,168,76,0.1)" : "var(--secondary)",
                  color: diff === key ? "var(--primary)" : "var(--secondary-foreground)",
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 5, transition: "all 0.18s",
                  boxShadow: diff === key ? "0 0 0 1px rgba(201,168,76,0.2)" : "none",
                }}>
                  <span style={{ fontSize: 24 }}>{icon}</span>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>{label}</span>
                  <span style={{ fontSize: 10, opacity: 0.65, fontWeight: 400, textAlign: "center" }}>{desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* CTA Buttons */}
        <button onClick={() => setScreen("game")} style={{
          width: "100%", padding: "17px 0",
          background: "linear-gradient(135deg, #d4a843, #8b6014)",
          color: "#0d0d14", borderRadius: 15, border: "none", cursor: "pointer",
          fontSize: 20, fontWeight: 800, fontFamily: "'Cinzel', serif", letterSpacing: "0.06em",
          boxShadow: "0 6px 28px rgba(201,168,76,0.35)", transition: "opacity 0.15s",
        }}>
          ♟ Start Game
        </button>

        <button onClick={() => setScreen("lessons")} style={{
          width: "100%", padding: "15px 0",
          background: "var(--card)", color: "var(--secondary-foreground)",
          borderRadius: 15, border: "1px solid var(--border)", cursor: "pointer",
          fontSize: 15, fontWeight: 600, fontFamily: "inherit", transition: "all 0.15s",
        }}>
          📚 Chess Academy — Learn Tactics & Strategy
        </button>
      </div>

      {/* Feature pills */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", maxWidth: 460 }}>
        {["Move Highlighting", "AI Chess Teacher", "Difficulty Levels", "Promotion Support", "Full Legal Move Validation"].map(f => (
          <span key={f} style={{ fontSize: 11, padding: "4px 10px", borderRadius: 99, border: "1px solid var(--border)", color: "var(--muted-foreground)", background: "var(--muted)" }}>{f}</span>
        ))}
      </div>
    </div>
  );
}

function LessonsScreen({ setScreen, lesson, setLesson, step, setStep }: {
  setScreen: (s: Screen) => void;
  lesson: Lesson | null;
  setLesson: (l: Lesson | null) => void;
  step: number;
  setStep: (s: number) => void;
}) {
  const cats = [...new Set(LESSONS.map(l => l.category))];
  const diffColor = (d: string) => d === "Beginner" ? { bg: "rgba(34,197,94,0.14)", fg: "#22c55e" } : d === "Intermediate" ? { bg: "rgba(234,179,8,0.14)", fg: "#eab308" } : { bg: "rgba(239,68,68,0.14)", fg: "#ef4444" };

  if (lesson) return (
    <div style={{ minHeight: "100vh", background: "var(--background)", padding: "24px", fontFamily: "'Inter', sans-serif" }}>
      <div style={{ maxWidth: 700, margin: "0 auto" }}>
        <button onClick={() => { setLesson(null); setStep(0); }} style={{ background: "none", border: "none", color: "var(--muted-foreground)", cursor: "pointer", fontSize: 14, marginBottom: 20, display: "flex", alignItems: "center", gap: 6 }}>← Back to Academy</button>
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 18, padding: 32, boxShadow: "0 8px 32px rgba(0,0,0,0.4)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <span style={{ fontSize: 36 }}>{lesson.emoji}</span>
            <div>
              <span style={{ fontSize: 11, padding: "3px 10px", borderRadius: 99, fontWeight: 700, background: diffColor(lesson.difficulty).bg, color: diffColor(lesson.difficulty).fg }}>{lesson.difficulty}</span>
              <span style={{ fontSize: 11, color: "var(--muted-foreground)", marginLeft: 10 }}>{lesson.category}</span>
            </div>
          </div>
          <h1 style={{ fontSize: 30, fontWeight: 800, fontFamily: "'Cinzel', serif", color: "var(--primary)", margin: "0 0 8px", letterSpacing: "0.03em" }}>{lesson.title}</h1>
          <p style={{ color: "var(--muted-foreground)", marginBottom: 24, lineHeight: 1.65, fontSize: 14 }}>{lesson.description}</p>

          {/* Progress bar */}
          <div style={{ display: "flex", gap: 5, marginBottom: 20 }}>
            {lesson.steps.map((_, i) => (
              <div key={i} onClick={() => setStep(i)} style={{ flex: 1, height: 5, borderRadius: 99, background: i <= step ? "var(--primary)" : "var(--border)", cursor: "pointer", transition: "background 0.2s" }} />
            ))}
          </div>

          {/* Step content */}
          <div style={{ background: "var(--muted)", borderRadius: 14, padding: "18px 20px", marginBottom: 20, borderLeft: "4px solid var(--primary)" }}>
            <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginBottom: 8, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em" }}>Step {step + 1} of {lesson.steps.length}</div>
            <p style={{ fontSize: 15, lineHeight: 1.75, color: "var(--foreground)", margin: 0 }}>{lesson.steps[step]}</p>
          </div>

          {/* Navigation */}
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0} style={{
              padding: "11px 20px", borderRadius: 11, border: "1px solid var(--border)",
              background: "var(--secondary)", color: "var(--secondary-foreground)",
              cursor: step === 0 ? "not-allowed" : "pointer", opacity: step === 0 ? 0.4 : 1,
              fontSize: 14, fontFamily: "inherit", fontWeight: 500,
            }}>← Previous</button>
            {step < lesson.steps.length - 1
              ? <button onClick={() => setStep(step + 1)} style={{ flex: 1, padding: "11px 20px", borderRadius: 11, border: "none", background: "var(--primary)", color: "var(--primary-foreground)", cursor: "pointer", fontSize: 14, fontFamily: "inherit", fontWeight: 700 }}>Next Step →</button>
              : <button onClick={() => { setLesson(null); setStep(0); setScreen("game"); }} style={{ flex: 1, padding: "11px 20px", borderRadius: 11, border: "none", background: "linear-gradient(135deg,#c9a84c,#8b6014)", color: "#0d0d14", cursor: "pointer", fontSize: 14, fontFamily: "'Cinzel', serif", fontWeight: 800 }}>Apply It — Play Now! ♟</button>
            }
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "var(--background)", padding: "24px", fontFamily: "'Inter', sans-serif" }}>
      <div style={{ maxWidth: 860, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 6 }}>
          <button onClick={() => setScreen("home")} style={{ background: "none", border: "none", color: "var(--muted-foreground)", cursor: "pointer", fontSize: 14 }}>← Home</button>
          <h1 style={{ fontSize: 34, fontWeight: 900, fontFamily: "'Cinzel', serif", color: "var(--primary)", margin: 0 }}>Chess Academy</h1>
        </div>
        <p style={{ color: "var(--muted-foreground)", marginBottom: 32, fontSize: 14 }}>Essential tactics and strategy lessons from your personal chess teacher. Master the fundamentals to elevate your game.</p>

        {cats.map(cat => (
          <div key={cat} style={{ marginBottom: 32 }}>
            <h2 style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)", marginBottom: 12, paddingBottom: 8, borderBottom: "1px solid var(--border)", fontFamily: "'Cinzel', serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>{cat}</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(270px, 1fr))", gap: 12 }}>
              {LESSONS.filter(l => l.category === cat).map(l => (
                <button key={l.id} onClick={() => { setLesson(l); setStep(0); }} style={{
                  background: "var(--card)", border: "1px solid var(--border)", borderRadius: 14, padding: 18,
                  textAlign: "left", cursor: "pointer", transition: "all 0.18s",
                  display: "flex", flexDirection: "column", gap: 8,
                }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ fontSize: 26 }}>{l.emoji}</span>
                      <span style={{ fontSize: 15, fontWeight: 700, color: "var(--foreground)" }}>{l.title}</span>
                    </div>
                    <span style={{ fontSize: 10, padding: "3px 8px", borderRadius: 99, fontWeight: 700, flexShrink: 0, marginLeft: 6, background: diffColor(l.difficulty).bg, color: diffColor(l.difficulty).fg }}>{l.difficulty}</span>
                  </div>
                  <p style={{ fontSize: 12, color: "var(--muted-foreground)", margin: 0, lineHeight: 1.55 }}>{l.description}</p>
                  <div style={{ fontSize: 12, color: "var(--primary)", fontWeight: 600 }}>{l.steps.length} steps →</div>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
