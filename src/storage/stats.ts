export interface FreeSolveRecord {
  timeMs: number;
  scramble: string;
  date: string;
}

export interface TrainerRecord {
  algName: string;
  timeMs: number;
  moves: number;
  optimal: number;
  date: string;
}

export type MasteryLevel = 'todo' | 'learning' | 'mastered';

const FREE_KEY = 'fto_trainer_free_solves_v1';
const TRAINER_KEY = 'fto_trainer_cases_v1';
const MASTERY_KEY = 'fto_trainer_mastery_v1';

export function getFreeSolves(): FreeSolveRecord[] {
  try {
    return JSON.parse(localStorage.getItem(FREE_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveFreeSolve(record: FreeSolveRecord): FreeSolveRecord[] {
  const list = [record, ...getFreeSolves()].slice(0, 50);
  localStorage.setItem(FREE_KEY, JSON.stringify(list));
  return list;
}

export function clearFreeSolves(): void {
  localStorage.removeItem(FREE_KEY);
}

export function getTrainerHistory(): TrainerRecord[] {
  try {
    return JSON.parse(localStorage.getItem(TRAINER_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveTrainerRecord(record: TrainerRecord): TrainerRecord[] {
  const list = [record, ...getTrainerHistory()].slice(0, 30);
  localStorage.setItem(TRAINER_KEY, JSON.stringify(list));
  return list;
}

export function getMasteryMap(): Record<string, MasteryLevel> {
  try {
    return JSON.parse(localStorage.getItem(MASTERY_KEY) || '{}');
  } catch {
    return {};
  }
}

export function setMasteryLevel(algId: string, level: MasteryLevel): Record<string, MasteryLevel> {
  const map = getMasteryMap();
  map[algId] = level;
  localStorage.setItem(MASTERY_KEY, JSON.stringify(map));
  return map;
}

export function formatTime(ms: number): string {
  const totalSec = ms / 1000;
  if (totalSec < 60) return totalSec.toFixed(2) + 's';
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
  return `${mins}:${secs}`;
}

export function computeAoN(solves: FreeSolveRecord[], n: number): number | null {
  if (solves.length < n) return null;
  const recent = solves.slice(0, n).map((s) => s.timeMs).sort((a, b) => a - b);
  const trimmed = recent.slice(1, -1);
  return trimmed.reduce((acc, v) => acc + v, 0) / trimmed.length;
}