// Глобальное состояние шахматного движка приложения
const GameState = {
    history: [],         // Массив FEN-строк и ходов всей партии
    currentIdx: -1,      // Текущий просматриваемый ход в плеере
    boardFlipped: false, // Перевернута ли доска (true - за черных)
    metadata: {          // Информация об игроках из PGN
        white: { name: "Белые", rating: "????", title: "" },
        black: { name: "Черные", rating: "????", title: "" }
    }
};

// Функция инициализации интерфейса при запуске
document.addEventListener("DOMContentLoaded", () => {
    initDOMEvents();
});

function initDOMEvents() {
    // Кнопка запуска анализа на экране импорта
    document.getElementById("start-analysis-btn").addEventListener("click", () => {
        const pgnText = document.getElementById("pgn-input").value.trim();
        if (pgnText) {
            parseAndLoadPGN(pgnText);
        } else {
            alert("Пожалуйста, вставьте PGN код вашей партии.");
        }
    });

    // Навигация кнопками плеера под доской
    document.getElementById("btn-first").addEventListener("click", () => jumpToMove(0));
    document.getElementById("btn-prev").addEventListener("click", () => jumpToMove(GameState.currentIdx - 1));
    document.getElementById("btn-next").addEventListener("click", () => jumpToMove(GameState.currentIdx + 1));
    document.getElementById("btn-last").addEventListener("click", () => jumpToMove(GameState.history.length - 1));
}

// Очистка PGN от часов [%clk], времени [%emt], оценок [%eval] и комментариев {}
function cleanPGN(pgn) {
    let clean = pgn;
    // Удаляем все комментарии в фигурных скобках (включая логи часов и оценку личесса)
    clean = clean.replace(/\{[^}]*\}/g, "");
    // Удаляем возможные двойные пробелы и переносы строк
    clean = clean.replace(/\s+/g, " ");
    return clean.trim();
}

// Парсинг метаданных (Имена, Рейтинги, Звания)
function parseMetadata(pgn) {
    const lines = pgn.split('\n');
    lines.forEach(line => {
        if (line.startsWith("[White ")) {
            let name = line.match(/"([^"]+)"/)[1];
            GameState.metadata.white.name = name;
            if (name.toUpperCase().includes("GM")) GameState.metadata.white.title = "GM";
            else if (name.toUpperCase().includes("CM")) GameState.metadata.white.title = "CM";
        }
        if (line.startsWith("[Black ")) {
            let name = line.match(/"([^"]+)"/)[1];
            GameState.metadata.black.name = name;
            if (name.toUpperCase().includes("GM")) GameState.metadata.black.title = "GM";
            else if (name.toUpperCase().includes("CM")) GameState.metadata.black.title = "CM";
        }
        if (line.startsWith("[WhiteElo ")) GameState.metadata.white.rating = line.match(/"([^"]+)"/)[1];
        if (line.startsWith("[BlackElo ")) GameState.metadata.black.rating = line.match(/"([^"]+)"/)[1];
    });
}

// Генерация сетки HTML-доски 8х8
function drawChessBoard() {
    const boardContainer = document.getElementById("chess-board");
    boardContainer.innerHTML = ""; // Очищаем старую доску
    
    boardContainer.style.display = "grid";
    boardContainer.style.gridTemplateColumns = "repeat(8, 1fr)";
    boardContainer.style.gridTemplateRows = "repeat(8, 1fr)";

    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
            const actualRow = GameState.boardFlipped ? row : (7 - row);
            const actualCol = GameState.boardFlipped ? (7 - col) : col;
            
            const square = document.createElement("div");
            square.className = `board-square`;
            square.id = `sq-${actualRow}-${actualCol}`;
            
            square.style.display = "flex";
            square.style.alignItems = "center";
            square.style.justifyContent = "center";
            square.style.position = "relative";
            square.style.width = "100%";
            square.style.height = "100%";
            
            // Профессиональные цвета клеток (Тема "Вудланд / Чесс ком")
            if ((actualRow + actualCol) % 2 === 0) {
                square.style.backgroundColor = "#769656"; // Темно-зеленый
            } else {
                square.style.backgroundColor = "#eeeed2"; // Светло-бежевый
            }

            boardContainer.appendChild(square);
        }
    }
}

