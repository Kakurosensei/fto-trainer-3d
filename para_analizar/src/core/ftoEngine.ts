export type FaceName = 'U' | 'D' | 'F' | 'B' | 'R' | 'L' | 'BR' | 'BL';
export type MoveLayer = 'outer' | 'wide' | 'slice' | 'rotation';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface StickerDef {
  id: number;
  face: FaceName;
  localIndex: number;
  vertices: [Vec3, Vec3, Vec3];
  centroid: Vec3;
  normal: Vec3;
}

export interface Move {
  face: FaceName;
  layer: MoveLayer; // outer = R, wide = Rw, slice = Rs, rotation = Ro
  prime: boolean;   // false = 120° horario, true = 120° antihorario
}

// Esquema de colores estándar DaYan FTO
export const FACE_COLORS: Record<FaceName, string> = {
  U: '#f8fafc',  // Blanco
  D: '#eab308',  // Amarillo
  F: '#ef4444',  // Rojo
  B: '#3b82f6',  // Azul
  R: '#22c55e',  // Verde
  L: '#a855f7',  // Morado
  BL: '#f97316', // Naranja
  BR: '#94a3b8', // Gris
};

export const FACE_NAMES: FaceName[] = ['U', 'D', 'F', 'B', 'R', 'L', 'BR', 'BL'];

const FACE_SIGNS: Record<FaceName, [number, number, number]> = {
  U: [1, 1, 1],
  D: [-1, -1, -1],
  F: [-1, -1, 1],
  B: [1, 1, -1],
  R: [1, -1, 1],
  L: [-1, 1, 1],
  BR: [1, -1, -1],
  BL: [-1, 1, -1],
};

const SQRT2 = Math.SQRT2;
const SQRT3 = Math.sqrt(3);
const SQRT6 = Math.sqrt(6);

const BASIS_X: Vec3 = { x: 1 / SQRT2, y: -1 / SQRT2, z: 0 };
const BASIS_Y: Vec3 = { x: 1 / SQRT3, y: 1 / SQRT3, z: 1 / SQRT3 };
const BASIS_Z: Vec3 = { x: -1 / SQRT6, y: -1 / SQRT6, z: 2 / SQRT6 };

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function toDisplaySpace(p: Vec3): Vec3 {
  return { x: dot(p, BASIS_X), y: dot(p, BASIS_Y), z: dot(p, BASIS_Z) };
}

export function rotateAroundAxis(p: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kDotP = dot(axis, p);
  const kCrossP = cross(axis, p);
  return {
    x: p.x * c + kCrossP.x * s + axis.x * kDotP * (1 - c),
    y: p.y * c + kCrossP.y * s + axis.y * kDotP * (1 - c),
    z: p.z * c + kCrossP.z * s + axis.z * kDotP * (1 - c),
  };
}

export const FACE_NORMALS: Record<FaceName, Vec3> = {} as Record<FaceName, Vec3>;
for (const face of FACE_NAMES) {
  const [sx, sy, sz] = FACE_SIGNS[face];
  FACE_NORMALS[face] = normalize(toDisplaySpace({ x: sx, y: sy, z: sz }));
}

function buildStickerGeometry(): StickerDef[] {
  const stickers: StickerDef[] = [];
  let id = 0;

  for (const face of FACE_NAMES) {
    const [sx, sy, sz] = FACE_SIGNS[face];
    const vA = toDisplaySpace({ x: sx, y: 0, z: 0 });
    const vB = toDisplaySpace({ x: 0, y: sy, z: 0 });
    const vC = toDisplaySpace({ x: 0, y: 0, z: sz });
    const normal = FACE_NORMALS[face];

    const faceCross = cross(sub(vB, vA), sub(vC, vA));
    const ordered: [Vec3, Vec3, Vec3] =
      dot(faceCross, normal) >= 0 ? [vA, vB, vC] : [vA, vC, vB];

    const interp = (i: number, j: number): Vec3 => {
      const u = i / 3;
      const v = j / 3;
      const w = 1 - u - v;
      return {
        x: ordered[0].x * w + ordered[1].x * u + ordered[2].x * v,
        y: ordered[0].y * w + ordered[1].y * u + ordered[2].y * v,
        z: ordered[0].z * w + ordered[1].z * u + ordered[2].z * v,
      };
    };

    const tris: [Vec3, Vec3, Vec3][] = [];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3 - i; j++) {
        tris.push([interp(i, j), interp(i + 1, j), interp(i, j + 1)]);
      }
    }
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2 - i; j++) {
        tris.push([interp(i + 1, j), interp(i + 1, j + 1), interp(i, j + 1)]);
      }
    }

    tris.forEach((vertices, localIndex) => {
      const centroid: Vec3 = {
        x: (vertices[0].x + vertices[1].x + vertices[2].x) / 3,
        y: (vertices[0].y + vertices[1].y + vertices[2].y) / 3,
        z: (vertices[0].z + vertices[1].z + vertices[2].z) / 3,
      };
      stickers.push({ id: id++, face, localIndex, vertices, centroid, normal });
    });
  }

  return stickers;
}

