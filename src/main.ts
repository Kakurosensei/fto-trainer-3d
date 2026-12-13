import {
  FACE_NAMES,
  formatMove,
  FTOEngine,
  generateScramble,
  invertMoves,
  Move,
  parseMoves,
} from './core/ftoEngine';
import rawAlgorithms from './data/algorithms.json';
import {
  clearFreeSolves,
  computeAoN,
  formatTime,
  getFreeSolves,
  getMasteryMap,
  getTrainerHistory,
  MasteryLevel,
  saveFreeSolve,
  saveTrainerRecord,
  setMasteryLevel,
} from './storage/stats';
import './style.css';
import { FTOScene } from './three/ftoScene';
import { renderAlgorithmSVG } from './ui/svgDiagram';

export interface DiagramArrow {
  fromSticker: number;
  toSticker: number;
  color?: string;
}

export interface FTOAlgorithm {
  id: string;
  phase: string;
  group: string;
  name: string;
  notation: string;
  recognition: string;
  notes: string;
  arrows?: DiagramArrow[];
}

type AppMode = 'library' | 'trainer' | 'free';

const ALGORITHMS: FTOAlgorithm[] = rawAlgorithms as FTOAlgorithm[];
const PAGE_SIZE = 24;

const engine = new FTOEngine();
const sceneContainer = document.getElementById('three-container')!;
const ftoScene = new FTOScene(sceneContainer);

let currentMode: AppMode = 'library';
let masteryMap = getMasteryMap();
let visibleLimit = PAGE_SIZE;

// Estado reproductor
let selectedAlg: FTOAlgorithm | null = null;
let playerMoves: Move[] = [];
let playerStepIndex = 0;
let isAutoPlaying = false;
let playTimeout: number | null = null;

// Estado entrenador
let activeTrainerCase: FTOAlgorithm | null = null;
let trainerMovesCount = 0;
let trainerStartTime: number | null = null;
let trainerFinished = false;

// Estado libre WCA
let freeScrambleText = '';
let freeTimerRunning = false;
let freeStartTime = 0;
let timerInterval: number | null = null;

const moveHud = document.getElementById('move-hud')!;
const timerOverlay = document.getElementById('timer-overlay')!;
const timerDisplay = document.getElementById('timer-display')!;
const timerStatus = document.getElementById('timer-status')!;

function stopAutoPlay(): void {
  isAutoPlaying = false;
  if (playTimeout !== null) {
    clearTimeout(playTimeout);
    playTimeout = null;
  }
}

function getAlgMastery(id: string): MasteryLevel {
  return masteryMap[id] ?? 'todo';
}

function matchesPhaseAndSubphase(
  alg: FTOAlgorithm,
  selectedPhase: string,
  selectedSubphase: string
): boolean {
  if (alg.phase !== selectedPhase) return false;
  if (selectedSubphase !== 'ALL' && alg.group !== selectedSubphase) return false;
  return true;
}

// --- 1. BOTONES DE GIRO Y TOGGLE ---
const faceButtonsEl = document.getElementById('face-buttons')!;
FACE_NAMES.forEach((face) => {
  [false, true].forEach((prime) => {
    const btn = document.createElement('button');
    btn.className = 'move-btn';
    btn.textContent = prime ? `${face}'` : face;
    btn.addEventListener('click', () => handleUserMove({ face, layer: 'outer', prime }));
    faceButtonsEl.appendChild(btn);
  });
});

// Mostrar/ocultar botonera manual (oculta por defecto en móvil)
const toggleMoves = document.getElementById('toggle-moves') as HTMLInputElement;
const movesDrawer = document.getElementById('moves-drawer')!;

function syncMovesDrawer(): void {
  movesDrawer.classList.toggle('hidden', !toggleMoves.checked);
}

if (window.innerWidth <= 680) {
  toggleMoves.checked = false;
  syncMovesDrawer();
}

toggleMoves.addEventListener('change', syncMovesDrawer);

