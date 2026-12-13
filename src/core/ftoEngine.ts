export type FaceName = 'U' | 'D' | 'F' | 'B' | 'R' | 'L' | 'BR' | 'BL';
export type MoveLayer = 'outer' | 'wide' | 'slice' | 'rotation';
type GripMode = 'CIF' | 'EIF';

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

// Esquema de colores estándar LowCubes / Bencisco (Amarillo arriba, Rojo delante)
export const FACE_COLORS: Record<FaceName, string> = {
  U: '#eab308',  // Amarillo
  D: '#f8fafc',  // Blanco
  F: '#ef4444',  // Rojo
  B: '#f97316',  // Naranja
  R: '#22c55e',  // Verde
  L: '#64748b',  // Gris
  BL: '#3b82f6', // Azul
  BR: '#a855f7', // Morado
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

// Normales en espacio CIF (Corner-In-Front)
export const FACE_NORMALS: Record<FaceName, Vec3> = {} as Record<FaceName, Vec3>;
for (const face of FACE_NAMES) {
  const [sx, sy, sz] = FACE_SIGNS[face];
  FACE_NORMALS[face] = normalize(toDisplaySpace({ x: sx, y: sy, z: sz }));
}

// Normales en espacio EIF (Edge-In-Front: octaedro rotado 180° en Y respecto a CIF)
const EIF_NORMALS: Record<FaceName, Vec3> = {} as Record<FaceName, Vec3>;
for (const face of FACE_NAMES) {
  const n = FACE_NORMALS[face];
  EIF_NORMALS[face] = { x: -n.x, y: n.y, z: -n.z };
}

// --- Utilidades de cambio de agarre {A,B} (CIF <-> EIF) ---
interface Frame3 {
  u: Vec3; // eje arriba
  f: Vec3; // eje delante ortogonalizado
  r: Vec3; // eje derecha = u x f
}

function makeFrame(topVec: Vec3, frontVec: Vec3): Frame3 {
  const u = normalize(topVec);
  const proj = dot(frontVec, u);
  const f = normalize({
    x: frontVec.x - u.x * proj,
    y: frontVec.y - u.y * proj,
    z: frontVec.z - u.z * proj,
  });
  const r = normalize(cross(u, f));
  return { u, f, r };
}

function mapVecBetweenFrames(v: Vec3, from: Frame3, to: Frame3): Vec3 {
  const cu = dot(v, from.u);
  const cf = dot(v, from.f);
  const cr = dot(v, from.r);
  return {
    x: to.u.x * cu + to.f.x * cf + to.r.x * cr,
    y: to.u.y * cu + to.f.y * cf + to.r.y * cr,
    z: to.u.z * cu + to.f.z * cf + to.r.z * cr,
  };
}

function nearestPhysicalFace(v: Vec3): FaceName {
  let best: FaceName = 'U';
  let bestDot = -Infinity;
  for (const face of FACE_NAMES) {
    const d = dot(v, FACE_NORMALS[face]);
    if (d > bestDot) {
      bestDot = d;
      best = face;
    }
  }
  return best;
}

const CIF_BASE_FRAME = makeFrame(FACE_NORMALS.U, FACE_NORMALS.F);
const EIF_BASE_FRAME = makeFrame(EIF_NORMALS.U, EIF_NORMALS.F);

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
  return proj >= -LAYER_THRESHOLD; // wide = capa externa + capa media
}

export function getMoveAxisAndAngle(move: Move): { axis: Vec3; angleRad: number } {
  const axis = FACE_NORMALS[move.face];
  const angleRad = move.prime ? (2 * Math.PI) / 3 : (-2 * Math.PI) / 3;
  return { axis, angleRad };
}

// Cache de permutaciones para cualquier movimiento
const PERM_CACHE = new Map<string, number[]>();

