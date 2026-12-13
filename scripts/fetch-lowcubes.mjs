import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'https://www.lowcubes.com';
const OUT_FILE = path.resolve('src/data/algorithms.json');

const PAGES = [
  { path: '/fto/l2c', phase: 'L2C', group: 'L2C', expected: 27 },
  { path: '/fto/lbt-2look', phase: 'LBT', group: 'LBT 2-Look', expected: 17 },
  { path: '/fto/lbt', phase: 'LBT', group: 'LBT', expected: 96 },
  { path: '/fto/pf', phase: '3L3T', group: 'PF', expected: 10 },
  { path: '/fto/tl', phase: '3L3T', group: 'TL', expected: 5 },
  { path: '/fto/lt', phase: '3L3T', group: 'LT', expected: 3 },
  { path: '/fto/tcp', phase: '2L3T', group: 'TCP', expected: 18 },
  { path: '/fto/1l3t', phase: '1L3T', group: '1L3T', expected: 180 },
];

function extractNextFPayload(html) {
  const pushes = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)];
  let full = '';
  for (const m of pushes) {
    try {
      full += JSON.parse(`"${m[1]}"`) + '\n';
    } catch {
      // ignorar fragmentos no decodificables
    }
  }
  return full;
}

// Extrae cada objeto JSON padre que contenga `"algorithms":[`
function extractCaseObjects(payload) {
  const cases = [];
  const marker = '"algorithms":[';
  let pos = 0;

  while (true) {
    const idx = payload.indexOf(marker, pos);
    if (idx === -1) break;
    pos = idx + marker.length;

    // Retroceder hasta la '{' que abre el objeto del caso
    let start = idx;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = idx - 1; i >= 0; i--) {
      const ch = payload[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\') {
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '}' || ch === ']') depth++;
      else if (ch === '{') {
        if (depth === 0) {
          start = i;
          break;
        }
        depth--;
      } else if (ch === '[') {
        depth--;
      }
    }

    // Avanzar desde `start` hasta la '}' que cierra el objeto del caso
    let end = -1;
    depth = 0;
    inStr = false;
    esc = false;
    for (let i = start; i < payload.length; i++) {
      const ch = payload[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\') {
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }

    if (end > start) {
      try {
        const obj = JSON.parse(payload.slice(start, end));
        if (Array.isArray(obj.algorithms) && obj.algorithms.length > 0) {
          cases.push(obj);
        }
      } catch {
        // ignorar si no es un objeto JSON válido
      }
    }
  }

  return cases;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  let existing = [];
  if (fs.existsSync(OUT_FILE)) {
    existing = JSON.parse(fs.readFileSync(OUT_FILE, 'utf-8'));
  }
  const baseF1 = existing.filter((a) => a.phase === 'F1');

  const extracted = [];
  const report = [];

  for (const page of PAGES) {
    const url = `${BASE_URL}${page.path}`;
    const res = await fetch(url);
    if (!res.ok) {
      report.push({ set: page.group, found: 0, expected: page.expected, status: `HTTP ${res.status}` });
      continue;
    }

    const html = await res.text();
    const payload = extractNextFPayload(html);
    const caseObjs = extractCaseObjects(payload);

    // Deduplicar por id de caso en la página
    const seenIds = new Set();
    let pageCount = 0;

    for (const c of caseObjs) {
      const cid = c.id ?? `${page.path}-${pageCount}`;
      if (seenIds.has(cid)) continue;
      seenIds.add(cid);

      const primary = c.algorithms.find((a) => a.is_primary) || c.algorithms[0];
      if (!primary?.notation) continue;

      pageCount++;
      const label = c.name || c.title || c.code || c.images?.[0]?.alt_text || `#${pageCount}`;
      const subGroup = c.group_label ? `${page.group} · ${c.group_label}` : page.group;

      extracted.push({
        id: `lc-${page.path.replace('/fto/', '')}-${cid}`,
        phase: page.phase,
        group: page.group,
        name: `${page.group} — ${label}`,
        notation: primary.notation.trim(),
        recognition: `Subconjunto ${subGroup}.`,
        notes: primary.notes || 'Practica el reconocimiento antes de ejecutar.',
      });
    }

    const ok = pageCount === page.expected;
    report.push({
      set: page.group,
      found: pageCount,
      expected: page.expected,
      status: ok ? 'OK' : `DIFERENCIA (${pageCount - page.expected})`,
    });

    await sleep(250);
  }

  console.log('\n--- VERIFICACIÓN DE CASOS POR APARTADO ---');
  console.table(report);

  const merged = [...baseF1, ...extracted];
  fs.writeFileSync(OUT_FILE, JSON.stringify(merged, null, 2), 'utf-8');
  console.log(`Guardado en src/data/algorithms.json: ${merged.length} totales (${baseF1.length} F1 + ${extracted.length} de LowCubes).`);
}

run().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});