function handleUserMove(move: Move): void {
  if (isAutoPlaying) return;

  if (currentMode === 'trainer' && activeTrainerCase && !trainerFinished) {
    if (trainerStartTime === null) {
      trainerStartTime = performance.now();
      startTimerLoop(() => performance.now() - (trainerStartTime ?? performance.now()));
      timerStatus.textContent = 'Resolviendo caso...';
    }
    trainerMovesCount++;
    document.getElementById('trainer-moves')!.textContent = String(trainerMovesCount);
  }

  ftoScene.animateMove(move, engine, 180, () => checkSolvedConditions());
}

function checkSolvedConditions(): void {
  if (!engine.isSolved()) return;

  if (currentMode === 'trainer' && activeTrainerCase && trainerStartTime !== null && !trainerFinished) {
    trainerFinished = true;
    const elapsed = performance.now() - trainerStartTime;
    stopTimerLoop();
    timerDisplay.textContent = formatTime(elapsed);
    timerStatus.textContent = '¡Caso resuelto!';

    const optimal = parseMoves(activeTrainerCase.notation).length;
    const resEl = document.getElementById('trainer-result')!;
    resEl.classList.remove('hidden');
    resEl.innerHTML = `<strong>¡Resuelto en ${formatTime(elapsed)}!</strong> (${trainerMovesCount} giros vs. ${optimal} óptimos)`;
    document.getElementById('trainer-case-name')!.textContent = activeTrainerCase.name;

    saveTrainerRecord({
      algName: activeTrainerCase.name,
      timeMs: elapsed,
      moves: trainerMovesCount,
      optimal,
      date: new Date().toLocaleTimeString(),
    });
    renderTrainerHistory();
  }

  if (currentMode === 'free' && freeTimerRunning) {
    stopFreeTimer(true);
  }
}

// --- 2. PESTAÑAS ---
document.querySelectorAll('#mode-tabs .tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    switchMode(tab.getAttribute('data-mode') as AppMode);
  });
});

function switchMode(mode: AppMode): void {
  currentMode = mode;
  stopAutoPlay();
  stopTimerLoop();
  freeTimerRunning = false;

  document.querySelectorAll('#mode-tabs .tab').forEach((t) => {
    t.classList.toggle('active', t.getAttribute('data-mode') === mode);
  });

  document.getElementById('panel-library')!.classList.toggle('hidden', mode !== 'library');
  document.getElementById('panel-trainer')!.classList.toggle('hidden', mode !== 'trainer');
  document.getElementById('panel-free')!.classList.toggle('hidden', mode !== 'free');

  moveHud.classList.add('hidden');
  timerOverlay.classList.toggle('hidden', mode === 'library');
  timerDisplay.textContent = '0.00s';
  timerStatus.textContent =
    mode === 'trainer'
      ? 'Genera un caso y haz tu primer giro'
      : 'Pulsa ESPACIO para iniciar/parar';
}

// --- 3. BIBLIOTECA CON SUBFILTRO 3-LOOK L3T, BUSCADOR Y DOMINIO ---
const phaseFilter = document.getElementById('phase-filter') as HTMLSelectElement;
const subphaseFilter = document.getElementById('subphase-filter') as HTMLSelectElement;
const masteryFilter = document.getElementById('mastery-filter') as HTMLSelectElement;
const searchInput = document.getElementById('algo-search') as HTMLInputElement;
const algoListEl = document.getElementById('algo-list')!;
const loadMoreBtn = document.getElementById('btn-load-more')!;

