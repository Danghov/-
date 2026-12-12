// Конфигурация анализатора
const AnalysisConfig = {
    // Используем официальный стабильный WASM Stockfish от шахматного репозитория
    stockfishUrl: "https://cloudflare.com",
    depth: 12,              // Оптимальная глубина для мгновенного анализа на телефонах
    multiPv: 2,             // Считать 2 лучшие линии одновременно, чтобы выводить их снизу
};

// Состояние анализатора
const AnalyzerState = {
    engineWorker: null,
    isEngineReady: false,
    analysisQueue: [],
    currentAnalysisIdx: -1,
    evalCache: {}          // Кэш для хранения оценок каждого хода: { idx: { eval: 0.5, type: 'cp', lines: [] } }
};

// Инициализация Stockfish Web Worker
function initStockfish() {
    return new Promise((resolve) => {
        try {
            // Создаем воркер Стокфиша напрямую через Blob, чтобы избежать проблем с CORS на GitHub Pages
            const blobCode = `importScripts("${AnalysisConfig.stockfishUrl}");`;
            const blob = new Blob([blobCode], { type: "application/javascript" });
            const workerUrl = URL.createObjectURL(blob);
            
            AnalyzerState.engineWorker = new Worker(workerUrl);
            
            // Настраиваем отправку команд движку
            sendEngineCmd("uci");
            
            AnalyzerState.engineWorker.onmessage = (e) => {
                const line = e.target ? e.target.data : e.data;
                parseEngineResponse(line);
                
                if (line === "uciok") {
                    sendEngineCmd(`setoption name MultiPV value ${AnalysisConfig.multiPv}`);
                    sendEngineCmd("isready");
                }
                if (line === "readyok") {
                    AnalyzerState.isEngineReady = true;
                    resolve(true);
                }
            };
        } catch (err) {
            console.error("Не удалось запустить Stockfish Worker:", err);
            document.getElementById("top-line-1").innerText = "Ошибка запуска движка локально.";
        }
    });
}

// Вспомогательная функция отправки команд Стокфишу
function sendEngineCmd(cmd) {
    if (AnalyzerState.engineWorker) {
        AnalyzerState.engineWorker.postMessage(cmd);
    }
}

// Запуск полного анализа всей загруженной партии
async function startEngineAnalysis() {
    if (!AnalyzerState.isEngineReady) {
        document.getElementById("top-line-1").innerText = "Запуск локального движка...";
        await initStockfish();
    }
    
    document.getElementById("top-line-1").innerText = "Анализ партии начался...";
    
    // Формируем очередь ходов на анализ (пропускаем стартовую позицию idx:0)
    AnalyzerState.analysisQueue = [];
    for (let i = 1; i < GameState.history.length; i++) {
        AnalyzerState.analysisQueue.push(i);
    }
    
    analyzeNextInQueue();
}

// Анализ следующего хода из очереди
function analyzeNextInQueue() {
    if (AnalyzerState.analysisQueue.length === 0) {
        // Партия полностью проанализирована! Считаем итоговую точность
        calculateFinalGameAccuracy();
        return;
    }
    
    const nextIdx = AnalyzerState.analysisQueue.shift();
    AnalyzerState.currentAnalysisIdx = nextIdx;
    
    const position = GameState.history[nextIdx];
    
    // Перед ходом игрока нам нужно знать оценку предыдущей позиции, чтобы понять качество хода
    sendEngineCmd("stop");
    sendEngineCmd(`position fen ${GameState.history[nextIdx - 1].fen}`);
    sendEngineCmd(`go depth ${AnalysisConfig.depth}`);
}

// Переменные для сбора лучших линий от Стокфиша во время разбора строки
let currentMoveLines = [];

