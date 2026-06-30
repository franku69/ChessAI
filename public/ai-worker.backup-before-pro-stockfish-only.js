
self.importScripts("./vendor/chess.js");

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 10000000;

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

function squareToCoords(square) {
    return {
        file: square.charCodeAt(0) - 97,
        rank: Number(square[1]) - 1
    };
}

function squareDistance(a, b) {
    if (!a || !b) return 8;
    const A = squareToCoords(a);
    const B = squareToCoords(b);
    return Math.max(Math.abs(A.file - B.file), Math.abs(A.rank - B.rank));
}

function centerBonus(square) {
    if (!square || square.length < 2) return 0;
    const c = squareToCoords(square);
    const df = Math.abs(3.5 - c.file);
    const dr = Math.abs(3.5 - c.rank);
    return Math.round(28 - ((df + dr) * 6));
}

function findKingSquare(game, color) {
    const board = game.board();

    for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
            const p = board[r][f];
            if (p && p.type === "k" && p.color === color) {
                return String.fromCharCode(97 + f) + (8 - r);
            }
        }
    }

    return "";
}

function applyMove(game, move) {
    return game.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion || "q"
    });
}

function terminalScore(game, rootColor, ply) {
    if (isCheckmate(game)) {
        return game.turn() === rootColor ? -MATE + ply : MATE - ply;
    }

    if (isDraw(game)) return 0;

    return null;
}

function moveGivesMate(game, move) {
    const made = applyMove(game, move);
    if (!made) return false;
    const mate = isCheckmate(game);
    game.undo();
    return mate;
}

function moveGivesCheck(game, move) {
    const made = applyMove(game, move);
    if (!made) return false;
    const check = isCheck(game);
    game.undo();
    return check;
}

function findMateInOne(game) {
    const moves = game.moves({ verbose: true });
    for (const move of moves) {
        if (moveGivesMate(game, move)) return move;
    }
    return null;
}

function attackedAfterMovePenalty(game, move) {
    const made = applyMove(game, move);
    if (!made) return 0;

    const movedValue = valueOf(move.promotion || move.piece);
    let worstPenalty = 0;

    const replies = game.moves({ verbose: true });
    for (const reply of replies) {
        if (reply.to === move.to && reply.captured) {
            const replyValue = valueOf(reply.piece);
            const penalty = Math.max(0, movedValue - replyValue * 0.35);
            worstPenalty = Math.max(worstPenalty, penalty);
        }
    }

    game.undo();

    return worstPenalty;
}

function movePressure(game, move) {
    const enemy = game.turn() === "b" ? "w" : "b";
    const enemyKing = findKingSquare(game, enemy);

    if (!enemyKing) return 0;

    const before = squareDistance(move.from, enemyKing);
    const after = squareDistance(move.to, enemyKing);

    let score = 0;

    if (after < before) score += 120;
    score += Math.max(0, 7 - after) * 55;

    if (["q", "r", "b", "n"].includes(move.piece) && after <= 3) score += 120;
    if (move.piece === "p" && after <= 2) score += 55;

    return score;
}

function openingDevelopmentBonus(move) {
    let score = 0;

    if ((move.piece === "n" || move.piece === "b") &&
        ["b8", "g8", "c8", "f8", "b1", "g1", "c1", "f1"].includes(move.from)) {
        score += 140;
    }

    if (move.flags && (move.flags.includes("k") || move.flags.includes("q"))) {
        score += 350;
    }

    if (move.piece === "q") score -= 70;

    return score;
}

function staticMoveScore(game, move) {
    let score = 0;

    if (moveGivesMate(game, move)) score += MATE;
    if (move.san && move.san.includes("#")) score += MATE;

    if (moveGivesCheck(game, move) || (move.san && move.san.includes("+"))) {
        score += 950;
    }

    if (move.captured) {
        score += 2400 + valueOf(move.captured) * 8 - valueOf(move.piece);
    }

    if (move.promotion) {
        score += 7000 + valueOf(move.promotion);
    }

    score += centerBonus(move.to) * 7;
    score += movePressure(game, move);
    score += openingDevelopmentBonus(move);

    score -= attackedAfterMovePenalty(game, move) * 1.8;

    return score;
}