export const STICKER_DEFS: StickerDef[] = buildStickerGeometry();
export const LAYER_THRESHOLD = 1 / (3 * SQRT3);

export function isPointInMoveLayer(point: Vec3, face: FaceName, layer: MoveLayer): boolean {
  if (layer === 'rotation') return true;
  const proj = dot(point, FACE_NORMALS[face]);
  if (layer === 'outer') return proj > LAYER_THRESHOLD;
  if (layer === 'slice') return Math.abs(proj) <= LAYER_THRESHOLD;
  // wide = capa externa + capa media
  return proj >= -LAYER_THRESHOLD;
}

// Cache de permutaciones para cualquier combinación (cara + capa)
const PERM_CACHE = new Map<string, number[]>();

function getCWPermutation(face: FaceName, layer: MoveLayer): number[] {
  const key = `${face}_${layer}`;
  const cached = PERM_CACHE.get(key);
  if (cached) return cached;

  const axis = FACE_NORMALS[face];
  const perm = Array.from({ length: 72 }, (_, i) => i);

  for (const s of STICKER_DEFS) {
    if (isPointInMoveLayer(s.centroid, face, layer)) {
      const rotated = rotateAroundAxis(s.centroid, axis, (-2 * Math.PI) / 3);
      let bestId = s.id;
      let bestDist = Infinity;
      for (const target of STICKER_DEFS) {
        const d = Math.hypot(
          target.centroid.x - rotated.x,
          target.centroid.y - rotated.y,
          target.centroid.z - rotated.z
        );
        if (d < bestDist) {
          bestDist = d;
          bestId = target.id;
        }
      }
      perm[bestId] = s.id;
    }
  }

  PERM_CACHE.set(key, perm);
  return perm;
}

// Parser compatible con notación estándar y LowCubes (R, R', R2, R2', Rw, Rs, Uo, etc.)
export function parseMoves(notation: string): Move[] {
  const cleaned = notation.replace(/[()[\]]/g, ' ');
  const tokens = cleaned.trim().split(/\s+/).filter(Boolean);
  const moves: Move[] = [];

  for (const raw of tokens) {
    const match = raw.match(/^(BR|BL|U|D|F|B|R|L)(w|s|o)?(2)?(')?$/i);
    if (!match) continue;
    const face = match[1].toUpperCase() as FaceName;
    const suffix = (match[2] || '').toLowerCase();
    const isDouble = Boolean(match[3]);
    const prime = Boolean(match[4]);

    let layer: MoveLayer = 'outer';
    if (suffix === 'w') layer = 'wide';
    else if (suffix === 's') layer = 'slice';
    else if (suffix === 'o') layer = 'rotation';

    moves.push({ face, layer, prime });
    if (isDouble) {
      moves.push({ face, layer, prime });
    }
  }
  return moves;
}

export function formatMove(m: Move): string {
  const suffix =
    m.layer === 'wide' ? 'w' : m.layer === 'slice' ? 's' : m.layer === 'rotation' ? 'o' : '';
  return `${m.face}${suffix}${m.prime ? "'" : ''}`;
}

export function invertMoves(moves: Move[]): Move[] {
  return [...moves].reverse().map((m) => ({
    face: m.face,
    layer: m.layer,
    prime: !m.prime,
  }));
}

export function generateScramble(length = 25): Move[] {
  const result: Move[] = [];
  let lastFace: FaceName | null = null;
  for (let i = 0; i < length; i++) {
    const candidates = FACE_NAMES.filter((f) => f !== lastFace);
    const face = candidates[Math.floor(Math.random() * candidates.length)];
    const prime = Math.random() < 0.5;
    result.push({ face, layer: 'outer', prime });
    lastFace = face;
  }
  return result;
}

export class FTOEngine {
  private state: FaceName[] = [];

  constructor() {
    this.reset();
  }

  reset(): void {
    this.state = STICKER_DEFS.map((s) => s.face);
  }

  clone(): FTOEngine {
    const copy = new FTOEngine();
    copy.state = [...this.state];
    return copy;
  }

  getState(): FaceName[] {
    return [...this.state];
  }

  applyMove(move: Move): void {
    const perm = getCWPermutation(move.face, move.layer);
    const next = [...this.state];
    if (!move.prime) {
      for (let i = 0; i < 72; i++) next[i] = this.state[perm[i]];
    } else {
      for (let i = 0; i < 72; i++) next[perm[i]] = this.state[i];
    }
    this.state = next;
  }

  applySequence(moves: Move[]): void {
    for (const m of moves) this.applyMove(m);
  }

  isSolved(): boolean {
    for (let f = 0; f < 8; f++) {
      const baseColor = this.state[f * 9];
      for (let k = 1; k < 9; k++) {
        if (this.state[f * 9 + k] !== baseColor) return false;
      }
    }
    return true;
  }
}