// Парсинг ответов Стокфиша в реальном времени
function parseEngineResponse(line) {
    if (!line.startsWith("info depth")) return;
    
    // Извлекаем оценку (cp — пешки, mate — мат)
    let scoreMatch = line.match(/score cp (-?\d+)/);
    let mateMatch = line.match(/score mate (-?\d+)/);
    let pvMatch = line.match(/ pv (.+)/);
    let multipvMatch = line.match(/multiv (\d+)/) || line.match(/multipv (\d+)/);
    
    let evalScore = 0;
    let evalType = "cp";
    
    if (scoreMatch) {
        evalScore = parseInt(scoreMatch[1]) / 100;
        // Переворачиваем оценку, если ход черных, так как стокфиш выдает оценку с точки зрения ходящей стороны
        const moveColor = GameState.history[AnalyzerState.currentAnalysisIdx]?.color;
        if (moveColor === 'b') evalScore = -evalScore;
    } else if (mateMatch) {
        evalScore = parseInt(mateMatch[1]);
        evalType = "mate";
        const moveColor = GameState.history[AnalyzerState.currentAnalysisIdx]?.color;
        if (moveColor === 'b') evalScore = -evalScore;
    }
    
    let pvMoves = pvMatch ? pvMatch[1].split(" ") : [];
    let mpIndex = multipvMatch ? parseInt(multipvMatch[1]) : 1;
    
    // Сохраняем линии для отображения на экране смартфона
    if (pvMoves.length > 0) {
        currentMoveLines[mpIndex - 1] = {
            score: evalScore,
            type: evalType,
            move: pvMoves[0], // Первый лучший ход линии
            fullLine: pvMoves.slice(0, 4).join(" ") // Короткий вариант линии
        };
    }
    
    // Проверяем, закончил ли движок считать этот ход на заданной глубине
    if (line.includes(`depth ${AnalysisConfig.depth}`) && line.includes("nodes")) {
        saveMoveAnalysisResult(AnalyzerState.currentAnalysisIdx, evalScore, evalType, [...currentMoveLines]);
        currentMoveLines = [];
        
        // Переходим к следующему ходу партии
        setTimeout(analyzeNextInQueue, 50);
    }
}
// Сохранение результатов анализа хода и вычисление его качества
function saveMoveAnalysisResult(idx, currentEval, evalType, lines) {
    if (idx <= 0) return;

    // Берем лучшую линию, которую нашел движок
    const bestLine = lines[0];
    if (!bestLine) return;

    // Сохраняем данные в кэш
    AnalyzerState.evalCache[idx] = {
        eval: currentEval,
        type: evalType,
        lines: lines
    };

    // Алгоритм классификации качества хода (Сравнение оценки после хода с лучшим возможным ходом)
    const move = GameState.history[idx];
    const prevCache = AnalyzerState.evalCache[idx - 1];
    const prevEval = prevCache ? prevCache.eval : 0.0;
    
    // Вычисляем потерю в пешечном эквиваленте (centipawn loss)
    let loss = 0;
    if (move.color === 'w') {
        loss = bestLine.score - currentEval;
    } else {
        loss = currentEval - bestLine.score;
    }

    // Присваиваем плашки ходов на основе масштаба ошибки
    let classification = "best"; // По умолчанию
    let badgeText = "";
    let badgeClass = "";

    if (loss <= 0.1) {
        // Если ход идеален и дает преимущество больше, чем думал движок — это Блестящий ход!
        if (Math.abs(currentEval - prevEval) > 1.5 && (move.color === 'w' ? currentEval > prevEval : currentEval < prevEval)) {
            classification = "brilliant";
            badgeText = "!!";
            badgeClass = "pop-brilliant";
        } else {
            classification = "best";
            badgeText = "Лучший";
            badgeClass = "pop-best";
        }
    } else if (loss <= 0.4) {
        classification = "great";
        badgeText = "!";
        badgeClass = "pop-great";
    } else if (loss <= 0.9) {
        classification = "mistake";
        badgeText = "?";
        badgeClass = "pop-mistake";
    } else {
        classification = "blunder";
        badgeText = "??";
        badgeClass = "pop-blunder";
    }

    GameState.history[idx].classification = classification;
    GameState.history[idx].badgeText = badgeText;
    GameState.history[idx].badgeClass = badgeClass;

    // Обновляем маркер в таблице ходов в реальном времени
    const badgeEl = document.getElementById(`badge-${idx}`);
    if (badgeEl) {
        badgeEl.innerText = badgeText;
        badgeEl.className = `move-badge ${badgeClass}`;
        badgeEl.style.color = "#fff";
        badgeEl.style.padding = "2px 5px";
        badgeEl.style.borderRadius = "4px";
    }

    // Если сейчас открыт этот ход на доске — мгновенно обновляем экран
    if (GameState.currentIdx === idx) {
        updateAnalysisUIForCurrentMove(idx);
    }
}

