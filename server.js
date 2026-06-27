// castling, enpassant, and promotion are not supported

const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { execFile } = require('child_process');
const { v4: uuidv4 } = require('uuid');

const chessModule = require('chess.js');
const Chess = chessModule.Chess || chessModule.default || chessModule;

const app = express();
const port = process.env.PORT || 8080;

app.use(cors({ origin: true, credentials: true }));
app.use(bodyParser.json());
app.use(cookieParser());

// Use Rscript instead of Rterm/node-pty.
// This avoids JSON corruption from terminal prompts.
const RSCRIPT = process.platform === 'win32'
    ? 'C:\\Program Files\\R\\R-4.5.2\\bin\\x64\\Rscript.exe'
    : 'Rscript';

const sessions = new Map();

// 2 hours of no requests = delete session data
const SESSION_TIMEOUT = 1000 * 60 * 60 * 2;

function createSession(sessionId, existingHistory = []) {
    const sessionData = {
        movesHistory: existingHistory,
        lastSeen: Date.now()
    };

    sessions.set(sessionId, sessionData);
    return sessionData;
}

function stripAnsiAndControls(text) {
    return String(text)
        .replace(/\x1B\][^\x07]*(?:\x07|\x1B\\)/g, '')
        .replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function extractJsonObject(text) {
    const cleaned = stripAnsiAndControls(text);
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');

    if (first === -1 || last === -1 || last <= first) {
        throw new Error('No JSON found in R output:\n' + cleaned);
    }

    return cleaned.slice(first, last + 1);
}

function normalizeChessResult(result) {
    if (!result || !Array.isArray(result.board)) return result;

    result.board = result.board.map(row => {
        if (!Array.isArray(row)) return row;

        return row.map(cell => {
            if (typeof cell !== 'string') return cell;

            const cleaned = stripAnsiAndControls(cell).trim();

            const corruptedBishop = cleaned.match(/^[>+]\s*(\d+)$/);
            if (corruptedBishop) {
                return `b_${corruptedBishop[1]}`;
            }

            return cleaned;
        });
    });

    return result;
}

function rString(value) {
    return JSON.stringify(String(value));
}

function buildChessGameFromHistory(movesHistory) {
    const game = new Chess();

    for (const moveStr of movesHistory) {
        const from = moveStr.substring(0, 2).toLowerCase();
        const to = moveStr.substring(2, 4).toLowerCase();

        const result = game.move({ from, to, promotion: 'q' });

        if (!result) {
            throw new Error(`Stored move history became illegal at ${moveStr}. Please reset the match.`);
        }
    }

    return game;
}

function pieceToLabel(piece) {
    if (!piece) return '';

    // White pieces lowercase, black pieces uppercase.
    return piece.color === 'w'
        ? piece.type
        : piece.type.toUpperCase();
}

function boardFromChessGame(game) {
    return game.board().map(row => row.map(pieceToLabel));
}

function gameIsOver(game) {
    if (typeof game.game_over === 'function') return game.game_over();
    if (typeof game.isGameOver === 'function') return game.isGameOver();
    return false;
}

