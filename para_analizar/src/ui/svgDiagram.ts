import {
  FACE_COLORS,
  FTOEngine,
  invertMoves,
  parseMoves,
  STICKER_DEFS,
  Vec3,
} from '../core/ftoEngine';
import { FTOAlgorithm } from '../data/algorithms';

// Cámara ortográfica ligeramente elevada para ver U, F, L y R simultáneamente
const CAM_DIR = normalizeVec({ x: 0, y: 0.52, z: 1 });
const CAM_RIGHT = normalizeVec({ x: 1, y: 0, z: 0 });
const CAM_UP = normalizeVec({
  x: 0,
  y: CAM_DIR.z,
  z: -CAM_DIR.y,
});

function normalizeVec(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function project2D(v: Vec3, size: number): { x: number; y: number } {
  const scale = size * 0.44;
  const cx = size / 2;
  const cy = size / 2 + size * 0.03;
  return {
    x: cx + dot(v, CAM_RIGHT) * scale,
    y: cy - dot(v, CAM_UP) * scale,
  };
}

export function renderAlgorithmSVG(alg: FTOAlgorithm, size = 140): string {
  const engine = new FTOEngine();
  const setupMoves = invertMoves(parseMoves(alg.notation));
  engine.applySequence(setupMoves);
  const state = engine.getState();

  const polygons: string[] = [];

  // Dibujar solo pegatinas en caras visibles desde la cámara (U, F, L, R)
  for (const s of STICKER_DEFS) {
    if (dot(s.normal, CAM_DIR) <= 0.05) continue;

    // Ligeramente encogido hacia el centroide para simular los bordes negros del FTO
    const shrink = 0.88;
    const pts = s.vertices
      .map((v) => {
        const shrunk: Vec3 = {
          x: s.centroid.x + (v.x - s.centroid.x) * shrink,
          y: s.centroid.y + (v.y - s.centroid.y) * shrink,
          z: s.centroid.z + (v.z - s.centroid.z) * shrink,
        };
        const p = project2D(shrunk, size);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');

    const fill = FACE_COLORS[state[s.id]];
    polygons.push(
      `<polygon points="${pts}" fill="${fill}" stroke="#0f172a" stroke-width="1.2" stroke-linejoin="round" />`
    );
  }

  // Flechas de ciclo de piezas
  const arrowPaths: string[] = [];
  if (alg.arrows) {
    for (const arr of alg.arrows) {
      const fromDef = STICKER_DEFS[arr.fromSticker];
      const toDef = STICKER_DEFS[arr.toSticker];
      if (!fromDef || !toDef) continue;

      const p1 = project2D(fromDef.centroid, size);
      const p2 = project2D(toDef.centroid, size);
      const color = arr.color ?? '#ffffff';

      if (arr.fromSticker === arr.toSticker) {
        // Indicador circular para giro/orientación en el sitio
        arrowPaths.push(
          `<circle cx="${p1.x.toFixed(1)}" cy="${p1.y.toFixed(1)}" r="5" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="3 2" />`
        );
      } else {
        // Curva cuadrática suave
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2 - 8;
        arrowPaths.push(
          `<path d="M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}" fill="none" stroke="#0f172a" stroke-width="3.4" stroke-linecap="round" />`,
          `<path d="M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" marker-end="url(#arrow-${alg.id})" />`
        );
      }
    }
  }

  return `
    <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="fto-svg" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <marker id="arrow-${alg.id}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#ffffff" stroke="#0f172a" stroke-width="1"/>
        </marker>
      </defs>
      <g>${polygons.join('')}</g>
      <g>${arrowPaths.join('')}</g>
    </svg>
  `;
}