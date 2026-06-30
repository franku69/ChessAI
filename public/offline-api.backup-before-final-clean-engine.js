(function () {
    "use strict";

    console.log("CHESSAI OFFLINE TRAINER ENGINE ACTIVE");
    window.CHESSAI_OFFLINE_API_READY = true;

    const HISTORY_KEY = "chessai_mobile_offline_history_v6";
    const DIFFICULTY_KEY = "chessai_difficulty_v1";
    const GAME_MODE_KEY = "chessai_game_mode_v1";
    const CURRENT_GAME_KEY = "chessai_current_game_v1";
    const STATS_KEY = "chessai_local_stats_v1";

    const originalFetch = window.fetch.bind(window);

    const SEARCH_CACHE_LIMIT = 2600;
    const SEARCH_NODE_LIMIT = 1800;
    let searchCache = new Map();

    function clearSearchCacheIfNeeded() {
        if (searchCache.size > SEARCH_CACHE_LIMIT) {
            searchCache.clear();
        }
    }

    function searchCacheKey(game, depth, alpha, beta) {
        return game.fen() + "|d=" + depth + "|a=" + Math.round(alpha) + "|b=" + Math.round(beta);
    }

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
    function normalizeMode(value) {
        value = String(value || "").toLowerCase();

        if (
            value === "twoplayer" ||
            value === "two-player" ||
            value === "2player" ||
            value === "2-player" ||
            value === "local"
        ) {
            return "twoplayer";
        }

        if (value === "ai" || value === "vsai" || value === "vs-ai") {
            return "ai";
        }

        return localStorage.getItem(GAME_MODE_KEY) || "ai";
    }


    function randomChoice(items) {
        return items[Math.floor(Math.random() * items.length)];
    }

    function pieceValue(type) {
        return PIECE_VALUE[type] || 0;
    }

    function loadJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (_) {
            return fallback;
        }
    }

    function saveJson(key, value) {
        localStorage.setItem(key, JSON.stringify(value));
    }

    function loadHistory() {
        const parsed = loadJson(HISTORY_KEY, []);
        return Array.isArray(parsed) ? parsed : [];
    }

    function saveHistory(history) {
        saveJson(HISTORY_KEY, history);
    }

    function clearHistory() {
        localStorage.removeItem(HISTORY_KEY);
    }

    function defaultStats() {
        return {
            totalGames: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            currentStreak: 0,
            bestStreak: 0,
            totalPlayerMoves: 0,
            bestMoves: 0,
            goodMoves: 0,
            mistakes: 0,
            blunders: 0,
            gamesByDifficulty: {
                easy: 0,
                medium: 0,
                hard: 0
            }
        };
    }

    function loadStats() {
        const stats = loadJson(STATS_KEY, defaultStats());
        return Object.assign(defaultStats(), stats);
    }

    function saveStats(stats) {
        saveJson(STATS_KEY, stats);
    }

    function newCurrentGame() {
        return {
            startedAt: new Date().toISOString(),
            finished: false,
            result: "unfinished",
            difficulty: normalizeDifficulty(),
            moves: [],
            summary: {
                best: 0,
                good: 0,
                mistakes: 0,
                blunders: 0
            }
        };
    }

    function loadCurrentGame() {
        return loadJson(CURRENT_GAME_KEY, newCurrentGame());
    }

    function saveCurrentGame(gameData) {
        saveJson(CURRENT_GAME_KEY, gameData);
    }

    function resetCurrentGame() {
        const fresh = newCurrentGame();
        saveCurrentGame(fresh);
        return fresh;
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
                resetCurrentGame();
                return new Chess();
            }
        }

        return game;
    }

    function cloneGame(game) {
        const Chess = getChess();
        return new Chess(game.fen());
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

    
function minimax(game, depth, alpha, beta, deadline, budget) {
        budget = budget || { nodes: 0, max: SEARCH_NODE_LIMIT };

        if (Date.now() > deadline) return evaluate(game);
        if (budget.nodes++ > budget.max) return evaluate(game);
        if (depth <= 0 || isGameOver(game)) return evaluate(game);

        clearSearchCacheIfNeeded();

        const key = searchCacheKey(game, depth, alpha, beta);
        if (searchCache.has(key)) {
            return searchCache.get(key);
        }

        const moves = orderMoves(game.moves({ verbose: true }));
        if (!moves.length) return evaluate(game);

        const blackToMove = game.turn() === "b";
        let best = blackToMove ? -Infinity : Infinity;

        for (const move of moves) {
            const result = applyMove(game, move);
            if (!result) continue;

            const score = minimax(game, depth - 1, alpha, beta, deadline, budget);
            game.undo();

            if (blackToMove) {
                if (score > best) best = score;
                if (score > alpha) alpha = score;
            } else {
                if (score < best) best = score;
                if (score < beta) beta = score;
            }

            if (beta <= alpha) break;
            if (Date.now() > deadline) break;
            if (budget.nodes > budget.max) break;
        }

        searchCache.set(key, best);
        return best;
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
        const timeLimit = difficulty === "hard" ? 900 : 450;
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

    function scoreWhiteMove(gameBefore, move, difficulty) {
        const game = cloneGame(gameBefore);
        const result = applyMove(game, move);
        if (!result) return Infinity;

        const depth = difficulty === "hard" ? 2 : 1;
        const deadline = Date.now() + 220;

        return minimax(game, depth, -Infinity, Infinity, deadline);
    }

    function analyzePlayerMove(gameBefore, actualMove, difficulty) {
        const legalMoves = gameBefore.moves({ verbose: true });

        if (!legalMoves.length) {
            return {
                label: "OK",
                title: "Move accepted",
                message: "The move was legal.",
                bestMove: "",
                loss: 0
            };
        }

        let bestMove = legalMoves[0];
        let bestScore = Infinity;

        for (const move of orderMoves(legalMoves)) {
            const score = scoreWhiteMove(gameBefore, move, difficulty);

            if (score < bestScore) {
                bestScore = score;
                bestMove = move;
            }
        }

        const actualScore = scoreWhiteMove(gameBefore, actualMove, difficulty);
        const loss = Math.max(0, Math.round(actualScore - bestScore));

        let label = "BEST";
        let title = "Best move";
        let message = "Nice. That was one of the strongest moves in the position.";

        if (loss > 220) {
            label = "BLUNDER";
            title = "Blunder";
            message = "Careful. That move gives Black a much better position. Try checking for hanging pieces before moving.";
        } else if (loss > 90) {
            label = "MISTAKE";
            title = "Mistake";
            message = "That move is playable, but there was a stronger option. Look for captures, checks, and threats first.";
        } else if (loss > 25) {
            label = "GOOD";
            title = "Good move";
            message = "Good move. There may be a slightly better option, but your move keeps the game playable.";
        }

        if (actualMove.captured && label !== "BLUNDER") {
            message = "Good. You won material with that capture. Always check if the captured piece is protected.";
        }

        if (actualMove.san && actualMove.san.includes("+")) {
            message = "Good attacking idea. You gave check and forced Black to respond.";
        }

        if (actualMove.san && actualMove.san.includes("#")) {
            label = "BEST";
            title = "Checkmate";
            message = "Excellent. You found checkmate.";
        }

        return {
            label,
            title,
            message,
            bestMove: bestMove ? (bestMove.from.toUpperCase() + bestMove.to.toUpperCase()) : "",
            bestSan: bestMove ? bestMove.san : "",
            playedMove: actualMove.from.toUpperCase() + actualMove.to.toUpperCase(),
            playedSan: actualMove.san,
            loss,
            evaluation: Math.round(actualScore)
        };
    }

    function updateCurrentGameMove(playerMove, aiMove, coach, difficulty) {
        const current = loadCurrentGame();

        current.difficulty = difficulty;
        current.moves.push({
            moveNumber: current.moves.length + 1,
            playerMove: playerMove ? playerMove.from.toUpperCase() + playerMove.to.toUpperCase() : "",
            playerSan: playerMove ? playerMove.san : "",
            aiMove: aiMove ? aiMove.from.toUpperCase() + aiMove.to.toUpperCase() : "",
            aiSan: aiMove ? aiMove.san : "",
            coach
        });

        if (coach && coach.label === "BEST") current.summary.best++;
        if (coach && coach.label === "GOOD") current.summary.good++;
        if (coach && coach.label === "MISTAKE") current.summary.mistakes++;
        if (coach && coach.label === "BLUNDER") current.summary.blunders++;

        saveCurrentGame(current);
        return current;
    }

    function finalizeGameIfNeeded(game, difficulty) {
        const current = loadCurrentGame();

        if (!isGameOver(game) || current.finished) {
            return current;
        }

        let result = "draw";

        if (isCheckmate(game)) {
            result = game.turn() === "w" ? "black" : "white";
        }

        current.finished = true;
        current.finishedAt = new Date().toISOString();
        current.result = result;
        current.difficulty = difficulty;

        const totalMoves = Math.max(1, current.summary.best + current.summary.good + current.summary.mistakes + current.summary.blunders);
        const accuracy = Math.max(
            0,
            Math.min(
                100,
                Math.round(((current.summary.best * 1) + (current.summary.good * 0.75) + (current.summary.mistakes * 0.35)) / totalMoves * 100)
            )
        );

        current.summary.accuracy = accuracy;

        const stats = loadStats();
        stats.totalGames++;

        if (result === "white") {
            stats.wins++;
            stats.currentStreak++;
            stats.bestStreak = Math.max(stats.bestStreak, stats.currentStreak);
        } else if (result === "black") {
            stats.losses++;
            stats.currentStreak = 0;
        } else {
            stats.draws++;
        }

        stats.totalPlayerMoves += totalMoves;
        stats.bestMoves += current.summary.best;
        stats.goodMoves += current.summary.good;
        stats.mistakes += current.summary.mistakes;
        stats.blunders += current.summary.blunders;

        stats.gamesByDifficulty[difficulty] = (stats.gamesByDifficulty[difficulty] || 0) + 1;

        saveStats(stats);
        saveCurrentGame(current);

        return current;
    }

    function makeReview() {
        const current = loadCurrentGame();
        const stats = loadStats();

        const totalMoves = Math.max(1, current.summary.best + current.summary.good + current.summary.mistakes + current.summary.blunders);
        const accuracy = current.summary.accuracy || Math.max(
            0,
            Math.min(
                100,
                Math.round(((current.summary.best * 1) + (current.summary.good * 0.75) + (current.summary.mistakes * 0.35)) / totalMoves * 100)
            )
        );

        let advice = "Keep playing and review your mistakes after every match.";

        if (current.summary.blunders > 2) {
            advice = "Main goal: reduce blunders. Before each move, check if your queen, rook, or king becomes exposed.";
        } else if (current.summary.mistakes > 3) {
            advice = "Main goal: improve calculation. Look for checks, captures, and threats before moving.";
        } else if (accuracy >= 75) {
            advice = "Strong game. Try increasing the difficulty or play Hard mode.";
        }

        return {
            currentGame: current,
            stats,
            accuracy,
            advice
        };
    }
    /* WHITE_COACH_ENGINE_START */
    function materialBalanceForWhite(game) {
        let white = 0;
        let black = 0;
        const board = game.board();

        for (const row of board) {
            for (const piece of row) {
                if (!piece) continue;
                const value = pieceValue(piece.type);
                if (piece.color === "w") white += value;
                if (piece.color === "b") black += value;
            }
        }

        return white - black;
    }

    function scoreWhiteCandidateMove(gameBefore, move, difficulty) {
        const copy = cloneGame(gameBefore);

        const moved = applyMove(copy, move);
        if (!moved) return Infinity;

        const depth = difficulty === "hard" ? 2 : 1;
        const deadline = Date.now() + 220;

        return minimax(copy, depth, -Infinity, Infinity, deadline);
    }

    function findBestWhiteMove(game, difficulty) {
        const legalMoves = orderMoves(game.moves({ verbose: true }));

        if (!legalMoves.length) {
            return null;
        }

        let bestMove = legalMoves[0];
        let bestScore = Infinity;

        for (const move of legalMoves) {
            const score = scoreWhiteCandidateMove(game, move, difficulty);

            if (score < bestScore) {
                bestScore = score;
                bestMove = move;
            }
        }

        return {
            move: bestMove,
            score: bestScore
        };
    }

    function makeWhiteCoach() {
        const difficulty = normalizeDifficulty();
        const game = buildGame(loadHistory());

        if (isGameOver(game)) {
            return {
                label: "GAME OVER",
                title: "Review the match",
                message: "The game is finished. Open Review to see your mistakes, blunders, accuracy, and final advice.",
                bestMove: "",
                bestSan: "",
                danger: "No next move.",
                material: materialBalanceForWhite(game),
                plan: "Start a new match when ready."
            };
        }

        if (mode !== "twoplayer" && game.turn() !== "w") {
            return {
                label: "WAIT",
                title: "Black is thinking",
                message: "Wait for Black's move. After Black replies, I will suggest White's next plan.",
                bestMove: "",
                bestSan: "",
                danger: "",
                material: materialBalanceForWhite(game),
                plan: "Wait for your turn."
            };
        }

        const best = findBestWhiteMove(game, difficulty);
        const material = materialBalanceForWhite(game);

        let danger = "Your king is safe right now.";
        let plan = "Improve your position: develop a piece, control the center, and avoid hanging material.";
        let title = "White to move";

        if (isCheck(game)) {
            danger = "You are in check. First priority: make a legal move that protects your king.";
            plan = "Escape check before attacking.";
            title = "White is in check";
        }

        let bestMove = "";
        let bestSan = "";

        if (best && best.move) {
            const move = best.move;
            bestMove = move.from.toUpperCase() + move.to.toUpperCase();
            bestSan = move.san || "";

            if (move.san && move.san.includes("#")) {
                title = "Winning move";
                plan = "You have checkmate available. Play it now.";
            } else if (move.san && move.san.includes("+")) {
                plan = "A strong checking move is available. Checks force Black to respond.";
            } else if (move.captured) {
                plan = "You can win material. Check if the captured piece is protected, then take it if safe.";
            } else if (material < -300) {
                plan = "You are behind in material. Look for tactics: checks, captures, forks, and pins.";
            } else if (material > 300) {
                plan = "You are ahead. Trade pieces safely and protect your king.";
            }
        }

        return {
            label: "WHITE COACH",
            title,
            message: plan,
            bestMove,
            bestSan,
            danger,
            material,
            difficulty,
            plan
        };
    }
    /* WHITE_COACH_ENGINE_END */
    /* SMART_BEGINNER_COACH_START */
    function smartCoachCloneGame(game) {
        const Chess = getChess();
        return new Chess(game.fen());
    }

    function smartCoachPieceName(type) {
        return {
            p: "pawn",
            n: "knight",
            b: "bishop",
            r: "rook",
            q: "queen",
            k: "king"
        }[type] || "piece";
    }

    function smartCoachSideName(color) {
        return color === "w" ? "White" : "Black";
    }

    function smartCoachMoveScore(gameBefore, move, difficulty) {
        const copy = smartCoachCloneGame(gameBefore);

        const moved = copy.move({
            from: move.from,
            to: move.to,
            promotion: move.promotion || "q"
        });

        if (!moved) {
            return gameBefore.turn() === "w" ? Infinity : -Infinity;
        }

        const depth = difficulty === "hard" ? 2 : 1;
        const deadline = Date.now() + 220;

        return minimax(copy, depth, -Infinity, Infinity, deadline);
    }

    function smartCoachFindBestMove(game, difficulty) {
        const side = game.turn();
        const moves = orderMoves(game.moves({ verbose: true }));

        if (!moves.length) return null;

        let bestMove = moves[0];
        let bestScore = side === "w" ? Infinity : -Infinity;

        for (const move of moves) {
            const score = smartCoachMoveScore(game, move, difficulty);

            if (side === "w") {
                if (score < bestScore) {
                    bestScore = score;
                    bestMove = move;
                }
            } else {
                if (score > bestScore) {
                    bestScore = score;
                    bestMove = move;
                }
            }
        }

        return {
            move: bestMove,
            score: Math.round(bestScore)
        };
    }

    function smartCoachMaterial(game) {
        let white = 0;
        let black = 0;

        for (const row of game.board()) {
            for (const piece of row) {
                if (!piece) continue;

                const value = pieceValue(piece.type);

                if (piece.color === "w") white += value;
                if (piece.color === "b") black += value;
            }
        }

        return white - black;
    }

    function smartCoachPhase(historyLength, game) {
        const materialAbs = Math.abs(smartCoachMaterial(game));

        if (historyLength <= 12) return "opening";
        if (materialAbs < 2200 && historyLength > 35) return "endgame";
        return "middlegame";
    }

    function smartCoachSimpleExplanation(game, move, phase, material, side) {
        const piece = smartCoachPieceName(move.piece);
        const sideName = smartCoachSideName(side);
        const moveText = sideName + " should move the " + piece + " from " + move.from.toUpperCase() + " to " + move.to.toUpperCase() + ".";

        if (move.san && move.san.includes("#")) {
            return {
                why: moveText + " This is checkmate, so the game is won.",
                plan: "Play the checkmate move.",
                warning: "No need to win material. Ending the game is the best move."
            };
        }

        if (isCheck(game)) {
            return {
                why: moveText + " You are in check, so your first job is to make your king safe.",
                plan: "Get out of check before thinking about attacking.",
                warning: "Beginner rule: when your king is in check, ignore everything else until the king is safe."
            };
        }

        if (move.captured) {
            return {
                why: moveText + " This wins or trades material by capturing Black/White's " + smartCoachPieceName(move.captured) + ".",
                plan: "Take the material if your piece will not be trapped after the capture.",
                warning: "Beginner rule: after every capture, ask: can my opponent recapture me?"
            };
        }

        if (move.san && move.san.includes("+")) {
            return {
                why: moveText + " This gives check. Checks are strong because the opponent must answer your threat.",
                plan: "Use checks to force your opponent into defense.",
                warning: "Beginner rule: checks are useful, but do not give a check if it loses your queen or rook."
            };
        }

        if (phase === "opening") {
            if (move.piece === "n" || move.piece === "b") {
                return {
                    why: moveText + " This develops a piece. Developed pieces control more squares and help your king become safe.",
                    plan: "Develop knights and bishops, fight for the center, then castle when possible.",
                    warning: "Beginner rule: do not move the same piece many times in the opening unless there is a tactic."
                };
            }

            if (move.piece === "p") {
                return {
                    why: moveText + " This helps control space. Pawns in the center help your pieces move better.",
                    plan: "Control the center with pawns and bring your knights and bishops out.",
                    warning: "Beginner rule: do not push too many pawns if your pieces are still sleeping."
                };
            }
        }

        if (material > 300 && side === "w") {
            return {
                why: moveText + " You are ahead in material, so simple safe moves are good.",
                plan: "Trade pieces, protect your king, and avoid risky attacks.",
                warning: "Beginner rule: when winning, do not rush. Remove your opponent's counterplay."
            };
        }

        if (material < -300 && side === "w") {
            return {
                why: moveText + " You are behind in material, so you need active moves.",
                plan: "Look for checks, captures, forks, pins, and attacks on the king.",
                warning: "Beginner rule: when losing, create threats instead of playing passive moves."
            };
        }

        return {
            why: moveText + " This is a solid improving move.",
            plan: "Improve your worst piece, protect hanging pieces, and look for checks/captures/threats.",
            warning: "Beginner rule: before moving, ask: is my king safe, can I win material, and is my piece protected?"
        };
    }

    function smartCoachCurrentPosition() {
        const difficulty = normalizeDifficulty();
        const mode = normalizeMode();
        const history = loadHistory();
        const game = buildGame(history);
        const side = game.turn();
        const sideName = smartCoachSideName(side);
        const material = smartCoachMaterial(game);
        const phase = smartCoachPhase(history.length, game);

        if (isGameOver(game)) {
            return {
                label: "GAME OVER",
                title: "Review the game",
                message: "The game is finished. Open Review to see mistakes, blunders, and accuracy.",
                plan: "Start a new match or review what happened.",
                why: "Game over positions do not need a next move.",
                warning: "Use Review to learn from the match.",
                steps: [
                    "Check your blunders.",
                    "Look at where you lost material.",
                    "Play again and avoid the same mistake."
                ],
                bestMove: "",
                bestSan: "",
                mode,
                difficulty,
                side: sideName,
                material
            };
        }

        if (mode === "ai" && side === "b") {
            return {
                label: "WAIT",
                title: "Black is moving",
                message: "The AI is handling Black. Wait for Black's reply, then I will coach White again.",
                plan: "Wait for the AI move.",
                why: "In VS AI mode, the player controls White and the app controls Black.",
                warning: "Do not move Black pieces in VS AI mode.",
                steps: [
                    "Wait for Black to move.",
                    "Look at what Black attacked.",
                    "Then choose White's safest improvement."
                ],
                bestMove: "",
                bestSan: "",
                mode,
                difficulty,
                side: sideName,
                material
            };
        }

        const best = smartCoachFindBestMove(game, difficulty);

        if (!best || !best.move) {
            return {
                label: sideName.toUpperCase() + " COACH",
                title: "No legal moves",
                message: "There are no legal moves available.",
                plan: "Check if the game is draw or checkmate.",
                why: "No legal moves means the game is over or stalemated.",
                warning: "",
                steps: [],
                bestMove: "",
                bestSan: "",
                mode,
                difficulty,
                side: sideName,
                material
            };
        }

        const move = best.move;
        const idea = smartCoachSimpleExplanation(game, move, phase, material, side);

        const bestMove = move.from.toUpperCase() + move.to.toUpperCase();

        return {
            label: sideName.toUpperCase() + " COACH",
            title: "Suggested: " + bestMove,
            message: idea.plan,
            plan: idea.plan,
            why: idea.why,
            warning: idea.warning,
            steps: [
                "1. Check if your king is safe.",
                "2. Look for checks, captures, and threats.",
                "3. If there is no tactic, improve your weakest piece.",
                "4. After choosing a move, ask if that piece becomes undefended."
            ],
            bestMove,
            bestSan: move.san || "",
            piece: smartCoachPieceName(move.piece),
            phase,
            mode,
            difficulty,
            side: sideName,
            material,
            evaluation: best.score
        };
    }
    /* SMART_BEGINNER_COACH_END */
    /* STOCKFISH_HARD_MODE_START */
    const STOCKFISH_WORKER_PATH = "./vendor/stockfish/stockfish-18-lite-single.js";
    let stockfishWorker = null;
    let stockfishReadyPromise = null;
    let stockfishListeners = [];
    let stockfishFailedUntil = 0;

    function stockfishLine(data) {
        if (typeof data === "string") return data;
        if (data && typeof data.data === "string") return data.data;
        return String(data || "");
    }

    function stockfishPost(command) {
        if (!stockfishWorker) return;
        stockfishWorker.postMessage(command);
    }

    
function stockfishWaitFor(predicate, timeoutMs) {
        return new Promise((resolve, reject) => {
            let finished = false;

            const listener = {
                predicate,
                resolve: line => {
                    if (finished) return;
                    finished = true;
                    clearTimeout(timer);
                    stockfishListeners = stockfishListeners.filter(x => x !== listener);
                    resolve(line);
                }
            };

            const timer = setTimeout(() => {
                if (finished) return;
                finished = true;
                stockfishListeners = stockfishListeners.filter(x => x !== listener);
                reject(new Error("Stockfish timeout after " + timeoutMs + "ms"));
            }, timeoutMs);

            stockfishListeners.push(listener);
        });
    }

    
function ensureStockfishWorker() {
        if (Date.now() < stockfishFailedUntil) {
            return Promise.reject(new Error("Stockfish is cooling down after failed load."));
        }

        if (stockfishReadyPromise) return stockfishReadyPromise;

        stockfishReadyPromise = new Promise(async (resolve, reject) => {
            try {
                stockfishListeners = [];

                if (stockfishWorker) {
                    try { stockfishWorker.terminate(); } catch (e) {}
                    stockfishWorker = null;
                }

                stockfishWorker = new Worker(STOCKFISH_WORKER_PATH);

                stockfishWorker.onmessage = event => {
                    const line = stockfishLine(event.data);

                    const listeners = stockfishListeners.slice();
                    for (const listener of listeners) {
                        try {
                            if (listener.predicate(line)) {
                                listener.resolve(line);
                            }
                        } catch (e) {}
                    }
                };

                stockfishWorker.onerror = error => {
                    console.warn("Stockfish worker error:", error);

                    try { stockfishWorker.terminate(); } catch (e) {}

                    stockfishWorker = null;
                    stockfishReadyPromise = null;
                    stockfishFailedUntil = Date.now() + 15000;

                    reject(error);
                };

                stockfishPost("uci");
                await stockfishWaitFor(line => line === "uciok", 2500);

                stockfishPost("setoption name Threads value 1");
                stockfishPost("setoption name Hash value 8");
                stockfishPost("setoption name Skill Level value 12");

                stockfishPost("isready");
                await stockfishWaitFor(line => line === "readyok", 2500);

                resolve(stockfishWorker);
            } catch (e) {
                console.warn("Stockfish failed to load, fallback will be used:", e);

                try {
                    if (stockfishWorker) stockfishWorker.terminate();
                } catch (err) {}

                stockfishWorker = null;
                stockfishReadyPromise = null;
                stockfishFailedUntil = Date.now() + 15000;

                reject(e);
            }
        });

        return stockfishReadyPromise;
    }

    function uciToLegalMove(game, uci) {
        if (!uci || uci.length < 4) return null;

        const from = uci.slice(0, 2);
        const to = uci.slice(2, 4);
        const promotion = uci.length >= 5 ? uci.slice(4, 5) : "";

        const legal = game.moves({ verbose: true });

        return legal.find(m => {
            if (m.from !== from || m.to !== to) return false;
            if (!promotion) return true;
            return (m.promotion || "q") === promotion;
        }) || null;
    }

    async 
async function chooseStockfishMove(game, movetimeMs) {
        const safeMoveTime = Math.max(250, Math.min(Number(movetimeMs) || 450, 550));

        try {
            await ensureStockfishWorker();

            stockfishPost("position fen " + game.fen());
            stockfishPost("go movetime " + safeMoveTime);

            const bestLine = await stockfishWaitFor(
                line => line.startsWith("bestmove "),
                safeMoveTime + 1200
            );

            const uci = bestLine.split(/\s+/)[1];
            const move = uciToLegalMove(game, uci);

            if (!move) {
                console.warn("Stockfish returned illegal/unknown move:", bestLine);
                return null;
            }

            return move;
        } catch (e) {
            console.warn("Stockfish hard mode failed fast, fallback used:", e);
            return null;
        }
    }

    async 


async function chooseAiMoveAsync(game, difficulty) {
        const result = await chooseAiMoveInWorker(game, difficulty);
        const workerMove = result && result.ok ? aiWorkerMoveToLegal(game, result.move) : null;

        if (workerMove) {
            return workerMove;
        }

        // Fast fallback only. Do not run heavy minimax on the main UI thread.
        return chooseFastNoFreezeFallback(game);
    }
    /* STOCKFISH_HARD_MODE_END */
    /* BACKGROUND_AI_WORKER_START */
    const CHESSAI_AI_WORKER_PATH = "./ai-worker.js";
    let chessAiWorker = null;
    let chessAiWorkerId = 0;
    const chessAiPending = new Map();

    function ensureChessAiWorker() {
        if (chessAiWorker) return chessAiWorker;

        chessAiWorker = new Worker(CHESSAI_AI_WORKER_PATH);

        chessAiWorker.onmessage = event => {
            const data = event.data || {};
            const pending = chessAiPending.get(data.id);

            if (!pending) return;

            clearTimeout(pending.timer);
            chessAiPending.delete(data.id);

            pending.resolve(data);
        };

        chessAiWorker.onerror = error => {
            console.warn("AI worker error:", error);

            for (const [, pending] of chessAiPending) {
                clearTimeout(pending.timer);
                pending.resolve({
                    ok: false,
                    error: "AI worker crashed"
                });
            }

            chessAiPending.clear();

            try {
                chessAiWorker.terminate();
            } catch (e) {}

            chessAiWorker = null;
        };

        return chessAiWorker;
    }

    function aiWorkerMoveToLegal(game, move) {
        if (!move) return null;

        const legal = game.moves({ verbose: true });

        return legal.find(m => {
            if (m.from !== move.from || m.to !== move.to) return false;

            if (move.promotion) {
                return (m.promotion || "q") === move.promotion;
            }

            return true;
        }) || null;
    }

    function chooseFastNoFreezeFallback(game) {
        const legal = game.moves({ verbose: true });
        if (!legal.length) return null;

        const captures = legal
            .filter(m => m.captured)
            .sort((a, b) => pieceValue(b.captured) - pieceValue(a.captured));

        if (captures.length) return captures[0];

        return legal[Math.floor(Math.random() * legal.length)];
    }

    function chooseAiMoveInWorker(game, difficulty) {
        return new Promise(resolve => {
            let worker;

            try {
                worker = ensureChessAiWorker();
            } catch (e) {
                resolve(null);
                return;
            }

            const id = ++chessAiWorkerId;
            const timeoutMs = difficulty === "hard" ? 1800 : difficulty === "medium" ? 900 : 500;

            const timer = setTimeout(() => {
                chessAiPending.delete(id);
                resolve(null);
            }, timeoutMs);

            chessAiPending.set(id, {
                timer,
                resolve
            });

            worker.postMessage({
                id,
                fen: game.fen(),
                difficulty
            });
        });
    }
    /* BACKGROUND_AI_WORKER_END */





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
        const mode = normalizeMode(body.mode);

        localStorage.setItem(DIFFICULTY_KEY, difficulty);
        localStorage.setItem(GAME_MODE_KEY, mode);

        const from = String(body.from || "").toLowerCase();
        const to = String(body.to || "").toLowerCase();

        if (!from || !to) {
            return makeResponse({
                error: "Missing move data."
            }, 400);
        }

        const history = loadHistory();
        const game = buildGame(history);
        const gameBeforePlayerMove = cloneGame(game);

        const possiblePlayerMoves = game.moves({ square: from, verbose: true });
        const selectedPlayerMove = possiblePlayerMoves.find(m => m.to === to);

        if (!selectedPlayerMove) {
            return makeResponse({
                error: "Illegal move."
            }, 400);
        }

        const coach = analyzePlayerMove(gameBeforePlayerMove, selectedPlayerMove, difficulty);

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
        let aiMove = null;

        if (mode !== "twoplayer" && !isGameOver(game)) {
            const aiChoice = await chooseAiMoveAsync(game, difficulty);

            if (aiChoice) {
                aiMove = game.move({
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
        searchCache.clear(); // clear after real move
        updateCurrentGameMove(playerMove, aiMove, coach, difficulty);
        const finalized = finalizeGameIfNeeded(game, difficulty);

        return makeResponse({
            ok: true,
            difficulty,
            coach,
            review: finalized.finished ? makeReview() : null,
            ai_from: aiFrom ? [aiFrom] : null,
            ai_to: aiTo ? [aiTo] : null,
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
            resetCurrentGame();
            return makeResponse({
                ok: true,
                difficulty: normalizeDifficulty(),
                movesHistory: []
            });
        }

        if (path.endsWith("/move")) {
            return handleMove(init);
        }

        if (path.endsWith("/review")) {
            return makeResponse(makeReview());
        }
        if (path.endsWith("/coach")) {
            return makeResponse(smartCoachCurrentPosition());
        }
        if (path.endsWith("/mode")) {
            return makeResponse({
                ok: true,
                mode: normalizeMode(),
                difficulty: normalizeDifficulty()
            });
        }



        if (path.endsWith("/stats")) {
            return makeResponse(loadStats());
        }

        if (path.endsWith("/reset-stats")) {
            const fresh = defaultStats();
            saveStats(fresh);
            return makeResponse(fresh);
        }

        return originalFetch(input, init);
    };
})();
