
self.importScripts("./vendor/chess.js");

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

function valueOf(type) {
    return VALUES[type] || 0;
}

function isGameOver(game) {
    if (typeof game.game_over === "function") return game.game_over();
    if (typeof game.isGameOver === "function") return game.isGameOver();
    return false;
}

function isCheckmate(game) {
    if (typeof game.in_checkmate === "function") return game.in_checkmate();
    if (typeof game.isCheckmate === "function") return game.isCheckmate();
    return false;
}

function isDraw(game) {
    if (typeof game.in_draw === "function") return game.in_draw();
    if (typeof game.isDraw === "function") return game.isDraw();
    return false;
}

function isCheck(game) {
    if (typeof game.in_check === "function") return game.in_check();
    if (typeof game.isCheck === "function") return game.isCheck();
    return false;
}

function centerBonus(square) {
    if (!square || square.length < 2) return 0;
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    const df = Math.abs(3.5 - file);
    const dr = Math.abs(3.5 - rank);
    return Math.round(24 - ((df + dr) * 5));
}

function moveScoreBasic(move) {
    let score = 0;
    if (move.san && move.san.includes("#")) score += 100000;
    if (move.san && move.san.includes("+")) score += 750;
    if (move.captured) score += 5000 + valueOf(move.captured) - Math.round(valueOf(move.piece) * 0.25);
    if (move.promotion) score += 7000 + valueOf(move.promotion);
    if (move.flags && (move.flags.includes("k") || move.flags.includes("q"))) score += 140;
    if (move.piece === "n" || move.piece === "b") score += 95;
    if (move.piece === "q") score -= 45;
    score += centerBonus(move.to);
    return score;
}

function evaluate(game) {
    if (isCheckmate(game)) return game.turn() === "b" ? -999999 : 999999;
    if (isDraw(game)) return 0;

    let score = 0;
    const board = game.board();

    for (let r = 0; r < board.length; r++) {
        for (let f = 0; f < board[r].length; f++) {
            const piece = board[r][f];
            if (!piece) continue;

            const square = String.fromCharCode(97 + f) + (8 - r);
            let value = valueOf(piece.type) + centerBonus(square);

            if (piece.type === "p") {
                value += piece.color === "b" ? (7 - r) * 5 : r * 5;
            }

            score += piece.color === "b" ? value : -value;
        }
    }

    const mobility = game.moves({ verbose: true }).length * 2;
    score += game.turn() === "b" ? mobility : -mobility;

    if (isCheck(game)) score += game.turn() === "w" ? 50 : -50;

    return score;
}

function orderMoves(moves) {
    return moves.slice().sort((a, b) => moveScoreBasic(b) - moveScoreBasic(a));
}

function applyMove(game, move) {
    return game.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion || "q"
    });
}

function minimax(game, depth, alpha, beta, deadline, budget) {
    if (Date.now() > deadline) return evaluate(game);
    if (budget.nodes++ >= budget.maxNodes) return evaluate(game);
    if (depth <= 0 || isGameOver(game)) return evaluate(game);

    const moves = orderMoves(game.moves({ verbose: true }));
    if (!moves.length) return evaluate(game);

    const blackToMove = game.turn() === "b";

    if (blackToMove) {
        let best = -Infinity;

        for (const move of moves) {
            const made = applyMove(game, move);
            if (!made) continue;

            const score = minimax(game, depth - 1, alpha, beta, deadline, budget);
            game.undo();

            if (score > best) best = score;
            if (score > alpha) alpha = score;

            if (beta <= alpha) break;
            if (Date.now() > deadline) break;
            if (budget.nodes >= budget.maxNodes) break;
        }

        return best;
    }

    let best = Infinity;

    for (const move of moves) {
        const made = applyMove(game, move);
        if (!made) continue;

        const score = minimax(game, depth - 1, alpha, beta, deadline, budget);
        game.undo();

        if (score < best) best = score;
        if (score < beta) beta = score;

        if (beta <= alpha) break;
        if (Date.now() > deadline) break;
        if (budget.nodes >= budget.maxNodes) break;
    }

    return best;
}

function professorEasyMove(game) {
    const moves = orderMoves(game.moves({ verbose: true }));
    if (!moves.length) return null;

    const mates = moves.filter(m => m.san && m.san.includes("#"));
    if (mates.length && Math.random() < 0.9) return mates[0];

    const captures = moves.filter(m => m.captured);
    const checks = moves.filter(m => m.san && m.san.includes("+"));

    if (captures.length && Math.random() < 0.55) {
        return captures[Math.floor(Math.random() * Math.min(captures.length, 4))];
    }

    if (checks.length && Math.random() < 0.35) {
        return checks[Math.floor(Math.random() * checks.length)];
    }

    const pool = moves.slice(0, Math.min(8, moves.length));
    return pool[Math.floor(Math.random() * pool.length)];
}

function professorMediumMove(game) {
    const moves = orderMoves(game.moves({ verbose: true }));
    if (!moves.length) return null;

    const deadline = Date.now() + 900;
    const budget = { nodes: 0, maxNodes: 5200 };
    const blackToMove = game.turn() === "b";

    let bestMove = moves[0];
    let bestScore = blackToMove ? -Infinity : Infinity;

    for (const move of moves) {
        const made = applyMove(game, move);
        if (!made) continue;

        let score = minimax(game, 1, -Infinity, Infinity, deadline, budget);
        game.undo();

        score += moveScoreBasic(move) * 0.08;

        if (blackToMove && score > bestScore) {
            bestScore = score;
            bestMove = move;
        }

        if (!blackToMove && score < bestScore) {
            bestScore = score;
            bestMove = move;
        }

        if (Date.now() > deadline) break;
        if (budget.nodes >= budget.maxNodes) break;
    }

    return bestMove;
}

function chooseMove(fen, difficulty) {
    const game = new Chess(fen);
    difficulty = String(difficulty || "medium").toLowerCase();

    if (difficulty === "easy") return professorEasyMove(game);
    return professorMediumMove(game);
}

self.onmessage = function (event) {
    const data = event.data || {};

    try {
        const move = chooseMove(data.fen, data.difficulty || "medium");

        self.postMessage({
            id: data.id,
            ok: true,
            engine: data.difficulty === "easy" ? "Professor Easy" : "Professor Medium",
            move: move ? {
                from: move.from,
                to: move.to,
                promotion: move.promotion || "",
                san: move.san || ""
            } : null
        });
    } catch (error) {
        self.postMessage({
            id: data.id,
            ok: false,
            error: String(error && error.message ? error.message : error)
        });
    }
};
