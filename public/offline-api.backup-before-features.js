(function () {
    "use strict";

    console.log("CHESSAI OFFLINE API WITH DIFFICULTY ACTIVE");
    window.CHESSAI_OFFLINE_API_READY = true;

    const HISTORY_KEY = "chessai_mobile_offline_history_v4";
    const DIFFICULTY_KEY = "chessai_difficulty_v1";
    const originalFetch = window.fetch.bind(window);

    const PIECE_VALUE = {
        p: 100,
        n: 320,
        b: 330,
        r: 500,
        q: 900,
        k: 0
    };

    function makeResponse(data, status = 200) {
        return new Response(JSON.stringify(data), {
            status,
            headers: { "Content-Type": "application/json" }
        });
    }

    function getPath(input) {
        try {
            const raw = typeof input === "string" ? input : input.url;
            return new URL(raw, window.location.href).pathname.toLowerCase();
        } catch (_) {
            return "";
        }
    }

    function getChess() {
        return window.Chess || globalThis.Chess;
    }

    function normalizeDifficulty(value) {
        value = String(value || "").toLowerCase();
        if (value === "easy" || value === "medium" || value === "hard") return value;
        return localStorage.getItem(DIFFICULTY_KEY) || "medium";
    }

    function loadHistory() {
        try {
            const raw = localStorage.getItem(HISTORY_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function saveHistory(history) {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    }

    function clearHistory() {
        localStorage.removeItem(HISTORY_KEY);
    }

    function buildGame(history) {
        const Chess = getChess();
        const game = new Chess();

        for (const moveStr of history) {
            if (!moveStr || moveStr.length < 4) continue;

            const from = moveStr.slice(0, 2).toLowerCase();
            const to = moveStr.slice(2, 4).toLowerCase();

            const moved = game.move({
                from,
                to,
                promotion: "q"
            });

            if (!moved) {
                clearHistory();
                return new Chess();
            }
        }

        return game;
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

    function randomChoice(items) {
        return items[Math.floor(Math.random() * items.length)];
    }

    function pieceValue(type) {
        return PIECE_VALUE[type] || 0;
    }

    function centerBonus(square) {
        const file = square.charCodeAt(0) - 97;
        const rank = Number(square[1]) - 1;
        const dx = Math.abs(3.5 - file);
        const dy = Math.abs(3.5 - rank);
        return Math.max(0, 14 - (dx + dy) * 4);
    }

    function evaluate(game) {
        if (isCheckmate(game)) {
            return game.turn() === "w" ? 999999 : -999999;
        }

        if (isDraw(game)) return 0;

        let score = 0;
        const board = game.board();

        for (let r = 0; r < 8; r++) {
            for (let f = 0; f < 8; f++) {
                const piece = board[r][f];
                if (!piece) continue;

                const file = String.fromCharCode(97 + f);
                const rank = 8 - r;
                const square = file + rank;

                let value = pieceValue(piece.type);
                value += centerBonus(square);

                if (piece.type === "p") {
                    value += piece.color === "b" ? (7 - r) * 4 : r * 4;
                }

                score += piece.color === "b" ? value : -value;
            }
        }

        const legalMoves = game.moves({ verbose: true });
        const mobility = legalMoves.length * 2;
        score += game.turn() === "b" ? mobility : -mobility;

        if (isCheck(game)) {
            score += game.turn() === "w" ? 35 : -35;
        }

        return score;
    }

    function orderMoves(moves) {
        return moves.slice().sort((a, b) => {
            const scoreMove = (m) => {
                let s = 0;
                if (m.captured) s += 1000 + pieceValue(m.captured) - pieceValue(m.piece || "p");
                if (m.promotion) s += pieceValue(m.promotion);
                if (m.san && m.san.includes("+")) s += 80;
                if (m.san && m.san.includes("#")) s += 99999;
                return s;
            };
            return scoreMove(b) - scoreMove(a);
        });
    }

    function applyMove(game, move) {
        return game.move({
            from: move.from,
            to: move.to,
            promotion: move.promotion || "q"
        });
    }

    function minimax(game, depth, alpha, beta, deadline) {
        if (Date.now() > deadline) return evaluate(game);
        if (depth <= 0 || isGameOver(game)) return evaluate(game);

        const moves = orderMoves(game.moves({ verbose: true }));
        if (!moves.length) return evaluate(game);

        const blackToMove = game.turn() === "b";

        if (blackToMove) {
            let best = -Infinity;

            for (const move of moves) {
                const result = applyMove(game, move);
                if (!result) continue;

                const score = minimax(game, depth - 1, alpha, beta, deadline);
                game.undo();

                if (score > best) best = score;
                if (score > alpha) alpha = score;
                if (beta <= alpha) break;
            }

            return best;
        } else {
            let best = Infinity;

            for (const move of moves) {
                const result = applyMove(game, move);
                if (!result) continue;

                const score = minimax(game, depth - 1, alpha, beta, deadline);
                game.undo();

                if (score < best) best = score;
                if (score < beta) beta = score;
                if (beta <= alpha) break;
            }

            return best;
        }
    }

    function chooseEasyMove(game) {
        const moves = game.moves({ verbose: true });
        if (!moves.length) return null;

        const mates = moves.filter(m => m.san && m.san.includes("#"));
        if (mates.length) return randomChoice(mates);

        if (Math.random() < 0.35) return randomChoice(moves);

        const captures = moves.filter(m => m.captured);
        if (captures.length && Math.random() < 0.75) return randomChoice(captures);

        const checks = moves.filter(m => m.san && m.san.includes("+"));
        if (checks.length && Math.random() < 0.55) return randomChoice(checks);

        return randomChoice(moves);
    }

    function chooseSearchMove(game, difficulty) {
        const moves = orderMoves(game.moves({ verbose: true }));
        if (!moves.length) return null;

        const depth = difficulty === "hard" ? 3 : 2;
        const timeLimit = difficulty === "hard" ? 3500 : 1800;
        const deadline = Date.now() + timeLimit;

        let bestScore = -Infinity;
        let bestMoves = [];

        for (const move of moves) {
            const result = applyMove(game, move);
            if (!result) continue;

            let score = minimax(game, depth - 1, -Infinity, Infinity, deadline);
            game.undo();

            if (move.captured) score += pieceValue(move.captured) * 0.15;
            if (move.san && move.san.includes("+")) score += 15;
            if (move.san && move.san.includes("#")) score += 999999;

            if (score > bestScore + 0.001) {
                bestScore = score;
                bestMoves = [move];
            } else if (Math.abs(score - bestScore) < 0.001) {
                bestMoves.push(move);
            }

            if (Date.now() > deadline) break;
        }

        return bestMoves.length ? randomChoice(bestMoves) : chooseEasyMove(game);
    }

    function chooseAiMove(game, difficulty) {
        difficulty = normalizeDifficulty(difficulty);

        if (difficulty === "easy") {
            return chooseEasyMove(game);
        }

        return chooseSearchMove(game, difficulty);
    }

    async function readBody(init) {
        try {
            if (!init || !init.body) return {};
            if (typeof init.body === "string") return JSON.parse(init.body);
            return {};
        } catch (_) {
            return {};
        }
    }

    async function handleMove(init) {
        const Chess = getChess();

        if (!Chess) {
            return makeResponse({
                error: "Chess.js did not load."
            }, 500);
        }

        const body = await readBody(init);
        const difficulty = normalizeDifficulty(body.difficulty);
        localStorage.setItem(DIFFICULTY_KEY, difficulty);

        const from = String(body.from || "").toLowerCase();
        const to = String(body.to || "").toLowerCase();

        if (!from || !to) {
            return makeResponse({
                error: "Missing move data."
            }, 400);
        }

        const history = loadHistory();
        const game = buildGame(history);

        if (game.turn() !== "w") {
            clearHistory();
            return makeResponse({
                error: "Game state was out of sync. Please reset the match."
            }, 409);
        }

        const playerMove = game.move({
            from,
            to,
            promotion: "q"
        });

        if (!playerMove) {
            return makeResponse({
                error: "Illegal move."
            }, 400);
        }

        history.push(playerMove.from.toUpperCase() + playerMove.to.toUpperCase());

        let aiFrom = "";
        let aiTo = "";

        if (!isGameOver(game)) {
            const aiChoice = chooseAiMove(game, difficulty);

            if (aiChoice) {
                const aiMove = game.move({
                    from: aiChoice.from,
                    to: aiChoice.to,
                    promotion: aiChoice.promotion || "q"
                });

                if (aiMove) {
                    aiFrom = aiMove.from.toUpperCase();
                    aiTo = aiMove.to.toUpperCase();
                    history.push(aiFrom + aiTo);
                }
            }
        }

        saveHistory(history);

        return makeResponse({
            ok: true,
            difficulty,
            ai_from: aiFrom ? [aiFrom] : [],
            ai_to: aiTo ? [aiTo] : [],
            movesHistory: history,
            board: game.board()
        });
    }

    window.fetch = async function patchedFetch(input, init = {}) {
        const path = getPath(input);

        if (path.endsWith("/health")) {
            return new Response("OK", { status: 200 });
        }

        if (path.endsWith("/moves")) {
            return makeResponse({
                ok: true,
                difficulty: normalizeDifficulty(),
                movesHistory: loadHistory()
            });
        }

        if (path.endsWith("/reset")) {
            clearHistory();
            return makeResponse({
                ok: true,
                difficulty: normalizeDifficulty(),
                movesHistory: []
            });
        }

        if (path.endsWith("/move")) {
            return handleMove(init);
        }

        return originalFetch(input, init);
    };
})();
