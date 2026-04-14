// Interactive Lesson Board with animations
// Renders a mini chess board, highlights squares, draws arrows, animates moves

function parseFEN(fen) {
    var pos = {};
    var rows = fen.split(' ')[0].split('/');
    for (var r = 0; r < 8; r++) {
        var col = 0;
        for (var i = 0; i < rows[r].length; i++) {
            var ch = rows[r][i];
            if (ch >= '1' && ch <= '8') {
                col += parseInt(ch);
            } else {
                var file = String.fromCharCode(97 + col);
                var rank = 8 - r;
                var color = ch === ch.toUpperCase() ? 'w' : 'b';
                var type = ch.toLowerCase();
                pos[file + rank] = { color: color, type: type };
                col++;
            }
        }
    }
    return pos;
}

function LessonBoard(containerEl) {
    this.container = containerEl;
    this.position = {};
    this.highlights = [];
    this.arrows = [];
    this.flipped = false;
    this.animating = false;
    this.build();
}

LessonBoard.prototype.build = function() {
    this.container.innerHTML = '';
    this.container.className = 'lesson-board-wrap';

    this.boardEl = document.createElement('div');
    this.boardEl.className = 'lb-board';

    // SVG overlay for arrows
    this.svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svgEl.setAttribute('class', 'lb-arrows');
    this.svgEl.setAttribute('viewBox', '0 0 800 800');
    this.svgEl.innerHTML = '<defs><marker id="ah" markerWidth="12" markerHeight="8" refX="10" refY="4" orient="auto"><polygon points="0 0, 12 4, 0 8" fill="rgba(0,180,80,0.85)"/></marker></defs>';

    var wrapper = document.createElement('div');
    wrapper.className = 'lb-wrapper';
    wrapper.appendChild(this.boardEl);
    wrapper.appendChild(this.svgEl);
    this.container.appendChild(wrapper);
};

LessonBoard.prototype.sqToCoord = function(sq) {
    var file = sq.charCodeAt(0) - 97;
    var rank = parseInt(sq[1]) - 1;
    var x = this.flipped ? 7 - file : file;
    var y = this.flipped ? rank : 7 - rank;
    return { x: x, y: y };
};

LessonBoard.prototype.setPosition = function(fen, opts) {
    opts = opts || {};
    this.position = parseFEN(fen);
    this.highlights = opts.highlights || [];
    this.arrows = opts.arrows || [];
    this.render();
};

LessonBoard.prototype.render = function() {
    this.boardEl.innerHTML = '';

    for (var row = 0; row < 8; row++) {
        for (var col = 0; col < 8; col++) {
            var r = this.flipped ? 7 - row : row;
            var c = this.flipped ? 7 - col : col;
            var file = String.fromCharCode(97 + c);
            var rank = 8 - r;
            var sq = file + rank;
            var isLight = (r + c) % 2 === 0;

            var sqEl = document.createElement('div');
            sqEl.className = 'lb-sq ' + (isLight ? 'lb-light' : 'lb-dark');
            sqEl.dataset.sq = sq;

            // Highlight
            var hlType = this.getHighlightType(sq);
            if (hlType) sqEl.classList.add('lb-hl-' + hlType);

            // Piece
            var piece = this.position[sq];
            if (piece) {
                var img = document.createElement('img');
                img.className = 'lb-piece';
                img.src = getPieceSrc(piece.color, piece.type);
                img.dataset.sq = sq;
                img.draggable = false;
                sqEl.appendChild(img);
            }

            // Coordinate label on edges
            if (col === 0) {
                var rankLabel = document.createElement('span');
                rankLabel.className = 'lb-coord lb-rank';
                rankLabel.textContent = rank;
                sqEl.appendChild(rankLabel);
            }
            if (row === 7) {
                var fileLabel = document.createElement('span');
                fileLabel.className = 'lb-coord lb-file';
                fileLabel.textContent = file;
                sqEl.appendChild(fileLabel);
            }

            this.boardEl.appendChild(sqEl);
        }
    }

    this.renderArrows();
};

LessonBoard.prototype.getHighlightType = function(sq) {
    for (var i = 0; i < this.highlights.length; i++) {
        var h = this.highlights[i];
        if (typeof h === 'string' && h === sq) return 'move';
        if (h.sq === sq) return h.type || 'move';
    }
    return null;
};

LessonBoard.prototype.renderArrows = function() {
    // Clear previous arrows (keep defs)
    var lines = this.svgEl.querySelectorAll('line');
    for (var i = 0; i < lines.length; i++) lines[i].remove();

    for (var a = 0; a < this.arrows.length; a++) {
        var arrow = this.arrows[a];
        var from = this.sqToCoord(arrow[0]);
        var to = this.sqToCoord(arrow[1]);
        var color = arrow[2] || 'rgba(0,180,80,0.85)';

        var line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', from.x * 100 + 50);
        line.setAttribute('y1', from.y * 100 + 50);
        line.setAttribute('x2', to.x * 100 + 50);
        line.setAttribute('y2', to.y * 100 + 50);
        line.setAttribute('stroke', color);
        line.setAttribute('stroke-width', '14');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('marker-end', 'url(#ah)');
        line.setAttribute('opacity', '0.8');
        this.svgEl.appendChild(line);
    }
};

LessonBoard.prototype.animateMove = function(from, to, callback) {
    var self = this;
    if (self.animating) { if (callback) callback(); return; }
    self.animating = true;

    var fromCoord = self.sqToCoord(from);
    var toCoord = self.sqToCoord(to);

    // Find the piece image at 'from' square
    var pieceImg = self.boardEl.querySelector('.lb-piece[data-sq="' + from + '"]');
    if (!pieceImg) {
        self.animating = false;
        if (callback) callback();
        return;
    }

    var sqSize = self.boardEl.offsetWidth / 8;
    var dx = (toCoord.x - fromCoord.x) * sqSize;
    var dy = (toCoord.y - fromCoord.y) * sqSize;

    pieceImg.style.transition = 'transform 0.5s cubic-bezier(0.25, 0.1, 0.25, 1)';
    pieceImg.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
    pieceImg.style.zIndex = '10';

    // Remove captured piece if any
    var capturedImg = self.boardEl.querySelector('.lb-piece[data-sq="' + to + '"]');
    if (capturedImg && capturedImg !== pieceImg) {
        setTimeout(function() {
            capturedImg.style.transition = 'opacity 0.2s';
            capturedImg.style.opacity = '0';
        }, 300);
    }

    setTimeout(function() {
        self.animating = false;
        // Update position and re-render
        var piece = self.position[from];
        delete self.position[from];
        if (piece) self.position[to] = piece;
        self.render();
        if (callback) callback();
    }, 550);
};

// Expose globally
window.LessonBoard = LessonBoard;
window.parseFEN = parseFEN;
