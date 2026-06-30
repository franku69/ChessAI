
self.importScripts("./vendor/chess.js");

const VALUES = {
    p: 100,
    n: 320,
    b: 330,
    r: 500,
    q: 900,
    k: 0
};

function valueOf(type) {
    return VALUES[type] || 0;
}

function isGameOver(game) {
    return game.game_over && game.game_over();
}

function isCheckmate(game) {
    return game.in_checkmate && game.in_checkmate();
}

function isDraw(game) {
    return game.in_draw && game.in_draw();
}

function squareCenterBonus(square) {
    if (!square || square.length < 2) return 0;

    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;

    const df = Math.abs(3.5 - file);
    const dr = Math.abs(3.5 - rank);

    return Math.round(18 - ((df + dr) * 4));
}

function pieceDevelopmentBonus(piece, square) {
    if (!piece || !square) return 0;

    const type = piece.type;
    const color = piece.color;

    if (type === "n" || type === "b") {
        if (color === "w" && !["b1", "g1", "c1", "f1"].includes(square)) return 18;
        if (color === "b" && !["b8", "g8", "c8", "f8"].includes(square)) return 18;
    }

    if (type === "q") {
        if (color === "w" && square !== "d1") return -8;
        if (color === "b" && square !== "d8") return -8;
    }

    return 0;
}

function evaluate(game) {
    if (isCheckmate(game)) {
        return game.turn() === "b" ? -999999 : 999999;
    }

    if (isDraw(game)) return 0;

    let score = 0;
    const board = game.board();

    for (let r = 0; r < board.length; r++) {
        for (let f = 0; f < board[r].length; f++) {
            const piece = board[r][f];
            if (!piece) continue;

            const square = String.fromCharCode(97 + f) + (8 - r);
            let v = valueOf(piece.type);

            v += squareCenterBonus(square);
            v += pieceDevelopmentBonus(piece, square);

            if (piece.color === "b") score += v;
            else score -= v;
        }
    }

    if (game.in_check && game.in_check()) {
        score += game.turn() === "w" ? 45 : -45;
    }

    return score;
}

function moveOrderingScore(move) {
    let score = 0;

    if (move.captured) score += 1000 + valueOf(move.captured) - valueOf(move.piece);
    if (move.promotion) score += 800;
    if (move.san && move.san.includes("+")) score += 120;
    if (move.san && move.san.includes("#")) score += 9999;

    score += squareCenterBonus(move.to);

    return score;
}

function orderMoves(moves) {
    return moves.slice().sort((a, b) => moveOrderingScore(b) - moveOrderingScore(a));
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
    } else {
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
}

function chooseMove(fen, difficulty) {
    const game = new Chess(fen);
    const moves = orderMoves(game.moves({ verbose: true }));

    if (!moves.length) return null;

    if (difficulty === "easy") {
        const captures = moves.filter(m => m.captured);
        const pool = captures.length ? captures : moves;
        return pool[Math.floor(Math.random() * Math.min(pool.length, 5))];
    }

    const isHard = difficulty === "hard";

    const depth = isHard ? 3 : 2;
    const timeMs = isHard ? 950 : 320;
    const maxNodes = isHard ? 9000 : 2200;

    const deadline = Date.now() + timeMs;
    const budget = { nodes: 0, maxNodes };

    const blackToMove = game.turn() === "b";

    let bestMove = moves[0];
    let bestScore = blackToMove ? -Infinity : Infinity;

    for (const move of moves) {
        const made = applyMove(game, move);
        if (!made) continue;

        const score = minimax(game, depth - 1, -Infinity, Infinity, deadline, budget);
        game.undo();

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

self.onmessage = function (event) {
    const data = event.data || {};

    try {
        const move = chooseMove(data.fen, data.difficulty || "medium");

        self.postMessage({
            id: data.id,
            ok: true,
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