function chooseFallbackAIMove(game) {
    const legalMoves = game.moves({ verbose: true });

    if (!legalMoves || legalMoves.length === 0) {
        return null;
    }

    // Prefer captures if available.
    const captures = legalMoves.filter(m => m.captured);
    const pool = captures.length > 0 ? captures : legalMoves;

    return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Runs a fresh Rscript process:
 * 1. source("chess.R")
 * 2. replay previous PLAYER moves only
 * 3. ask R for an AI suggestion
 *
 * Important:
 * R is now only a suggestion engine.
 * The server validates the actual move using chess.js.
 */
function getRMoveSuggestion(movesHistory, from, to) {
    return new Promise((resolve, reject) => {
        // movesHistory is stored like: player move, AI move, player move, AI move...
        // Replay only player moves because R play_move() already makes the AI reply.
        const playerMovesOnly = movesHistory.filter((_, index) => index % 2 === 0);

        const replayCommands = playerMovesOnly.map(move => {
            const replayFrom = move.substring(0, 2).toUpperCase();
            const replayTo = move.substring(2, 4).toUpperCase();

            return `invisible(capture.output(play_move(${rString(replayFrom)}, ${rString(replayTo)})))`;
        }).join('\n');

        const rCode = `
options(width = 5000, warn = -1)

suppressPackageStartupMessages(
  suppressWarnings(
    source("chess.R")
  )
)

${replayCommands}

cat("\\n__JSON_START__\\n")
out <- capture.output(play_move(${rString(from)}, ${rString(to)}))
cat(paste(out, collapse = "\\n"))
cat("\\n__JSON_END__\\n")
`;

        const tempFile = path.join(os.tmpdir(), `chessai-${uuidv4()}.R`);
        fs.writeFileSync(tempFile, rCode, 'utf8');

        execFile(
            RSCRIPT,
            ['--vanilla', tempFile],
            {
                cwd: __dirname,
                timeout: 30000,
                maxBuffer: 1024 * 1024 * 10
            },
            (error, stdout, stderr) => {
                try {
                    fs.unlinkSync(tempFile);
                } catch (_) {}

                const cleanedStdout = stripAnsiAndControls(stdout || '');
                const cleanedStderr = stripAnsiAndControls(stderr || '');

                console.log('\n===== R STDOUT =====\n' + cleanedStdout + '\n====================\n');

                if (cleanedStderr.trim()) {
                    console.log('\n===== R STDERR =====\n' + cleanedStderr + '\n====================\n');
                }

                if (error) {
                    return reject(new Error(
                        'Rscript failed:\n' +
                        error.message +
                        '\n\nSTDOUT:\n' + cleanedStdout +
                        '\n\nSTDERR:\n' + cleanedStderr
                    ));
                }

                try {
                    let jsonText = cleanedStdout;

                    const startMarker = '__JSON_START__';
                    const endMarker = '__JSON_END__';

                    const start = jsonText.indexOf(startMarker);
                    const end = jsonText.indexOf(endMarker);

                    if (start !== -1 && end !== -1 && end > start) {
                        jsonText = jsonText.slice(start + startMarker.length, end);
                    }

                    const jsonBlock = extractJsonObject(jsonText);
                    const parsed = JSON.parse(jsonBlock);

                    resolve(normalizeChessResult(parsed));
                } catch (parseErr) {
                    reject(new Error(
                        'Failed to parse R JSON output: ' + parseErr.message +
                        '\n\nSTDOUT:\n' + cleanedStdout +
                        '\n\nSTDERR:\n' + cleanedStderr
                    ));
                }
            }
        );
    });
}

// Health check
app.get('/health', (req, res) => {
    res.send('OK');
});

// Serve static files from public folder
app.use(express.static(path.join(__dirname, 'public')));

// Serve index.html
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Cookie session middleware for API routes
app.use((req, res, next) => {
    try {
        let sessionId = req.cookies.chess_session_id;

        if (!sessionId) {
            sessionId = uuidv4();

            res.cookie('chess_session_id', sessionId, {
                maxAge: 1000 * 60 * 60 * 24 * 7,
                httpOnly: false,
                sameSite: 'lax'
            });

            createSession(sessionId);
        } else if (!sessions.has(sessionId)) {
            createSession(sessionId);
        } else {
            sessions.get(sessionId).lastSeen = Date.now();
        }

        req.sessionId = sessionId;
        next();
    } catch (err) {
        console.error('Session middleware error:', err);
        res.status(500).json({ error: err.message });
    }
});

// Move Endpoint
app.post('/move', async (req, res) => {
    const session = sessions.get(req.sessionId);
    const { from, to } = req.body;

    if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
    }

    if (!from || !to) {
        return res.status(400).json({ error: 'Missing from/to move data.' });
    }

    try {
        const fromUpper = from.toUpperCase();
        const toUpper = to.toUpperCase();

        const fromLower = fromUpper.toLowerCase();
        const toLower = toUpper.toLowerCase();

        console.log(`player move: ${fromUpper} to ${toUpper}`);

        // Server-side truth: chess.js legal position.
        const game = buildChessGameFromHistory(session.movesHistory);

        const playerMove = game.move({
            from: fromLower,
            to: toLower,
            promotion: 'q'
        });

        if (!playerMove) {
            return res.status(400).json({
                error: `Illegal player move: ${fromUpper} to ${toUpper}`
            });
        }

        session.movesHistory.push(fromUpper + toUpper);

        let aiFromUpper = null;
        let aiToUpper = null;

        if (!gameIsOver(game)) {
            let rSuggestion = null;

            try {
                rSuggestion = await getRMoveSuggestion(
                    session.movesHistory.slice(0, -1),
                    fromUpper,
                    toUpper
                );
            } catch (rErr) {
                console.warn('R AI suggestion failed, using fallback chess.js move:', rErr.message);
            }

            let aiMove = null;

            if (
                rSuggestion &&
                rSuggestion.ai_from &&
                rSuggestion.ai_to &&
                rSuggestion.ai_from.length > 0 &&
                rSuggestion.ai_to.length > 0
            ) {
                const suggestedFrom = String(rSuggestion.ai_from[0]).toLowerCase();
                const suggestedTo = String(rSuggestion.ai_to[0]).toLowerCase();

                aiMove = game.move({
                    from: suggestedFrom,
                    to: suggestedTo,
                    promotion: 'q'
                });

                if (!aiMove) {
                    console.warn(`R suggested illegal AI move: ${suggestedFrom} to ${suggestedTo}. Choosing fallback.`);
                }
            }

            if (!aiMove) {
                const fallback = chooseFallbackAIMove(game);

                if (fallback) {
                    aiMove = game.move({
                        from: fallback.from,
                        to: fallback.to,
                        promotion: 'q'
                    });

                    console.log(`Fallback AI move used: ${fallback.from.toUpperCase()} to ${fallback.to.toUpperCase()}`);
                }
            }

            if (aiMove) {
                aiFromUpper = aiMove.from.toUpperCase();
                aiToUpper = aiMove.to.toUpperCase();

                session.movesHistory.push(aiFromUpper + aiToUpper);

                console.log(`AI move: ${aiFromUpper} to ${aiToUpper}`);
            }
        }

        const board = boardFromChessGame(game);

        printChessBoard({ board });

        res.json({
            ai_from: aiFromUpper ? [aiFromUpper] : [],
            ai_to: aiToUpper ? [aiToUpper] : [],
            board,
            movesHistory: session.movesHistory
        });
    } catch (err) {
        console.error('Move error:', err);
        res.status(500).json({ error: err.message });
    }
});

