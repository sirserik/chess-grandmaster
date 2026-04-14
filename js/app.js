// Chess Game - Гроссмейстер
// Uses global Chess from chess-browser.js, getPieceSrc/PIECE_UNICODE from pieces.js, LESSONS from lessons.js

(function() {
'use strict';

// ============ Global State ============
var game = null;
var selectedSquare = null;
var legalMoves = [];
var playerColor = 'w';
var flipped = false;
var engineReady = false;
var engineThinking = false;
var moveHistory = [];
var lastMove = null;
var capturedPieces = { w: [], b: [] };
var pendingPromotion = null;

// Stockfish Worker
var stockfish = null;
var currentEval = 0;

// ============ Initialize ============
document.addEventListener('DOMContentLoaded', function() {
    // Lessons and navigation always work, regardless of chess engine
    initLessons();
    initNavigation();

    if (typeof Chess === 'undefined') {
        document.getElementById('status').textContent = 'ОШИБКА: chess.js не загружена. Перезагрузите страницу.';
        console.error('Chess constructor not found. Check chess-browser.js loading.');
        return;
    }

    game = new Chess();
    initEngine();
    initBoard();
    initControls();
    loadGame(); // Restore saved game if exists
    updateStatus('Загрузка движка Stockfish...');
});

// ============ Stockfish Engine ============
function initEngine() {
    try {
        console.log('[Engine] Creating Stockfish worker...');
        stockfish = new Worker('js/sf.js');
        stockfish.onmessage = handleEngineMessage;
        stockfish.onerror = function(e) {
            console.error('[Engine] Worker error:', e);
            updateStatus('Ошибка движка. Перезагрузите страницу.');
        };
        sendToEngine('uci');
        // Timeout: if engine not ready in 10s, warn user
        setTimeout(function() {
            if (!engineReady) {
                console.warn('[Engine] Not ready after 10s');
                updateStatus('Движок загружается медленно... Подождите.');
            }
        }, 10000);
    } catch (e) {
        console.error('[Engine] Failed to create worker:', e);
        updateStatus('Движок не загружен. Откройте через HTTP-сервер (start.sh).');
    }
}

function sendToEngine(cmd) {
    if (stockfish) {
        stockfish.postMessage(cmd);
    }
}

function handleEngineMessage(event) {
    var line = event.data;
    if (typeof line !== 'string') return;

    if (line === 'uciok') {
        console.log('[Engine] UCI OK - configuring...');
        sendToEngine('setoption name Threads value 1');
        sendToEngine('setoption name Hash value 256');
        sendToEngine('setoption name Skill Level value 20');
        sendToEngine('setoption name UCI_LimitStrength value false');
        sendToEngine('setoption name Move Overhead value 0');
        sendToEngine('isready');
    }

    if (line === 'readyok') {
        engineReady = true;
        console.log('[Engine] READY!');
        updateStatus('Движок готов. Ваш ход!');
        if (game && game.turn() !== playerColor && !game.isGameOver()) {
            engineMove();
        }
    }

    if (line.indexOf('info') === 0 && line.indexOf('score') !== -1) {
        parseEngineInfo(line);
    }

    if (line.indexOf('bestmove') === 0) {
        console.log('[Engine] Best move:', line);
        var parts = line.split(' ');
        var bestMove = parts[1];
        if (bestMove && bestMove !== '(none)') {
            makeEngineMove(bestMove);
        }
        engineThinking = false;
    }
}

function parseEngineInfo(line) {
    var depthMatch = line.match(/depth (\d+)/);
    if (depthMatch) {
        document.getElementById('engine-depth').textContent = 'Глубина: ' + depthMatch[1];
    }

    var nodesMatch = line.match(/nodes (\d+)/);
    if (nodesMatch) {
        var nodes = parseInt(nodesMatch[1]);
        var formatted = nodes > 1000000 ? (nodes / 1000000).toFixed(1) + 'M' :
                       nodes > 1000 ? (nodes / 1000).toFixed(0) + 'K' : nodes;
        document.getElementById('engine-nodes').textContent = 'Узлы: ' + formatted;
    }

    var cpMatch = line.match(/score cp (-?\d+)/);
    var mateMatch = line.match(/score mate (-?\d+)/);

    if (cpMatch) {
        var cp = parseInt(cpMatch[1]);
        if (playerColor === 'b') cp = -cp;
        currentEval = cp / 100;
        updateEvalBar(currentEval);
    } else if (mateMatch) {
        var mate = parseInt(mateMatch[1]);
        if (playerColor === 'b') mate = -mate;
        currentEval = mate > 0 ? 999 : -999;
        document.getElementById('eval-text').textContent = 'М' + Math.abs(mate);
        updateEvalBar(currentEval);
    }

    var pvMatch = line.match(/pv (.+)/);
    if (pvMatch && depthMatch && parseInt(depthMatch[1]) > 5) {
        var moves = pvMatch[1].split(' ').slice(0, 5).join(' ');
        document.getElementById('engine-line').textContent = 'Линия: ' + moves;
    }
}

function updateEvalBar(evalScore) {
    var fill = document.getElementById('eval-fill');
    var text = document.getElementById('eval-text');

    var pct = 50 + (evalScore / 10) * 50;
    pct = Math.max(2, Math.min(98, pct));
    fill.style.width = pct + '%';

    if (Math.abs(evalScore) < 900) {
        var sign = evalScore > 0 ? '+' : '';
        text.textContent = sign + evalScore.toFixed(1);
    }
}

function engineMove() {
    if (!engineReady) { console.warn('[Engine] Not ready, skipping move'); return; }
    if (engineThinking) { console.warn('[Engine] Already thinking'); return; }
    if (game.isGameOver()) return;

    engineThinking = true;
    updateStatus('Stockfish думает...');
    document.getElementById('status').classList.add('thinking');

    var fen = game.fen();
    console.log('[Engine] Sending position:', fen);
    sendToEngine('position fen ' + fen);
    sendToEngine('go movetime 10000');

    // Safety timeout: if no response in 30s, stop
    setTimeout(function() {
        if (engineThinking) {
            console.warn('[Engine] No response in 30s, forcing stop...');
            sendToEngine('stop');
        }
    }, 30000);
}

function makeEngineMove(uciMove) {
    var from = uciMove.substring(0, 2);
    var to = uciMove.substring(2, 4);
    var promotion = uciMove.length > 4 ? uciMove[4] : undefined;

    try {
        // Animate the move: find piece at 'from', move it visually to 'to'
        animateBoardMove(from, to, function() {
            var move = game.move({ from: from, to: to, promotion: promotion });
            if (move) {
                recordMove(move);
                lastMove = { from: from, to: to };
                renderBoard();
                updateMoveList();
                checkGameOver();
                updateStatus('Ваш ход');
                document.getElementById('status').classList.remove('thinking');
            }
        });
    } catch (e) {
        console.error('Engine move error:', e, uciMove);
        engineThinking = false;
    }
}

function animateBoardMove(from, to, callback) {
    var boardEl = document.getElementById('board');
    if (!boardEl) { if (callback) callback(); return; }

    // Find source and target square elements
    var fromEl = boardEl.querySelector('[data-square="' + from + '"]');
    var toEl = boardEl.querySelector('[data-square="' + to + '"]');
    var pieceImg = fromEl ? fromEl.querySelector('.piece-img') : null;

    if (!fromEl || !toEl || !pieceImg) {
        if (callback) callback();
        return;
    }

    var fromRect = fromEl.getBoundingClientRect();
    var toRect = toEl.getBoundingClientRect();
    var dx = toRect.left - fromRect.left;
    var dy = toRect.top - fromRect.top;

    // Animate
    pieceImg.style.transition = 'transform 0.45s cubic-bezier(0.25, 0.1, 0.25, 1)';
    pieceImg.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
    pieceImg.style.zIndex = '10';
    pieceImg.style.position = 'relative';

    // Fade out captured piece
    var capturedImg = toEl.querySelector('.piece-img');
    if (capturedImg) {
        setTimeout(function() {
            capturedImg.style.transition = 'opacity 0.2s';
            capturedImg.style.opacity = '0';
        }, 250);
    }

    setTimeout(function() {
        if (callback) callback();
    }, 500);
}

// ============ Board Rendering ============
function initBoard() {
    renderBoard();
}

function renderBoard() {
    var boardEl = document.getElementById('board');
    boardEl.innerHTML = '';

    for (var row = 0; row < 8; row++) {
        for (var col = 0; col < 8; col++) {
            var r = flipped ? 7 - row : row;
            var c = flipped ? 7 - col : col;
            var file = String.fromCharCode(97 + c);
            var rank = 8 - r;
            var sq = file + rank;
            var isLight = (r + c) % 2 === 0;
            var piece = game.get(sq);

            var squareEl = document.createElement('div');
            squareEl.className = 'square ' + (isLight ? 'light' : 'dark');
            squareEl.dataset.square = sq;

            // Last move highlight
            if (lastMove && (sq === lastMove.from || sq === lastMove.to)) {
                squareEl.classList.add('last-move');
            }

            // Check highlight
            if (piece && piece.type === 'k' && game.isCheck()) {
                if (piece.color === game.turn()) {
                    squareEl.classList.add('check');
                }
            }

            // Selected highlight
            if (selectedSquare === sq) {
                squareEl.classList.add('selected');
            }

            // Piece image
            if (piece) {
                var img = document.createElement('img');
                img.className = 'piece-img';
                img.src = getPieceSrc(piece.color, piece.type);
                img.alt = piece.color + piece.type;
                img.draggable = false;
                squareEl.appendChild(img);
            }

            // Legal move indicators
            if (selectedSquare) {
                var isLegalMove = false;
                for (var mi = 0; mi < legalMoves.length; mi++) {
                    if (legalMoves[mi].to === sq) { isLegalMove = true; break; }
                }
                if (isLegalMove) {
                    var indicator = document.createElement('div');
                    indicator.className = piece ? 'legal-capture' : 'legal-dot';
                    squareEl.appendChild(indicator);
                    squareEl.classList.add('has-legal');
                }
            }

            // Click handler - use closure
            (function(square) {
                squareEl.addEventListener('click', function() { onSquareClick(square); });
            })(sq);

            boardEl.appendChild(squareEl);
        }
    }

    updateCaptured();
    updateCoords();
}

function updateCoords() {
    var files = flipped ? ['h','g','f','e','d','c','b','a'] : ['a','b','c','d','e','f','g','h'];
    var ranks = flipped ? ['1','2','3','4','5','6','7','8'] : ['8','7','6','5','4','3','2','1'];

    var topBottom = document.querySelectorAll('.board-coords-top span, .board-coords-bottom span');
    for (var i = 0; i < topBottom.length; i++) {
        topBottom[i].textContent = files[i % 8];
    }
    var leftRight = document.querySelectorAll('.board-coords-left span, .board-coords-right span');
    for (var j = 0; j < leftRight.length; j++) {
        leftRight[j].textContent = ranks[j % 8];
    }
}

// ============ Interaction ============
function onSquareClick(sq) {
    if (!game) { console.error('Game not initialized'); return; }
    if (game.isGameOver()) { console.log('Game over, ignoring click'); return; }
    if (game.turn() !== playerColor) {
        console.log('Not your turn. game.turn()=' + game.turn() + ' playerColor=' + playerColor);
        return;
    }

    var piece = game.get(sq);
    console.log('Click:', sq, piece ? (piece.color + piece.type) : 'empty', 'selected:', selectedSquare);

    if (selectedSquare) {
        // Check if this square is a legal move target
        var isLegal = false;
        var isPromotion = false;
        for (var i = 0; i < legalMoves.length; i++) {
            if (legalMoves[i].to === sq) {
                isLegal = true;
                // Check promotion flag - chess.js uses 'p' flag for promotion
                if (legalMoves[i].promotion) {
                    isPromotion = true;
                }
                break;
            }
        }

        if (isLegal) {
            if (isPromotion) {
                showPromotionDialog(selectedSquare, sq);
                return;
            }
            makePlayerMove(selectedSquare, sq);
        } else if (piece && piece.color === playerColor) {
            selectSquare(sq);
        } else {
            deselectSquare();
        }
    } else {
        if (piece && piece.color === playerColor) {
            selectSquare(sq);
        }
    }
}

function selectSquare(sq) {
    selectedSquare = sq;
    legalMoves = game.moves({ square: sq, verbose: true });
    renderBoard();
}

function deselectSquare() {
    selectedSquare = null;
    legalMoves = [];
    renderBoard();
}

function makePlayerMove(from, to, promotion) {
    try {
        var moveObj = { from: from, to: to };
        if (promotion) moveObj.promotion = promotion;
        console.log('[Player] Making move:', from, '->', to, promotion || '');
        var move = game.move(moveObj);
        if (move) {
            console.log('[Player] Move OK:', move.san, '| Now turn:', game.turn());
            recordMove(move);
            lastMove = { from: from, to: to };
            selectedSquare = null;
            legalMoves = [];
            renderBoard();
            updateMoveList();

            if (!checkGameOver()) {
                console.log('[Player] Requesting engine move. engineReady:', engineReady);
                setTimeout(function() { engineMove(); }, 300);
            }
        } else {
            console.error('[Player] Move returned null!', moveObj);
            deselectSquare();
        }
    } catch (e) {
        console.error('[Player] Move error:', e);
        deselectSquare();
    }
}

function recordMove(move) {
    moveHistory.push(move);
    if (move.captured) {
        var capturedColor = move.color === 'w' ? 'b' : 'w';
        capturedPieces[capturedColor].push(move.captured);
    }
    saveGame();
}

function showPromotionDialog(from, to) {
    pendingPromotion = { from: from, to: to };
    var modal = document.getElementById('promotion-modal');
    var choices = document.getElementById('promotion-choices');
    choices.innerHTML = '';

    var pieces = ['q', 'r', 'b', 'n'];
    var names = ['Ферзь', 'Ладья', 'Слон', 'Конь'];

    for (var i = 0; i < pieces.length; i++) {
        (function(p, name) {
            var btn = document.createElement('button');
            btn.className = 'promo-btn';
            btn.title = name;
            var img = document.createElement('img');
            img.src = getPieceSrc(playerColor, p);
            img.alt = name;
            btn.appendChild(img);
            btn.addEventListener('click', function() {
                modal.classList.add('hidden');
                makePlayerMove(pendingPromotion.from, pendingPromotion.to, p);
                pendingPromotion = null;
            });
            choices.appendChild(btn);
        })(pieces[i], names[i]);
    }

    modal.classList.remove('hidden');
}

// ============ Game State ============
function checkGameOver() {
    if (!game.isGameOver()) return false;

    var title, text;

    if (game.isCheckmate()) {
        var winner = game.turn() === 'w' ? 'Чёрные' : 'Белые';
        var isPlayerWin = game.turn() !== playerColor;
        title = isPlayerWin ? 'Победа!' : 'Мат!';
        text = isPlayerWin ? 'Поздравляем! Вы победили Stockfish!' : winner + ' поставили мат. Stockfish победил.';
    } else if (game.isDraw()) {
        title = 'Ничья';
        if (game.isStalemate()) text = 'Пат — у противника нет легальных ходов.';
        else if (game.isThreefoldRepetition()) text = 'Троекратное повторение позиции.';
        else if (game.isInsufficientMaterial()) text = 'Недостаточно материала для мата.';
        else text = 'Правило 50 ходов.';
    }

    document.getElementById('gameover-title').textContent = title;
    document.getElementById('gameover-text').textContent = text;
    document.getElementById('gameover-modal').classList.remove('hidden');
    updateStatus(title + ' ' + text);

    return true;
}

function updateStatus(text) {
    document.getElementById('status').textContent = text;
}

function updateCaptured() {
    var order = ['q', 'r', 'b', 'n', 'p'];
    var colors = ['w', 'b'];

    for (var ci = 0; ci < colors.length; ci++) {
        var color = colors[ci];
        var el = document.getElementById(color === 'w' ? 'white-captured' : 'black-captured');
        var sorted = capturedPieces[color].slice().sort(function(a, b) {
            return order.indexOf(a) - order.indexOf(b);
        });
        var display = '';
        for (var pi = 0; pi < sorted.length; pi++) {
            if (pi > 0) display += ' ';
            display += PIECE_UNICODE[color + sorted[pi].toUpperCase()];
        }
        el.textContent = display;
    }
}

function updateMoveList() {
    var el = document.getElementById('move-list');
    el.innerHTML = '';

    // Header row
    var header = document.createElement('div');
    header.className = 'move-row move-header';
    header.innerHTML = '<span class="move-number">#</span>' +
        '<span class="move-white">' + (playerColor === 'w' ? '🧑 Вы' : '🤖 ИИ') + '</span>' +
        '<span class="move-black">' + (playerColor === 'b' ? '🧑 Вы' : '🤖 ИИ') + '</span>';
    el.appendChild(header);

    var history = game.history();
    for (var i = 0; i < history.length; i += 2) {
        var moveNum = Math.floor(i / 2) + 1;
        var row = document.createElement('div');
        row.className = 'move-row';

        var num = document.createElement('span');
        num.className = 'move-number';
        num.textContent = moveNum + '.';

        // White move
        var isWhitePlayer = playerColor === 'w';
        var white = document.createElement('span');
        white.className = 'move-white' + (i === history.length - 1 ? ' move-current' : '');
        white.className += isWhitePlayer ? ' move-player' : ' move-ai';
        white.textContent = history[i];

        row.appendChild(num);
        row.appendChild(white);

        if (history[i + 1]) {
            var isBlackPlayer = playerColor === 'b';
            var black = document.createElement('span');
            black.className = 'move-black' + (i + 1 === history.length - 1 ? ' move-current' : '');
            black.className += isBlackPlayer ? ' move-player' : ' move-ai';
            black.textContent = history[i + 1];
            row.appendChild(black);
        }

        el.appendChild(row);
    }

    el.scrollTop = el.scrollHeight;
}

// ============ Save/Load Game ============
function saveGame() {
    try {
        var state = {
            fen: game.fen(),
            playerColor: playerColor,
            moveHistory: game.history(),
            pgn: game.pgn()
        };
        localStorage.setItem('chess_game', JSON.stringify(state));
    } catch(e) { /* localStorage might not be available */ }
}

function loadGame() {
    try {
        var data = localStorage.getItem('chess_game');
        if (!data) return;
        var state = JSON.parse(data);
        if (!state.fen || !state.playerColor) return;

        // Restore the game by replaying PGN
        var restored = new Chess();
        if (state.pgn) {
            restored.loadPgn(state.pgn);
        } else {
            restored.load(state.fen);
        }

        // Check it's a valid position
        if (restored.fen() === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' && !state.pgn) {
            return; // Default position, nothing to restore
        }

        game = restored;
        playerColor = state.playerColor;
        flipped = playerColor === 'b';

        // Rebuild moveHistory for captured pieces
        moveHistory = [];
        capturedPieces = { w: [], b: [] };
        var moves = game.history({ verbose: true });
        for (var i = 0; i < moves.length; i++) {
            moveHistory.push(moves[i]);
            if (moves[i].captured) {
                var capturedColor = moves[i].color === 'w' ? 'b' : 'w';
                capturedPieces[capturedColor].push(moves[i].captured);
            }
        }

        // Set lastMove
        if (moves.length > 0) {
            var last = moves[moves.length - 1];
            lastMove = { from: last.from, to: last.to };
        }

        // Update UI
        document.getElementById('your-color').textContent = playerColor === 'w' ? 'Белые' : 'Чёрные';
        renderBoard();
        updateMoveList();

        console.log('[Save] Game restored:', moves.length, 'moves, turn:', game.turn());

        // If it's engine's turn, let it move when ready
        if (game.turn() !== playerColor && !game.isGameOver()) {
            var waitForEngine = setInterval(function() {
                if (engineReady) {
                    clearInterval(waitForEngine);
                    engineMove();
                }
            }, 500);
        }
    } catch(e) {
        console.warn('[Save] Could not restore game:', e);
    }
}

// ============ Controls ============
function initControls() {
    document.getElementById('btn-new-white').addEventListener('click', function() { newGame('w'); });
    document.getElementById('btn-new-black').addEventListener('click', function() { newGame('b'); });
    document.getElementById('btn-resign').addEventListener('click', function() {
        if (!game || game.isGameOver()) return;
        if (game.history().length === 0) return; // nothing to resign
        document.getElementById('gameover-title').textContent = 'Вы сдались';
        document.getElementById('gameover-text').textContent = 'Stockfish победил. Начните новую игру!';
        document.getElementById('gameover-modal').classList.remove('hidden');
        updateStatus('Вы сдались.');
        // Stop engine
        if (stockfish) sendToEngine('stop');
        engineThinking = false;
        try { localStorage.removeItem('chess_game'); } catch(e) {}
    });
    document.getElementById('btn-gameover-white').addEventListener('click', function() {
        document.getElementById('gameover-modal').classList.add('hidden');
        newGame('w');
    });
    document.getElementById('btn-gameover-black').addEventListener('click', function() {
        document.getElementById('gameover-modal').classList.add('hidden');
        newGame('b');
    });
    document.getElementById('btn-gameover-close').addEventListener('click', function() {
        document.getElementById('gameover-modal').classList.add('hidden');
    });

    document.getElementById('btn-flip').addEventListener('click', function() {
        flipped = !flipped;
        renderBoard();
    });

    document.getElementById('btn-undo').addEventListener('click', undoMove);

    document.addEventListener('keydown', function(e) {
        // Don't trigger shortcuts when typing in inputs
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

        if (e.key === 'Escape') {
            deselectSquare();
            var modals = document.querySelectorAll('.modal:not(.hidden)');
            for (var i = 0; i < modals.length; i++) modals[i].classList.add('hidden');
        }
        if (e.ctrlKey && e.key === 'z') {
            e.preventDefault();
            undoMove();
        }
    });
}

function newGame(forceColor) {
    // forceColor: 'w' or 'b' or undefined (alternate)
    if (forceColor) {
        playerColor = forceColor;
    } else {
        playerColor = playerColor === 'w' ? 'b' : 'w';
    }
    flipped = playerColor === 'b';

    // Clear saved game
    try { localStorage.removeItem('chess_game'); } catch(e) {}

    game = new Chess();
    selectedSquare = null;
    legalMoves = [];
    lastMove = null;
    moveHistory = [];
    capturedPieces = { w: [], b: [] };
    engineThinking = false;

    // Stop engine if it was thinking
    if (stockfish) sendToEngine('stop');

    document.getElementById('your-color').textContent = playerColor === 'w' ? 'Белые' : 'Чёрные';
    document.getElementById('move-list').innerHTML = '';
    document.getElementById('engine-depth').textContent = 'Глубина: —';
    document.getElementById('engine-nodes').textContent = 'Узлы: —';
    document.getElementById('engine-line').textContent = 'Линия: —';
    document.getElementById('eval-text').textContent = '0.0';
    document.getElementById('eval-fill').style.width = '50%';

    renderBoard();

    if (playerColor === 'b' && engineReady) {
        updateStatus('Stockfish думает...');
        setTimeout(function() { engineMove(); }, 500);
    } else if (playerColor === 'b' && !engineReady) {
        updateStatus('Ожидание движка... Попробуйте через пару секунд.');
        // Retry when engine becomes ready
        var checkReady = setInterval(function() {
            if (engineReady) {
                clearInterval(checkReady);
                if (playerColor === 'b' && game.turn() === 'w') {
                    engineMove();
                }
            }
        }, 500);
    } else {
        updateStatus('Ваш ход!');
    }
}

function undoMove() {
    if (engineThinking) return;

    if (moveHistory.length >= 2) {
        game.undo();
        game.undo();
        moveHistory.pop();
        moveHistory.pop();

        capturedPieces = { w: [], b: [] };
        for (var i = 0; i < moveHistory.length; i++) {
            if (moveHistory[i].captured) {
                var capturedColor = moveHistory[i].color === 'w' ? 'b' : 'w';
                capturedPieces[capturedColor].push(moveHistory[i].captured);
            }
        }

        lastMove = moveHistory.length > 0
            ? { from: moveHistory[moveHistory.length-1].from, to: moveHistory[moveHistory.length-1].to }
            : null;

        selectedSquare = null;
        legalMoves = [];
        renderBoard();
        updateMoveList();
        updateStatus('Ваш ход');
    } else if (moveHistory.length === 1 && game.turn() === playerColor) {
        game.undo();
        moveHistory.pop();
        capturedPieces = { w: [], b: [] };
        lastMove = null;
        selectedSquare = null;
        legalMoves = [];
        renderBoard();
        updateMoveList();
        updateStatus('Ваш ход');
    }
}

// ============ Navigation ============
function initNavigation() {
    var navBtns = document.querySelectorAll('.nav-btn');
    for (var i = 0; i < navBtns.length; i++) {
        (function(btn) {
            btn.addEventListener('click', function() {
                var view = btn.dataset.view;
                var allBtns = document.querySelectorAll('.nav-btn');
                for (var j = 0; j < allBtns.length; j++) allBtns[j].classList.remove('active');
                btn.classList.add('active');
                var allViews = document.querySelectorAll('.view');
                for (var k = 0; k < allViews.length; k++) allViews[k].classList.remove('active');
                document.getElementById(view + '-view').classList.add('active');
            });
        })(navBtns[i]);
    }
}

// ============ Lessons ============
function initLessons() {
    var lessons = window.LESSONS;
    if (!lessons || !lessons.length) {
        console.error('LESSONS not loaded');
        return;
    }

    var listEl = document.getElementById('lesson-list');
    if (!listEl) return;

    var catLabel = { basics: 'Основы', tactics: 'Тактика', strategy: 'Стратегия' };
    var currentCategory = '';

    // Build sidebar lesson list
    for (var li = 0; li < lessons.length; li++) {
        var lesson = lessons[li];

        if (lesson.category !== currentCategory) {
            currentCategory = lesson.category;
            var header = document.createElement('div');
            header.style.cssText = 'padding: 12px 0 6px; font-size: 0.8rem; color: var(--text-dim); text-transform: uppercase; letter-spacing: 1px;';
            header.textContent = catLabel[currentCategory] || currentCategory;
            listEl.appendChild(header);
        }

        var item = document.createElement('div');
        item.className = 'lesson-item';
        item.dataset.lessonIndex = li;
        item.innerHTML = '<div class="lesson-title">' + lesson.title + '</div><div class="lesson-desc">' + lesson.desc + '</div>';

        (function(les, itm) {
            itm.addEventListener('click', function() { showLesson(les, itm); });
        })(lesson, item);

        listEl.appendChild(item);
    }

    // Make welcome category cards clickable
    var categories = document.querySelectorAll('.category');
    var catMap = ['basics', 'tactics', 'strategy'];
    for (var ci = 0; ci < categories.length; ci++) {
        categories[ci].style.cursor = 'pointer';
        (function(catName) {
            categories[ci].addEventListener('click', function() {
                // Find first lesson with this category
                for (var fi = 0; fi < lessons.length; fi++) {
                    if (lessons[fi].category === catName) {
                        var items = document.querySelectorAll('.lesson-item');
                        // Find matching item by index
                        for (var ii = 0; ii < items.length; ii++) {
                            if (items[ii].dataset.lessonIndex == fi) {
                                showLesson(lessons[fi], items[ii]);
                                return;
                            }
                        }
                    }
                }
            });
        })(catMap[ci]);
    }

    console.log('Lessons initialized:', lessons.length, 'lessons');
}

// ============ Lesson AI Analyzer ============
var analysisWorker = null;
var analysisReady = false;
var analysisCallback = null;
var analysisLines = [];

function initAnalysisEngine() {
    if (analysisWorker) return;
    try {
        analysisWorker = new Worker('js/sf.js');
        analysisWorker.onmessage = function(e) {
            var line = e.data;
            if (typeof line !== 'string') return;
            if (line === 'uciok') {
                analysisWorker.postMessage('setoption name Threads value 1');
                analysisWorker.postMessage('setoption name Hash value 64');
                analysisWorker.postMessage('setoption name MultiPV value 3');
                analysisWorker.postMessage('isready');
            }
            if (line === 'readyok') {
                analysisReady = true;
            }
            if (line.indexOf('info') === 0 && line.indexOf(' pv ') !== -1) {
                parseAnalysisLine(line);
            }
            if (line.indexOf('bestmove') === 0) {
                if (analysisCallback) {
                    analysisCallback(analysisLines);
                    analysisCallback = null;
                }
            }
        };
        analysisWorker.postMessage('uci');
    } catch(e) {
        console.error('Analysis engine failed:', e);
    }
}

function parseAnalysisLine(line) {
    var pvIdx = line.match(/multipv (\d+)/);
    var depthM = line.match(/depth (\d+)/);
    var cpM = line.match(/score cp (-?\d+)/);
    var mateM = line.match(/score mate (-?\d+)/);
    var pvM = line.match(/ pv (.+)/);
    var nodesM = line.match(/nodes (\d+)/);

    if (!pvIdx || !pvM) return;
    var idx = parseInt(pvIdx[1]) - 1;
    var depth = depthM ? parseInt(depthM[1]) : 0;
    if (depth < 10) return; // only show deep analysis

    var evalText = '';
    var evalNum = 0;
    if (cpM) {
        evalNum = parseInt(cpM[1]) / 100;
        var sign = evalNum > 0 ? '+' : '';
        evalText = sign + evalNum.toFixed(1);
    } else if (mateM) {
        var mate = parseInt(mateM[1]);
        evalText = (mate > 0 ? '+' : '') + 'М' + Math.abs(mate);
        evalNum = mate > 0 ? 100 : -100;
    }

    var moves = pvM[1].split(' ');
    analysisLines[idx] = {
        eval: evalText,
        evalNum: evalNum,
        depth: depth,
        moves: moves,
        bestMove: moves[0],
        nodes: nodesM ? parseInt(nodesM[1]) : 0
    };
}

function analyzePosition(fen, callback) {
    if (!analysisReady) {
        initAnalysisEngine();
        // Retry after init
        setTimeout(function() { analyzePosition(fen, callback); }, 500);
        return;
    }
    analysisLines = [];
    analysisCallback = callback;
    analysisWorker.postMessage('stop');
    analysisWorker.postMessage('position fen ' + fen);
    analysisWorker.postMessage('go depth 18');
}

function uciToText(uci) {
    if (!uci) return '';
    var from = uci.substring(0, 2);
    var to = uci.substring(2, 4);
    var promo = uci.length > 4 ? '=' + uci[4].toUpperCase() : '';
    return from + '-' + to + promo;
}

function getEvalExplanation(lines, fen) {
    if (!lines || !lines.length || !lines[0]) return 'Анализ недоступен.';

    var best = lines[0];
    var turn = fen.split(' ')[1] || 'w';
    var turnName = turn === 'w' ? 'Белые' : 'Чёрные';
    var evalN = best.evalNum;
    // Flip eval for black's perspective display
    var displayEval = turn === 'b' ? -evalN : evalN;

    var verdict = '';
    if (Math.abs(displayEval) > 50) {
        verdict = displayEval > 0 ? turnName + ' выигрывают (форсированный мат).' : 'Противник выигрывает (форсированный мат).';
    } else if (Math.abs(displayEval) > 3) {
        verdict = displayEval > 0 ? turnName + ' имеют решающее преимущество.' : 'У противника решающее преимущество.';
    } else if (Math.abs(displayEval) > 1.5) {
        verdict = displayEval > 0 ? turnName + ' имеют серьёзное преимущество.' : 'У противника серьёзное преимущество.';
    } else if (Math.abs(displayEval) > 0.5) {
        verdict = displayEval > 0 ? turnName + ' стоят чуть лучше.' : 'У противника небольшое преимущество.';
    } else {
        verdict = 'Позиция примерно равная.';
    }

    var html = '<div class="ai-verdict">' + verdict + '</div>';
    html += '<div class="ai-eval-badge" style="background:' + (displayEval >= 0 ? 'rgba(0,180,80,0.2)' : 'rgba(220,50,50,0.2)') + '">';
    html += 'Оценка: <b>' + best.eval + '</b> (глубина ' + best.depth + ')';
    html += '</div>';

    // Best lines
    html += '<div class="ai-lines">';
    for (var i = 0; i < Math.min(lines.length, 3); i++) {
        if (!lines[i]) continue;
        var lineNum = i + 1;
        var movesStr = '';
        for (var m = 0; m < Math.min(lines[i].moves.length, 6); m++) {
            movesStr += uciToText(lines[i].moves[m]);
            if (m < Math.min(lines[i].moves.length, 6) - 1) movesStr += ' ';
        }
        var isBest = i === 0 ? ' ai-line-best' : '';
        html += '<div class="ai-line' + isBest + '">';
        html += '<span class="ai-line-num">' + lineNum + '.</span>';
        html += '<span class="ai-line-eval">' + lines[i].eval + '</span>';
        html += '<span class="ai-line-moves">' + movesStr + '</span>';
        html += '</div>';
    }
    html += '</div>';

    // Explain best move
    var bestFrom = best.bestMove.substring(0, 2);
    var bestTo = best.bestMove.substring(2, 4);
    html += '<div class="ai-recommendation">';
    html += '<b>Лучший ход:</b> <span class="ai-best-move">' + uciToText(best.bestMove) + '</span>';
    html += '</div>';

    return { html: html, bestFrom: bestFrom, bestTo: bestTo };
}

// ============ Interactive Lesson System ============
var currentLessonBoard = null;
var currentLessonIdx = -1;
var currentStepIdx = 0;

function findLessonItem(lessonIdx) {
    var items = document.querySelectorAll('.lesson-item');
    for (var i = 0; i < items.length; i++) {
        if (items[i].dataset.lessonIndex == lessonIdx) return items[i];
    }
    return null;
}

function showLesson(lesson, itemEl) {
    var lessons = window.LESSONS;

    // Highlight active sidebar item
    var allItems = document.querySelectorAll('.lesson-item');
    for (var i = 0; i < allItems.length; i++) allItems[i].classList.remove('active');
    if (itemEl) itemEl.classList.add('active');
    if (itemEl) itemEl.scrollIntoView({ block: 'nearest' });

    // Find lesson index
    currentLessonIdx = -1;
    for (var j = 0; j < lessons.length; j++) {
        if (lessons[j].id === lesson.id) { currentLessonIdx = j; break; }
    }
    currentStepIdx = 0;

    var contentEl = document.getElementById('lesson-content');
    contentEl.innerHTML = '';

    // Header with back button and title
    var header = document.createElement('div');
    header.className = 'lesson-header';
    header.innerHTML = '<h1>' + lesson.title + '</h1>' +
        '<span style="color:var(--text-dim); font-size:0.85rem;">Урок ' + (currentLessonIdx + 1) + ' из ' + lessons.length + '</span>';
    contentEl.appendChild(header);

    // Interactive area: board + text
    var interactive = document.createElement('div');
    interactive.className = 'lesson-interactive';

    var boardContainer = document.createElement('div');
    boardContainer.id = 'lesson-board-container';
    interactive.appendChild(boardContainer);

    var textPanel = document.createElement('div');
    textPanel.className = 'lesson-text-panel';
    textPanel.id = 'lesson-text';
    interactive.appendChild(textPanel);

    contentEl.appendChild(interactive);

    // Step controls
    var controls = document.createElement('div');
    controls.className = 'step-controls';

    var prevBtn = document.createElement('button');
    prevBtn.className = 'btn';
    prevBtn.id = 'step-prev';
    prevBtn.textContent = '\u2190 Назад';
    prevBtn.addEventListener('click', function() { goStep(-1); });

    var progressWrap = document.createElement('div');
    progressWrap.style.cssText = 'display:flex; flex-direction:column; align-items:center; gap:6px;';

    var progress = document.createElement('div');
    progress.className = 'step-progress';
    progress.id = 'step-dots';

    var stepLabel = document.createElement('div');
    stepLabel.className = 'step-label';
    stepLabel.id = 'step-label';

    progressWrap.appendChild(progress);
    progressWrap.appendChild(stepLabel);

    var nextBtn = document.createElement('button');
    nextBtn.className = 'btn btn-primary';
    nextBtn.id = 'step-next';
    nextBtn.textContent = 'Далее \u2192';
    nextBtn.addEventListener('click', function() { goStep(1); });

    controls.appendChild(prevBtn);
    controls.appendChild(progressWrap);
    controls.appendChild(nextBtn);
    contentEl.appendChild(controls);

    // Next/prev lesson navigation
    var lessonNav = document.createElement('div');
    lessonNav.className = 'lesson-nav';
    lessonNav.id = 'lesson-bottom-nav';

    if (currentLessonIdx > 0) {
        var prevLessonBtn = document.createElement('button');
        prevLessonBtn.className = 'btn';
        prevLessonBtn.textContent = '\u2190 ' + lessons[currentLessonIdx - 1].title;
        (function(pi) {
            prevLessonBtn.addEventListener('click', function() {
                showLesson(lessons[pi], findLessonItem(pi));
            });
        })(currentLessonIdx - 1);
        lessonNav.appendChild(prevLessonBtn);
    } else {
        lessonNav.appendChild(document.createElement('span'));
    }

    if (currentLessonIdx < lessons.length - 1) {
        var nextLessonBtn = document.createElement('button');
        nextLessonBtn.className = 'btn btn-primary';
        nextLessonBtn.textContent = lessons[currentLessonIdx + 1].title + ' \u2192';
        (function(ni) {
            nextLessonBtn.addEventListener('click', function() {
                showLesson(lessons[ni], findLessonItem(ni));
            });
        })(currentLessonIdx + 1);
        lessonNav.appendChild(nextLessonBtn);
    }

    contentEl.appendChild(lessonNav);

    // Init board
    currentLessonBoard = new LessonBoard(boardContainer);

    // Build step dots
    buildStepDots(lesson.steps.length);

    // Show first step
    showStep(lesson, 0, false);

    contentEl.scrollTop = 0;
}

function buildStepDots(count) {
    var dotsEl = document.getElementById('step-dots');
    dotsEl.innerHTML = '';
    for (var i = 0; i < count; i++) {
        var dot = document.createElement('div');
        dot.className = 'step-dot' + (i === 0 ? ' active' : '');
        dotsEl.appendChild(dot);
    }
}

function updateStepDots(stepIdx, total) {
    var dots = document.querySelectorAll('.step-dot');
    for (var i = 0; i < dots.length; i++) {
        dots[i].className = 'step-dot';
        if (i < stepIdx) dots[i].classList.add('done');
        if (i === stepIdx) dots[i].classList.add('active');
    }
    document.getElementById('step-label').textContent = 'Шаг ' + (stepIdx + 1) + ' из ' + total;
}

function showStep(lesson, stepIdx, animate) {
    var steps = lesson.steps;
    if (stepIdx < 0 || stepIdx >= steps.length) return;

    currentStepIdx = stepIdx;
    var step = steps[stepIdx];

    // Update text + AI button
    var textHtml = step.text;
    textHtml += '<div class="ai-section">';
    textHtml += '<button class="btn ai-ask-btn" id="ai-ask-btn">🤖 Спросить ИИ: как сыграть?</button>';
    textHtml += '<div id="ai-analysis" class="ai-analysis hidden"></div>';
    textHtml += '</div>';
    document.getElementById('lesson-text').innerHTML = textHtml;

    // Bind AI button
    document.getElementById('ai-ask-btn').addEventListener('click', function() {
        var btn = document.getElementById('ai-ask-btn');
        var panel = document.getElementById('ai-analysis');
        btn.disabled = true;
        btn.textContent = '🤖 Анализирую...';
        btn.classList.add('thinking');
        panel.classList.remove('hidden');
        panel.innerHTML = '<div class="ai-loading">Stockfish думает...</div>';

        initAnalysisEngine();
        var fenToAnalyze = step.fen;
        // Add full FEN with turn info if not present
        if (fenToAnalyze.split(' ').length === 1) {
            fenToAnalyze += ' w - - 0 1';
        }
        analyzePosition(fenToAnalyze, function(lines) {
            btn.textContent = '🤖 Анализ готов';
            btn.classList.remove('thinking');
            var result = getEvalExplanation(lines, fenToAnalyze);
            if (typeof result === 'string') {
                panel.innerHTML = result;
            } else {
                panel.innerHTML = result.html;
                // Show best move arrow on board
                if (currentLessonBoard && result.bestFrom && result.bestTo) {
                    var existingArrows = currentLessonBoard.arrows.slice();
                    existingArrows.push([result.bestFrom, result.bestTo, 'rgba(0,120,255,0.9)']);
                    currentLessonBoard.arrows = existingArrows;
                    currentLessonBoard.renderArrows();
                }
            }
        });
    });

    // Update buttons
    document.getElementById('step-prev').disabled = (stepIdx === 0);
    document.getElementById('step-prev').style.visibility = stepIdx === 0 ? 'hidden' : 'visible';

    var nextBtn = document.getElementById('step-next');
    if (stepIdx === steps.length - 1) {
        nextBtn.textContent = 'Готово \u2713';
        nextBtn.style.visibility = 'visible';
    } else {
        nextBtn.textContent = 'Далее \u2192';
        nextBtn.style.visibility = 'visible';
    }

    updateStepDots(stepIdx, steps.length);

    // Handle animation
    if (animate && step.animate && step.prevFen) {
        // Set previous position first, then animate
        currentLessonBoard.setPosition(step.prevFen, {
            highlights: [],
            arrows: []
        });
        setTimeout(function() {
            currentLessonBoard.animateMove(step.animate.from, step.animate.to, function() {
                // After animation, set final highlights/arrows
                currentLessonBoard.highlights = step.highlights || [];
                currentLessonBoard.arrows = step.arrows || [];
                currentLessonBoard.renderArrows();
                // Re-render to apply highlights
                var finalPos = parseFEN(step.fen);
                currentLessonBoard.position = finalPos;
                currentLessonBoard.highlights = step.highlights || [];
                currentLessonBoard.arrows = step.arrows || [];
                currentLessonBoard.render();
            });
        }, 200);
    } else {
        // No animation, just set position
        currentLessonBoard.setPosition(step.fen, {
            highlights: step.highlights || [],
            arrows: step.arrows || []
        });
    }
}

function goStep(direction) {
    var lessons = window.LESSONS;
    var lesson = lessons[currentLessonIdx];
    if (!lesson) return;

    var newStep = currentStepIdx + direction;

    if (newStep >= lesson.steps.length) {
        // Go to next lesson
        if (currentLessonIdx < lessons.length - 1) {
            showLesson(lessons[currentLessonIdx + 1], findLessonItem(currentLessonIdx + 1));
        }
        return;
    }

    if (newStep < 0) return;

    showStep(lesson, newStep, direction > 0);
}

function showLessonsWelcome() {
    var allItems = document.querySelectorAll('.lesson-item');
    for (var i = 0; i < allItems.length; i++) allItems[i].classList.remove('active');

    var contentEl = document.getElementById('lesson-content');
    contentEl.innerHTML = '<div class="lesson-welcome">' +
        '<h1>Добро пожаловать в школу шахмат!</h1>' +
        '<p>Выберите урок из списка слева или выберите категорию:</p>' +
        '<div class="lesson-categories" id="welcome-cats">' +
            '<div class="category" data-cat="basics" style="cursor:pointer"><span class="category-icon">\u265F</span><h3>Основы</h3><p>Правила, ходы фигур</p></div>' +
            '<div class="category" data-cat="tactics" style="cursor:pointer"><span class="category-icon">\u265E</span><h3>Тактика</h3><p>Вилки, связки</p></div>' +
            '<div class="category" data-cat="strategy" style="cursor:pointer"><span class="category-icon">\u265C</span><h3>Стратегия</h3><p>Дебют, эндшпиль</p></div>' +
        '</div></div>';

    var cats = document.querySelectorAll('#welcome-cats .category');
    for (var ci = 0; ci < cats.length; ci++) {
        (function(catEl) {
            catEl.addEventListener('click', function() {
                var catName = catEl.dataset.cat;
                var lessons = window.LESSONS;
                for (var fi = 0; fi < lessons.length; fi++) {
                    if (lessons[fi].category === catName) {
                        showLesson(lessons[fi], findLessonItem(fi));
                        return;
                    }
                }
            });
        })(cats[ci]);
    }
}

})(); // end IIFE
