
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

    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;

    const df = Math.abs(3.5 - file);
    const dr = Math.abs(3.5 - rank);

    return Math.round(24 - ((df + dr) * 5));
}

function findKingSquare(game, color) {
    const board = game.board();

    for (let r = 0; r < board.length; r++) {
        for (let f = 0; f < board[r].length; f++) {
            const piece = board[r][f];
            if (piece && piece.type === "k" && piece.color === color) {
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

function moveIsMate(game, move) {
    const made = applyMove(game, move);
    if (!made) return false;

    const mate = isCheckmate(game);
    game.undo();

    return mate;
}

function findMateInOne(game) {
    const moves = game.moves({ verbose: true });

    for (const move of moves) {
        if (moveIsMate(game, move)) return move;
    }

    return null;
}

function givesCheck(game, move) {
    const made = applyMove(game, move);
    if (!made) return false;

    const check = isCheck(game);
    game.undo();

    return check;
}

function kingPressureBonus(game, move) {
    const us = game.turn();
    const enemy = us === "b" ? "w" : "b";
    const enemyKing = findKingSquare(game, enemy);

    if (!enemyKing) return 0;

    const distAfter = squareDistance(move.to, enemyKing);
    const distBefore = squareDistance(move.from, enemyKing);

    let score = 0;

    // Prefer moving pieces toward the enemy king.
    score += Math.max(0, 7 - distAfter) * 90;

    // Bonus if the move gets closer.
    if (distAfter < distBefore) score += 180;

    // Queen/rook/bishop/knight pressure near king.
    if (["q", "r", "b", "n"].includes(move.piece) && distAfter <= 3) {
        score += 260;
    }

    // Pawns near king are useful but not as much.
    if (move.piece === "p" && distAfter <= 2) {
        score += 120;
    }

    return score;
}

function moveScoreBasic(game, move) {
    let score = 0;

    if (moveIsMate(game, move)) score += 10000000;
    if (move.san && move.san.includes("#")) score += 10000000;

    if (givesCheck(game, move) || (move.san && move.san.includes("+"))) {
        score += 3600;
    }

    if (move.captured) {
        score += 5200 + valueOf(move.captured) - Math.round(valueOf(move.piece) * 0.18);
    }

    if (move.promotion) {
        score += 8500 + valueOf(move.promotion);
    }

    if (move.flags && (move.flags.includes("k") || move.flags.includes("q"))) {
        score += 450;
    }

    if (move.piece === "n" || move.piece === "b") {
        score += 120;
    }

    if (move.piece === "q") {
        score -= 25;
    }

    score += centerBonus(move.to);
    score += kingPressureBonus(game, move);

    return score;
}

function evaluate(game) {
    if (isCheckmate(game)) return game.turn() === "b" ? -9999999 : 9999999;
    if (isDraw(game)) return 0;

    let score = 0;
    const board = game.board();

    const whiteKing = findKingSquare(game, "w");
    const blackKing = findKingSquare(game, "b");

    for (let r = 0; r < board.length; r++) {
        for (let f = 0; f < board[r].length; f++) {
            const piece = board[r][f];
            if (!piece) continue;

            const square = String.fromCharCode(97 + f) + (8 - r);
            let value = valueOf(piece.type) + centerBonus(square);

            if (piece.type === "p") {
                value += piece.color === "b" ? (7 - r) * 5 : r * 5;
            }

            // King pressure evaluation.
            if (piece.color === "b" && whiteKing) {
                value += Math.max(0, 7 - squareDistance(square, whiteKing)) * 22;
            }

            if (piece.color === "w" && blackKing) {
                value += Math.max(0, 7 - squareDistance(square, blackKing)) * 22;
            }

            score += piece.color === "b" ? value : -value;
        }
    }

    const moves = game.moves({ verbose: true });
    const mobility = moves.length * 2;
    score += game.turn() === "b" ? mobility : -mobility;

    if (isCheck(game)) {
        score += game.turn() === "w" ? 600 : -600;
    }

    return score;
}

function orderMoves(game, moves) {
    return moves.slice().sort((a, b) => moveScoreBasic(game, b) - moveScoreBasic(game, a));
}

function minimax(game, depth, alpha, beta, deadline, budget) {
    if (Date.now() > deadline) return evaluate(game);
    if (budget.nodes++ >= budget.maxNodes) return evaluate(game);
    if (depth <= 0 || isGameOver(game)) return evaluate(game);

    const moves = orderMoves(game, game.moves({ verbose: true }));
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
    const mate = findMateInOne(game);
    if (mate) return mate;

    const moves = orderMoves(game, game.moves({ verbose: true }));
    if (!moves.length) return null;

    const checks = moves.filter(m => givesCheck(game, m) || (m.san && m.san.includes("+")));
    const captures = moves.filter(m => m.captured);
    const kingAttack = moves.filter(m => kingPressureBonus(game, m) >= 300);

    if (checks.length && Math.random() < 0.70) {
        return checks[Math.floor(Math.random() * Math.min(checks.length, 3))];
    }

    if (captures.length && Math.random() < 0.60) {
        return captures[Math.floor(Math.random() * Math.min(captures.length, 4))];
    }

    if (kingAttack.length && Math.random() < 0.55) {
        return kingAttack[Math.floor(Math.random() * Math.min(kingAttack.length, 5))];
    }

    const pool = moves.slice(0, Math.min(7, moves.length));
    return pool[Math.floor(Math.random() * pool.length)];
}

function professorMediumMove(game) {
    const mate = findMateInOne(game);
    if (mate) return mate;

    const moves = orderMoves(game, game.moves({ verbose: true }));
    if (!moves.length) return null;

    const deadline = Date.now() + 1200;
    const budget = { nodes: 0, maxNodes: 9000 };
    const blackToMove = game.turn() === "b";

    let bestMove = moves[0];
    let bestScore = blackToMove ? -Infinity : Infinity;

    for (const move of moves) {
        const made = applyMove(game, move);
        if (!made) continue;

        let score = minimax(game, 2, -Infinity, Infinity, deadline, budget);

        game.undo();

        score += moveScoreBasic(game, move) * 0.18;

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
            engine: data.difficulty === "easy" ? "Professor Easy Mate Focus" : "Professor Medium Mate Focus",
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
