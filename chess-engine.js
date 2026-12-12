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