function getFilteredAlgorithms(): FTOAlgorithm[] {
  const phase = phaseFilter.value;
  const subphase = subphaseFilter.value;
  const mastery = masteryFilter.value;
  const query = searchInput.value.trim().toLowerCase();

  return ALGORITHMS.filter((a) => {
    if (!matchesPhaseAndSubphase(a, phase, subphase)) return false;
    if (mastery !== 'ALL' && getAlgMastery(a.id) !== mastery) return false;
    if (query) {
      const hay = `${a.name} ${a.group} ${a.notation} ${a.phase}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function renderAlgoList(resetPagination = true): void {
  if (resetPagination) visibleLimit = PAGE_SIZE;

  const filtered = getFilteredAlgorithms();
  document.getElementById('algo-count')!.textContent = String(filtered.length);

  const slice = filtered.slice(0, visibleLimit);
  algoListEl.innerHTML = '';

  const masteryLabels: Record<MasteryLevel, string> = {
    todo: 'Por aprender',
    learning: 'Practicando',
    mastered: 'Dominado',
  };

  for (const alg of slice) {
    const level = getAlgMastery(alg.id);
    const card = document.createElement('div');
    card.className = `algo-card ${selectedAlg?.id === alg.id ? 'selected' : ''}`;
    card.innerHTML = `
      <div class="algo-svg-wrap">${renderAlgorithmSVG(alg, 106)}</div>
      <div class="algo-info">
        <div class="card-badges">
          <span class="badge">${alg.group}</span>
          <span class="badge mastery-${level}">${masteryLabels[level]}</span>
        </div>
        <h4>${alg.name}</h4>
        <code class="algo-code">${alg.notation}</code>
      </div>
    `;
    card.addEventListener('click', () => selectAlgorithm(alg));
    algoListEl.appendChild(card);
  }

  const remaining = filtered.length - slice.length;
  loadMoreBtn.classList.toggle('hidden', remaining <= 0);
  if (remaining > 0) {
    loadMoreBtn.textContent = `Cargar más casos (${remaining} restantes)`;
  }
}

function selectAlgorithm(alg: FTOAlgorithm): void {
  selectedAlg = alg;
  stopAutoPlay();
  playerMoves = parseMoves(alg.notation);
  playerStepIndex = 0;

  document.getElementById('algo-player')!.classList.remove('hidden');
  document.getElementById('player-phase')!.textContent = `3-Look L3T · ${alg.group}`;
  document.getElementById('player-title')!.textContent = alg.name;
  document.getElementById('player-notes')!.innerHTML =
    `<strong>Reconocimiento:</strong> ${alg.recognition}<br>${alg.notes}`;

  updatePlayerMasteryButtons();
  setupSelectedAlgorithmCase();
  renderAlgoList(false);
}

function updatePlayerMasteryButtons(): void {
  if (!selectedAlg) return;
  const current = getAlgMastery(selectedAlg.id);
  document.querySelectorAll('#player-mastery .mastery-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-level') === current);
  });
}

document.querySelectorAll('#player-mastery .mastery-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!selectedAlg) return;
    const level = btn.getAttribute('data-level') as MasteryLevel;
    masteryMap = setMasteryLevel(selectedAlg.id, level);
    updatePlayerMasteryButtons();
    renderAlgoList(false);
  });
});

function setupSelectedAlgorithmCase(): void {
  if (!selectedAlg) return;
  stopAutoPlay();
  playerStepIndex = 0;
  engine.reset();
  engine.applySequence(invertMoves(playerMoves));
  ftoScene.syncFromEngine(engine);
  renderNotationTrack();
}

function renderNotationTrack(): void {
  const track = document.getElementById('player-notation')!;
  track.innerHTML = playerMoves
    .map((m, i) => {
      const cls =
        i < playerStepIndex ? 'token done' : i === playerStepIndex ? 'token current' : 'token';
      return `<span class="${cls}">${formatMove(m)}</span>`;
    })
    .join('');

  if (playerStepIndex < playerMoves.length) {
    moveHud.classList.remove('hidden');
    moveHud.innerHTML = `Siguiente giro: <strong>${formatMove(playerMoves[playerStepIndex])}</strong>`;
  } else {
    moveHud.innerHTML = `<strong>¡Algoritmo completado!</strong>`;
  }
}

function stepAlgorithm(autoContinue = false): void {
  if (!selectedAlg || playerStepIndex >= playerMoves.length) {
    stopAutoPlay();
    return;
  }
  const move = playerMoves[playerStepIndex];
  playerStepIndex++;
  renderNotationTrack();

  ftoScene.animateMove(move, engine, 340, () => {
    if (autoContinue && isAutoPlaying && playerStepIndex < playerMoves.length) {
      playTimeout = window.setTimeout(() => {
        playTimeout = null;
        if (isAutoPlaying) stepAlgorithm(true);
      }, 120);
    } else {
      stopAutoPlay();
    }
  });
}

phaseFilter.addEventListener('change', () => renderAlgoList(true));
subphaseFilter.addEventListener('change', () => renderAlgoList(true));
masteryFilter.addEventListener('change', () => renderAlgoList(true));
searchInput.addEventListener('input', () => renderAlgoList(true));
loadMoreBtn.addEventListener('click', () => {
  visibleLimit += PAGE_SIZE;
  renderAlgoList(false);
});

document.getElementById('btn-setup-case')!.addEventListener('click', setupSelectedAlgorithmCase);
document.getElementById('btn-replay')!.addEventListener('click', setupSelectedAlgorithmCase);
document.getElementById('btn-step')!.addEventListener('click', () => {
  if (!isAutoPlaying && !ftoScene.isAnimating()) stepAlgorithm(false);
});
document.getElementById('btn-play')!.addEventListener('click', () => {
  if (!selectedAlg || isAutoPlaying) return;
  if (playerStepIndex >= playerMoves.length) setupSelectedAlgorithmCase();
  isAutoPlaying = true;
  stepAlgorithm(true);
});

// --- 4. ENTRENADOR CONTRARRELOJ ---
document.getElementById('btn-next-case')!.addEventListener('click', () => {
  const phase = (document.getElementById('trainer-phase') as HTMLSelectElement).value;
  const subphase = (document.getElementById('trainer-subphase') as HTMLSelectElement).value;
  const mastery = (document.getElementById('trainer-mastery') as HTMLSelectElement).value;

  const pool = ALGORITHMS.filter((a) => {
    if (!matchesPhaseAndSubphase(a, phase, subphase)) return false;
    const lvl = getAlgMastery(a.id);
    if (mastery === 'learning' && lvl !== 'learning') return false;
    if (mastery === 'mastered' && lvl !== 'mastered') return false;
    if (mastery === 'active' && lvl === 'todo') return false;
    return true;
  });

  if (pool.length === 0) {
    alert('No hay casos con ese filtro de subgrupo y dominio. Marca algunos como "Practicando" en la Biblioteca.');
    return;
  }

  activeTrainerCase = pool[Math.floor(Math.random() * pool.length)];
  trainerMovesCount = 0;
  trainerStartTime = null;
  trainerFinished = false;
  stopTimerLoop();

  const moves = parseMoves(activeTrainerCase.notation);
  engine.reset();
  engine.applySequence(invertMoves(moves));
  ftoScene.syncFromEngine(engine);

  document.getElementById('trainer-card')!.classList.remove('hidden');
  document.getElementById('trainer-case-name')!.textContent = `Oculto (${activeTrainerCase.group})`;
  document.getElementById('trainer-moves')!.textContent = '0';
  document.getElementById('trainer-optimal')!.textContent = String(moves.length);
  document.getElementById('trainer-hint-box')!.classList.add('hidden');
  document.getElementById('trainer-result')!.classList.add('hidden');
  document.getElementById('trainer-hint-svg')!.innerHTML = renderAlgorithmSVG(activeTrainerCase, 135);
  document.getElementById('trainer-hint-alg')!.textContent = activeTrainerCase.notation;

  timerDisplay.textContent = '0.00s';
  timerStatus.textContent = 'Haz tu primer giro para iniciar el cronómetro';
});

document.getElementById('btn-reveal-hint')!.addEventListener('click', () => {
  document.getElementById('trainer-hint-box')!.classList.toggle('hidden');
  if (activeTrainerCase) {
    document.getElementById('trainer-case-name')!.textContent = activeTrainerCase.name;
  }
});

function renderTrainerHistory(): void {
  const list = getTrainerHistory();
  const ul = document.getElementById('trainer-history')!;
  ul.innerHTML = list.length
    ? list
        .map(
          (r) =>
            `<li><span>${r.algName}</span><strong>${formatTime(r.timeMs)} (${r.moves}/${r.optimal})</strong></li>`
        )
        .join('')
    : '<li class="muted">Sin registros todavía.</li>';
}

// --- 5. MODO LIBRE WCA ---
document.getElementById('btn-scramble')!.addEventListener('click', () => {
  stopFreeTimer(false);
  const scramble = generateScramble(25);
  freeScrambleText = scramble.map(formatMove).join(' ');
  document.getElementById('scramble-text')!.textContent = freeScrambleText;

  engine.reset();
  engine.applySequence(scramble);
  ftoScene.syncFromEngine(engine);

  timerDisplay.textContent = '0.00s';
  timerStatus.textContent = 'Listo. Pulsa ESPACIO para empezar';
});

function startFreeTimer(): void {
  freeTimerRunning = true;
  freeStartTime = performance.now();
  timerStatus.textContent = 'Cronómetro en marcha... (ESPACIO para parar)';
  startTimerLoop(() => performance.now() - freeStartTime);
}

function stopFreeTimer(save: boolean): void {
  if (!freeTimerRunning) return;
  freeTimerRunning = false;
  const elapsed = performance.now() - freeStartTime;
  stopTimerLoop();
  timerDisplay.textContent = formatTime(elapsed);
  timerStatus.textContent = save ? '¡Tiempo guardado!' : 'Detenido';

  if (save) {
    saveFreeSolve({
      timeMs: elapsed,
      scramble: freeScrambleText || 'Manual',
      date: new Date().toLocaleTimeString(),
    });
    renderFreeStats();
  }
}

function renderFreeStats(): void {
  const solves = getFreeSolves();
  const pb = solves.length ? Math.min(...solves.map((s) => s.timeMs)) : null;
  const ao5 = computeAoN(solves, 5);
  const ao12 = computeAoN(solves, 12);

  document.getElementById('stat-pb')!.textContent = pb !== null ? formatTime(pb) : '--';
  document.getElementById('stat-ao5')!.textContent = ao5 !== null ? formatTime(ao5) : '--';
  document.getElementById('stat-ao12')!.textContent = ao12 !== null ? formatTime(ao12) : '--';

  const ul = document.getElementById('free-history')!;
  ul.innerHTML = solves.length
    ? solves
        .map((s, idx) => `<li><span>#${solves.length - idx} · ${s.date}</span><strong>${formatTime(s.timeMs)}</strong></li>`)
        .join('')
    : '<li class="muted">Sin resoluciones guardadas.</li>';
}

document.getElementById('btn-clear-stats')!.addEventListener('click', () => {
  clearFreeSolves();
  renderFreeStats();
});

// --- 6. UTILIDADES & TECLADO ---
function startTimerLoop(getMs: () => number): void {
  stopTimerLoop();
  timerInterval = window.setInterval(() => {
    timerDisplay.textContent = formatTime(getMs());
  }, 30);
}

function stopTimerLoop(): void {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

document.getElementById('btn-reset')!.addEventListener('click', () => {
  stopAutoPlay();
  stopTimerLoop();
  freeTimerRunning = false;
  activeTrainerCase = null;
  trainerStartTime = null;
  trainerMovesCount = 0;
  trainerFinished = false;
  timerDisplay.textContent = '0.00s';
  engine.reset();
  ftoScene.syncFromEngine(engine);
  moveHud.classList.add('hidden');
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;

  if (e.code === 'Space' && currentMode === 'free') {
    e.preventDefault();
    if (freeTimerRunning) stopFreeTimer(true);
    else startFreeTimer();
    return;
  }

  const keyMap: Record<string, Move['face']> = {
    KeyU: 'U',
    KeyD: 'D',
    KeyF: 'F',
    KeyB: 'B',
    KeyR: 'R',
    KeyL: 'L',
  };
  const face = keyMap[e.code];
  if (face) {
    e.preventDefault();
    handleUserMove({ face, layer: 'outer', prime: e.shiftKey });
  }
});

renderAlgoList(true);
renderTrainerHistory();
renderFreeStats();