function evaluate(game, rootColor) {
    const terminal = terminalScore(game, rootColor, 0);
    if (terminal !== null) return terminal;

    const board = game.board();
    const whiteKing = findKingSquare(game, "w");
    const blackKing = findKingSquare(game, "b");

    let blackScore = 0;
    let whiteScore = 0;

    for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
            const piece = board[r][f];
            if (!piece) continue;

            const square = String.fromCharCode(97 + f) + (8 - r);
            let value = valueOf(piece.type);

            value += centerBonus(square) * 3;

            if (piece.type === "p") {
                value += piece.color === "b" ? (7 - r) * 8 : r * 8;
            }

            if (piece.type === "n" || piece.type === "b") {
                if (piece.color === "w" && !["b1", "g1", "c1", "f1"].includes(square)) value += 40;
                if (piece.color === "b" && !["b8", "g8", "c8", "f8"].includes(square)) value += 40;
            }

            if (piece.color === "b") {
                if (whiteKing) value += Math.max(0, 7 - squareDistance(square, whiteKing)) * 15;
                blackScore += value;
            } else {
                if (blackKing) value += Math.max(0, 7 - squareDistance(square, blackKing)) * 15;
                whiteScore += value;
            }
        }
    }

    const mobility = game.moves({ verbose: true }).length * 4;

    if (game.turn() === "b") blackScore += mobility;
    else whiteScore += mobility;

    if (isCheck(game)) {
        if (game.turn() === "w") blackScore += 450;
        else whiteScore += 450;
    }

    const scoreForBlack = blackScore - whiteScore;
    return rootColor === "b" ? scoreForBlack : -scoreForBlack;
}

function orderMoves(game, moves) {
    return moves
        .slice()
        .sort((a, b) => staticMoveScore(game, b) - staticMoveScore(game, a));
}

function quiescence(game, alpha, beta, deadline, budget, rootColor) {
    if (Date.now() > deadline || budget.nodes++ >= budget.maxNodes) {
        return evaluate(game, rootColor);
    }

    let standPat = evaluate(game, rootColor);

    if (standPat >= beta) return beta;
    if (alpha < standPat) alpha = standPat;

    const noisy = orderMoves(
        game,
        game.moves({ verbose: true }).filter(m =>
            m.captured ||
            m.promotion ||
            (m.san && (m.san.includes("+") || m.san.includes("#")))
        )
    );

    for (const move of noisy) {
        const made = applyMove(game, move);
        if (!made) continue;

        const score = -quiescence(game, -beta, -alpha, deadline, budget, rootColor);

        game.undo();

        if (score >= beta) return beta;
        if (score > alpha) alpha = score;

        if (Date.now() > deadline || budget.nodes >= budget.maxNodes) break;
    }

    return alpha;
}

function negamax(game, depth, alpha, beta, deadline, budget, rootColor, ply) {
    const terminal = terminalScore(game, rootColor, ply);
    if (terminal !== null) return terminal;

    if (Date.now() > deadline || budget.nodes++ >= budget.maxNodes) {
        return evaluate(game, rootColor);
    }

    if (depth <= 0) {
        return quiescence(game, alpha, beta, deadline, budget, rootColor);
    }

    const moves = orderMoves(game, game.moves({ verbose: true }));
    if (!moves.length) return evaluate(game, rootColor);

    let best = -Infinity;

    for (const move of moves) {
        const made = applyMove(game, move);
        if (!made) continue;

        const score = -negamax(game, depth - 1, -beta, -alpha, deadline, budget, rootColor, ply + 1);

        game.undo();

        if (score > best) best = score;
        if (score > alpha) alpha = score;

        if (alpha >= beta) break;
        if (Date.now() > deadline || budget.nodes >= budget.maxNodes) break;
    }

    return best;
}

function chooseSearchMove(game, difficulty) {
    const mate = findMateInOne(game);
    if (mate) return mate;

    difficulty = String(difficulty || "medium").toLowerCase();

    const rootColor = game.turn();

    let depth = 2;
    let timeMs = 700;
    let maxNodes = 9000;
    let randomTop = 2;

    if (difficulty === "medium") {
        depth = 3;
        timeMs = 1600;
        maxNodes = 30000;
        randomTop = 1;
    }

    const deadline = Date.now() + timeMs;
    const budget = { nodes: 0, maxNodes };

    const moves = orderMoves(game, game.moves({ verbose: true }));
    if (!moves.length) return null;

    let scored = [];

    for (const move of moves) {
        const made = applyMove(game, move);
        if (!made) continue;

        let score = -negamax(game, depth - 1, -Infinity, Infinity, deadline, budget, rootColor, 1);
        game.undo();

        score += staticMoveScore(game, move) * 0.03;

        scored.push({ move, score });

        if (Date.now() > deadline || budget.nodes >= budget.maxNodes) break;
    }

    if (!scored.length) return moves[0];

    scored.sort((a, b) => b.score - a.score);

    if (difficulty === "easy") {
        // Easy is no longer dumb random. It chooses from the best few only.
        const best = scored[0].score;
        const close = scored.filter(x => x.score >= best - 180).slice(0, randomTop + 1);
        return close[Math.floor(Math.random() * close.length)].move;
    }

    return scored[0].move;
}

function chooseMove(fen, difficulty) {
    const game = new Chess(fen);
    difficulty = String(difficulty || "medium").toLowerCase();

    if (difficulty === "easy") return chooseSearchMove(game, "easy");
    return chooseSearchMove(game, "medium");
}

self.onmessage = function (event) {
    const data = event.data || {};

    try {
        const move = chooseMove(data.fen, data.difficulty || "medium");

        self.postMessage({
            id: data.id,
            ok: true,
            engine: data.difficulty === "easy" ? "Easy Search 500+" : "Medium Search 900+",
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
