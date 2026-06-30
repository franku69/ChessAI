
self.importScripts("./vendor/chess.js");

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 10000000;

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

function value(type) {
    return VALUES[type] || 0;
}

function applyMove(game, move) {
    return game.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion || "q"
    });
}

function findMateInOne(game) {
    const legal = game.moves({ verbose: true });
    for (const move of legal) {
        const made = applyMove(game, move);
        if (!made) continue;
        const mate = isCheckmate(game);
        game.undo();
        if (mate) return move;
    }
    return null;
}

function scoreMove(game, move) {
    let s = 0;

    const made = applyMove(game, move);
    if (made) {
        if (isCheckmate(game)) s += MATE;
        if (isCheck(game)) s += 1500;
        game.undo();
    }

    if (move.san && move.san.includes("#")) s += MATE;
    if (move.san && move.san.includes("+")) s += 1500;
    if (move.captured) s += 3000 + value(move.captured) * 8 - value(move.piece);
    if (move.promotion) s += 9000 + value(move.promotion);
    if (move.flags && (move.flags.includes("k") || move.flags.includes("q"))) s += 500;
    if (move.piece === "n" || move.piece === "b") s += 120;

    return s;
}

function evaluate(game) {
    if (isCheckmate(game)) return game.turn() === "b" ? -MATE : MATE;
    if (isDraw(game)) return 0;

    let score = 0;
    const board = game.board();

    for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
            const p = board[r][f];
            if (!p) continue;
            let v = value(p.type);
            if (p.type === "p") v += p.color === "b" ? (7 - r) * 6 : r * 6;
            score += p.color === "b" ? v : -v;
        }
    }

    if (isCheck(game)) score += game.turn() === "w" ? 400 : -400;

    return score;
}

function orderMoves(game) {
    return game.moves({ verbose: true }).sort((a, b) => scoreMove(game, b) - scoreMove(game, a));
}

function minimax(game, depth, alpha, beta, deadline) {
    if (Date.now() > deadline) return evaluate(game);
    if (depth <= 0 || isCheckmate(game) || isDraw(game)) return evaluate(game);

    const moves = orderMoves(game);
    if (!moves.length) return evaluate(game);

    const black = game.turn() === "b";

    if (black) {
        let best = -Infinity;
        for (const move of moves) {
            const made = applyMove(game, move);
            if (!made) continue;
            const score = minimax(game, depth - 1, alpha, beta, deadline);
            game.undo();
            best = Math.max(best, score);
            alpha = Math.max(alpha, score);
            if (beta <= alpha || Date.now() > deadline) break;
        }
        return best;
    } else {
        let best = Infinity;
        for (const move of moves) {
            const made = applyMove(game, move);
            if (!made) continue;
            const score = minimax(game, depth - 1, alpha, beta, deadline);
            game.undo();
            best = Math.min(best, score);
            beta = Math.min(beta, score);
            if (beta <= alpha || Date.now() > deadline) break;
        }
        return best;
    }
}

function chooseMove(fen, difficulty) {
    const game = new Chess(fen);

    const mate = findMateInOne(game);
    if (mate) return mate;

    const moves = orderMoves(game);
    if (!moves.length) return null;

    const depth = difficulty === "easy" ? 2 : 3;
    const deadline = Date.now() + (difficulty === "easy" ? 700 : 1400);
    const black = game.turn() === "b";

    let bestMove = moves[0];
    let bestScore = black ? -Infinity : Infinity;

    for (const move of moves) {
        const made = applyMove(game, move);
        if (!made) continue;

        const score = minimax(game, depth - 1, -Infinity, Infinity, deadline);
        game.undo();

        if (black && score > bestScore) {
            bestScore = score;
            bestMove = move;
        }

        if (!black && score < bestScore) {
            bestScore = score;
            bestMove = move;
        }

        if (Date.now() > deadline) break;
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
            engine: "Fallback Search",
            move: move ? {
                from: move.from,
                to: move.to,
                promotion: move.promotion || "",
                san: move.san || ""
            } : null
        });
    } catch (e) {
        self.postMessage({
            id: data.id,
            ok: false,
            error: String(e && e.message ? e.message : e)
        });
    }
};