function getMovePermutation(move: Move): number[] {
  const key = `${move.face}_${move.layer}_${move.prime ? 'P' : 'N'}`;
  const cached = PERM_CACHE.get(key);
  if (cached) return cached;

  const { axis, angleRad } = getMoveAxisAndAngle(move);
  const perm = Array.from({ length: 72 }, (_, i) => i);

  for (const s of STICKER_DEFS) {
    if (isPointInMoveLayer(s.centroid, move.face, move.layer)) {
      const rotated = rotateAroundAxis(s.centroid, axis, angleRad);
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

// Parser compatible con LowCubes: giros estándar, w/s/o, 2, triggers S/H y cambios de agarre {A,B}
export function parseMoves(notation: string): Move[] {
  const cleaned = notation.replace(/[()[\]]/g, ' ');
  const tokens = cleaned.trim().split(/\s+/).filter(Boolean);
  const moves: Move[] = [];

  let grip: GripMode = 'CIF';
  // Mapa de cada cara lógica del agarre actual -> cara física fija del octaedro
  let gripMap: Record<FaceName, FaceName> = {
    U: 'U', D: 'D', F: 'F', B: 'B', R: 'R', L: 'L', BR: 'BR', BL: 'BL',
  };

  const pushAtomicToken = (raw: string): void => {
    const match = raw.match(/^(BR|BL|U|D|F|B|R|L)(w|s|o)?(2)?(')?$/i);
    if (!match) return;
    const logicalFace = match[1].toUpperCase() as FaceName;
    const physicalFace = gripMap[logicalFace];
    const suffix = (match[2] || '').toLowerCase();
    const isDouble = Boolean(match[3]);
    const prime = Boolean(match[4]);

    let layer: MoveLayer = 'outer';
    if (suffix === 'w') layer = 'wide';
    else if (suffix === 's') layer = 'slice';
    else if (suffix === 'o') layer = 'rotation';

    moves.push({ face: physicalFace, layer, prime });
    if (isDouble) {
      moves.push({ face: physicalFace, layer, prime });
    }
  };

  for (const raw of tokens) {
    // 1. Cambio de agarre {A,B}: pone la cara A arriba y la cara B delante
    const rotMatch = raw.match(/^\{(BR|BL|U|D|F|B|R|L),(BR|BL|U|D|F|B|R|L)\}$/i);
    if (rotMatch) {
      const faceA = gripMap[rotMatch[1].toUpperCase() as FaceName];
      const faceB = gripMap[rotMatch[2].toUpperCase() as FaceName];
      const vecA = FACE_NORMALS[faceA];
      const vecB = FACE_NORMALS[faceB];

      // Si A y B comparten arista (dot > 0) -> EIF; si comparten esquina (dot < 0) -> CIF
      grip = dot(vecA, vecB) > 0 ? 'EIF' : 'CIF';
      const sourceNormals = grip === 'EIF' ? EIF_NORMALS : FACE_NORMALS;
      const sourceFrame = grip === 'EIF' ? EIF_BASE_FRAME : CIF_BASE_FRAME;
      const targetFrame = makeFrame(vecA, vecB);

      const nextMap = {} as Record<FaceName, FaceName>;
      for (const f of FACE_NAMES) {
        const mappedVec = mapVecBetweenFrames(sourceNormals[f], sourceFrame, targetFrame);
        nextMap[f] = nearestPhysicalFace(mappedVec);
      }
      gripMap = nextMap;
      continue;
    }

    // 2. Triggers S (Sledge) y H (Hedge) dependientes del agarre (CIF / EIF)
    if (raw === 'S') {
      ["R'", 'L', 'R', "L'"].forEach(pushAtomicToken);
      continue;
    }
    if (raw === "S'") {
      ['L', "R'", "L'", 'R'].forEach(pushAtomicToken);
      continue;
    }
    if (raw === 'H') {
      const seq = grip === 'EIF' ? ['R', "U'", "R'", 'U'] : ['R', "B'", "R'", 'B'];
      seq.forEach(pushAtomicToken);
      continue;
    }
    if (raw === "H'") {
      const seq = grip === 'EIF' ? ["U'", 'R', 'U', "R'"] : ["B'", 'R', 'B', "R'"];
      seq.forEach(pushAtomicToken);
      continue;
    }

    // 3. Giro normal
    pushAtomicToken(raw);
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
    const perm = getMovePermutation(move);
    const next = [...this.state];
    for (let i = 0; i < 72; i++) next[i] = this.state[perm[i]];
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