function printChessBoard(result) {
    const boardArray = result.board;

    if (!Array.isArray(boardArray)) {
        console.log('No valid board returned:', result);
        return;
    }

    let maxLen = 0;

    boardArray.forEach(row => {
        row.forEach(cell => {
            const val = cell || '.';
            if (val.length > maxLen) maxLen = val.length;
        });
    });

    if (maxLen < 1) maxLen = 1;

    const pad = (str) => (str || '.').padEnd(maxLen, ' ');

    const files = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const labeledFiles = files.map(f => f.padEnd(maxLen, ' ')).join('   ');
    const fileLabels = '    ' + labeledFiles;

    console.log('\nVisual Chess Board:');
    console.log(fileLabels);

    const divider = '  ' + '-'.repeat((maxLen + 3) * 8 + 1);
    console.log(divider);

    boardArray.forEach((row, index) => {
        const rank = 8 - index;
        const line = row.map(pad).join(' | ');
        console.log(`${rank} | ${line} | ${rank}`);
    });

    console.log(divider);
    console.log(fileLabels + '\n');
}

app.post('/reset', (req, res) => {
    const session = sessions.get(req.sessionId);

    if (!session) {
        return res.status(404).json({ error: 'Session not found' });
    }

    session.movesHistory = [];
    session.lastSeen = Date.now();

    res.json({ message: 'Session game reset', movesHistory: [] });
});

app.get('/moves', (req, res) => {
    const session = sessions.get(req.sessionId);
    res.json({ movesHistory: session ? session.movesHistory : [] });
});

setInterval(() => {
    const now = Date.now();

    for (const [id, session] of sessions.entries()) {
        if (now - session.lastSeen > SESSION_TIMEOUT) {
            console.log(`Cleaning up stale session: ${id}`);
            sessions.delete(id);
        }
    }
}, 1000 * 60 * 10);

app.listen(port, '0.0.0.0', () => {
    console.log(`Resilient server active on port ${port}`);
});