// Получение ссылки на красивую SVG фигуру (Используем официальный стабильный репозиторий Lichess)
function getPieceSvgUrl(pieceChar) {
    const isWhite = pieceChar === pieceChar.toUpperCase();
    const colorCode = isWhite ? 'w' : 'b';
    const pieceCode = pieceChar.toLowerCase();
    
    // Стабильный cdn-путь к оригинальным векторным шахматным фигурам
    return `https://lichess1.org{colorCode}${pieceCode}.svg`;
}

// Обновление позиций красивых SVG-фигур на доске на основе FEN
function updateBoardPosition(fen) {
    const squares = document.querySelectorAll(".board-square");
    squares.forEach(sq => sq.innerHTML = "");

    const positionPart = fen.split(" ")[0];
    const rows = positionPart.split("/");

    for (let r = 0; r < 8; r++) {
        let colIdx = 0;
        const rowString = rows[7 - r]; 
        
        for (let i = 0; i < rowString.length; i++) {
            const char = rowString[i];
            if (isNaN(char)) {
                const square = document.getElementById(`sq-${r}-${colIdx}`);
                if (square) {
                    const img = document.createElement("img");
                    img.src = getPieceSvgUrl(char);
                    img.className = "chess-piece";
                    img.style.width = "90%";
                    img.style.height = "90%";
                    img.style.objectFit = "contain";
                    img.style.pointerEvents = "none"; // Чтобы не мешать кликам по клеткам на телефоне
                    
                    square.appendChild(img);
                }
                colIdx++;
            } else {
                colIdx += parseInt(char);
            }
        }
    }
}
// Основная функция загрузки и разбора PGN
function parseAndLoadPGN(rawPgn) {
    // 1. Извлекаем имена, рейтинги и звания игроков
    parseMetadata(rawPgn);
    
    // 2. Очищаем PGN от часов и таймштампов, чтобы chess.js не выдал ошибку
    const cleanPgnText = cleanPGN(rawPgn);
    
    // 3. Инициализируем шахматную библиотеку
    const chess = new Chess();
    
    // Пытаемся загрузить PGN. Если падает, то пробуем вытащить только строку ходов
    if (!chess.load_pgn(cleanPgnText)) {
        // Убираем теги в квадратных скобках, оставляя только ходы
        const movesOnly = cleanPgnText.replace(/\[.*?\]/g, "").trim();
        if (!chess.load_pgn(movesOnly)) {
            alert("Ошибка чтения PGN. Проверьте правильность формата партии.");
            return;
        }
    }

    // 4. Генерируем массив истории партии для нашего плеера
    const movesHistory = chess.history({ verbose: true });
    const tempChess = new Chess(); // Вспомогательный объект для сбора FEN-ов
    
    GameState.history = [{
        fen: STARTING_FEN,
        moveSan: "Старт",
        color: "",
        from: "",
        to: "",
        classification: "book" // Стартовая позиция по умолчанию — теория
    }];

    movesHistory.forEach((move) => {
        tempChess.move(move.san);
        GameState.history.push({
            fen: tempChess.fen(),
            moveSan: move.san,
            color: move.color,
            from: move.from,
            to: move.to,
            classification: "" // Будет заполнено движком Stockfish в следующем блоке
        });
    });

    // 5. Обновляем интерфейс плашек игроков и званий
    updateUIPlayerCards();

    // 6. Отрисовываем графическую доску и выводим список ходов на экран
    drawChessBoard();
    renderMovesListTable();

    // Переключаем экраны (скрываем импорт, показываем анализатор)
    document.getElementById("import-screen").classList.remove("active");
    document.getElementById("main-screen").classList.add("active");

    // Включаем отображение стартовой позиции
    jumpToMove(0);

    // 7. Запускаем Стокфиш для фонового анализа всей партии (Логика в блоках 5 и 6)
    if (typeof startEngineAnalysis === "function") {
        startEngineAnalysis();
    }
}