// Обновление интерфейса анализа для текущего просматриваемого хода
function updateAnalysisUIForCurrentMove(idx) {
    const cache = AnalyzerState.evalCache[idx];
    if (!cache) {
        document.getElementById("eval-text").innerText = "...";
        document.getElementById("top-line-1").innerText = "Считаю этот ход движком...";
        return;
    }

    // 1. Обновление текстовой оценки и полосы Eval Bar
    let displayEval = cache.eval;
    if (cache.type === "mate") {
        displayEval = `M${Math.abs(cache.eval)}`;
    } else {
        displayEval = cache.eval > 0 ? `+${cache.eval.toFixed(1)}` : cache.eval.toFixed(1);
    }
    document.getElementById("eval-text").innerText = displayEval;

    // Корректируем высоту полосы (процент белых). Ограничиваем от +5 до -5 пешек для наглядности
    let percentage = 50;
    if (cache.type === "mate") {
        percentage = cache.eval > 0 ? 100 : 0;
    } else {
        let clampedEval = Math.max(-5, Math.min(5, cache.eval));
        percentage = ((clampedEval + 5) / 10) * 100;
    }
    document.getElementById("eval-bar-fill").style.height = `${percentage}%`;

    // 2. Вывод лучших линий по оценке Стокфиша на экран снизу под доской
    if (cache.lines && cache.lines[0]) {
        document.getElementById("top-line-1").innerText = `Линия 1: ${cache.lines[0].move} (${cache.lines[0].fullLine})`;
    }
    if (cache.lines && cache.lines[1]) {
        document.getElementById("top-line-2").innerText = `Линия 2: ${cache.lines[1].move} (${cache.lines[1].fullLine})`;
    }

    // 3. Запуск красивой анимации взрыва !! или ?? прямо на клетке, куда пошли
    const currentMove = GameState.history[idx];
    if (currentMove && currentMove.badgeText && (currentMove.classification === "brilliant" || currentMove.classification === "blunder")) {
        triggerMoveBadgeAnimation(currentMove.to, currentMove.badgeText, currentMove.badgeClass);
    }
}

// Создание красивого всплывающего эффекта (анимации взрыва) на клетке поля
function triggerMoveBadgeAnimation(squareName, text, cssClass) {
    if (!squareName) return;

    // Переводим название клетки (например, 'e4') в координаты строки и столбца
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const col = files.indexOf(squareName[0]);
    const row = parseInt(squareName[1]) - 1;

    const targetSquare = document.getElementById(`sq-${row}-${col}`);
    const animLayer = document.getElementById("animation-layer");
    
    if (!targetSquare || !animLayer) return;

    // Находим точное положение клетки на экране смартфона
    const rect = targetSquare.getBoundingClientRect();
    const layerRect = animLayer.getBoundingClientRect();

    // Удаляем старые анимации, чтобы не перегружать память телефона
    animLayer.innerHTML = "";

    // Создаем взрывающийся кружок
    const pop = document.createElement("div");
    pop.className = `eval-icon-pop ${cssClass}`;
    pop.innerText = text;
    pop.style.left = `${rect.left - layerRect.left + (rect.width / 2) - 16}px`;
    pop.style.top = `${rect.top - layerRect.top + (rect.height / 2) - 16}px`;

    animLayer.appendChild(pop);
}

// Расчет итоговой точности партии (Accuracy) по окончании анализа
function calculateFinalGameAccuracy() {
    let whiteTotalScore = 0;
    let whiteMovesCount = 0;
    let blackTotalScore = 0;
    let blackMovesCount = 0;

    for (let i = 1; i < GameState.history.length; i++) {
        const move = GameState.history[i];
        let moveScore = 50; // Средний дефолт за обычный ход

        if (move.classification === "brilliant") moveScore = 100;
        else if (move.classification === "best") moveScore = 95;
        else if (move.classification === "great") moveScore = 85;
        else if (move.classification === "mistake") moveScore = 40;
        else if (move.classification === "blunder") moveScore = 10;

        if (move.color === 'w') {
            whiteTotalScore += moveScore;
            whiteMovesCount++;
        } else {
            blackTotalScore += moveScore;
            blackMovesCount++;
        }
    }

    const whiteAcc = whiteMovesCount > 0 ? Math.round(whiteTotalScore / whiteMovesCount) : 100;
    const blackAcc = blackMovesCount > 0 ? Math.round(blackTotalScore / blackMovesCount) : 100;

    // Выводим точность в плашки игроков
    document.getElementById("white-acc").innerText = `${whiteAcc}%`;
    document.getElementById("black-acc").innerText = `${blackAcc}%`;

    // Вычисляем примерный перформанс-рейтинг на основе точности
    document.getElementById("white-rat").innerText = `Рейтинг: ~${Math.round(800 + (whiteAcc * 22))}`;
    document.getElementById("black-rat").innerText = `Рейтинг: ~${Math.round(800 + (blackAcc * 22))}`;
    
    document.getElementById("top-line-1").innerText = "Анализ партии успешно завершен!";
    document.getElementById("top-line-2").innerText = "Все зевки и лучшие ходы посчитаны.";
}

// Подгружаем Stockfish CDN ссылку на облегченный WASM движок, работающий в Worker
AnalysisConfig.stockfishUrl = "https://cloudflare.com";
