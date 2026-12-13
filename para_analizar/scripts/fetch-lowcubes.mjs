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

// Acepta notación amplia de FTO (incluyendo BR/BL, capas w/s/o, minúsculas, T, rotaciones x/y/z y giros 2)
const MOVE_TOKEN = /^(?:BR|BL|U|D|F|B|R|L|u|d|f|b|r|l|T|x|y|z)(?:w|s|o|v)?(?:2)?(?:'|2)?$/;

function isAlgorithmLine(line) {
  const cleaned = line.replace(/[()[\],]/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 40) return false;
  return tokens.every((t) => MOVE_TOKEN.test(t));
}

function htmlToLines(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<\/?(tr|div|p|li|h1|h2|h3|h4|td|th|br|span)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&apos;|&#39;|&#x27;|&#8217;|&rsquo;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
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
    const lines = htmlToLines(html);
    const seenOnPage = new Set();
    let pageCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!isAlgorithmLine(line)) continue;
      if (seenOnPage.has(line)) continue;
      seenOnPage.add(line);

      const prev = lines[i - 1] || '';
      const validPrev =
        prev.length > 0 &&
        prev.length < 45 &&
        !isAlgorithmLine(prev) &&
        !/^(setup|alg|algorithm|moves|case)$/i.test(prev);

      pageCount++;
      extracted.push({
        id: `lc-${page.path.replace('/fto/', '')}-${pageCount}`,
        phase: page.phase,
        group: page.group,
        name: validPrev ? `${page.group} — ${prev}` : `${page.group} #${pageCount}`,
        notation: line,
        recognition: `Subconjunto ${page.group}.`,
        notes: 'Practica el reconocimiento antes de ejecutar.',
      });
    }

    const ok = pageCount === page.expected;
    if (!ok) {
      const slug = page.path.replace('/fto/', '');
      fs.writeFileSync(path.resolve(`scripts/debug-${slug}.html`), html, 'utf-8');
    }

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