// Обновление карточек игроков (Имена, Рейтинги, Красивые плашки GM/CM)
function updateUIPlayerCards() {
    const w = GameState.metadata.white;
    const b = GameState.metadata.black;

    // Белые
    const whiteNameEl = document.querySelector(".white-player .player-name");
    const whiteTitleHtml = w.title ? `<span class="title-badge">${w.title}</span>` : "";
    whiteNameEl.innerHTML = `${whiteTitleHtml}${w.name}`;
    document.getElementById("white-rat").innerText = `Рейтинг: ${w.rating}`;

    // Черные
    const blackNameEl = document.querySelector(".black-player .player-name");
    const blackTitleHtml = b.title ? `<span class="title-badge">${b.title}</span>` : "";
    blackNameEl.innerHTML = `${blackTitleHtml}${b.name}`;
    document.getElementById("black-rat").innerText = `Рейтинг: ${b.rating}`;
}

// Генерация таблицы ходов под доской
function renderMovesListTable() {
    const logContainer = document.getElementById("moves-log");
    logContainer.innerHTML = "";

    let rowNum = 1;
    for (let i = 1; i < GameState.history.length; i += 2) {
        // Номер хода
        const numCell = document.createElement("div");
        numCell.className = "move-num-cell";
        numCell.innerText = `${rowNum}.`;
        logContainer.appendChild(numCell);

        // Ход белых
        const whiteMove = GameState.history[i];
        const wCell = document.createElement("div");
        wCell.className = "move-click-cell";
        wCell.id = `move-idx-${i}`;
        wCell.innerHTML = `<span>${whiteMove.moveSan}</span><span class="move-badge" id="badge-${i}"></span>`;
        wCell.addEventListener("click", () => jumpToMove(i));
        logContainer.appendChild(wCell);

        // Ход черных (если он есть в истории)
        if (i + 1 < GameState.history.length) {
            const blackMove = GameState.history[i + 1];
            const bCell = document.createElement("div");
            bCell.className = "move-click-cell";
            bCell.id = `move-idx-${i + 1}`;
            bCell.innerHTML = `<span>${blackMove.moveSan}</span><span class="move-badge" id="badge-${i + 1}"></span>`;
            bCell.addEventListener("click", () => jumpToMove(i + 1));
            logContainer.appendChild(bCell);
        } else {
            // Пустая заглушка для сетки, если партия завершилась на ходе белых
            const emptyCell = document.createElement("div");
            logContainer.appendChild(emptyCell);
        }
        rowNum++;
    }
}

// Шахматный плеер: переход на любой ход партии
function jumpToMove(idx) {
    if (idx < 0 || idx >= GameState.history.length) return;
    
    // Снимаем класс подсветки с прошлого активного хода
    const currentActive = document.querySelector(".move-click-cell.active");
    if (currentActive) currentActive.classList.remove("active");

    GameState.currentIdx = idx;
    const currentPos = GameState.history[idx];

    // Обновляем фигуры на доске
    updateBoardPosition(currentPos.fen);

    // Подсвечиваем текущий ход в таблице логов
    if (idx > 0) {
        const moveCell = document.getElementById(`move-idx-${idx}`);
        if (moveCell) {
            moveCell.classList.add("active");
            moveCell.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
    }

    // Вызываем обновление полосы оценки и показ анимаций (!!) для этого конкретного хода
    if (typeof updateAnalysisUIForCurrentMove === "function") {
        updateAnalysisUIForCurrentMove(idx);
    }
}

// Вспомогательный метод фиксации правильной ссылки для SVG картинок
function getPieceSvgUrl(pieceChar) {
    const isWhite = pieceChar === pieceChar.toUpperCase();
    const colorCode = isWhite ? 'w' : 'b';
    const pieceCode = pieceChar.toLowerCase();
    
    // Прямой неизменяемый путь к чистым SVG-фигурам из репозитория lichess cdn
    return `https://lichess1.org{colorCode}${pieceCode}.svg`;
}
