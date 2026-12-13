import fs from 'node:fs';
import path from 'node:path';

const FILE = path.resolve('src/data/algorithms.json');
const SUPPORTED_TOKEN =
  /^(?:(?:BR|BL|U|D|F|B|R|L)(?:w|s|o)?(?:2)?(?:'|)?|[SH]'?|\{(?:BR|BL|U|D|F|B|R|L),(?:BR|BL|U|D|F|B|R|L)\})$/i;

const data = JSON.parse(fs.readFileSync(FILE, 'utf-8'));
const unknownTokens = new Map();
let validCount = 0;

for (const alg of data) {
  const cleaned = alg.notation.replace(/[()[\]]/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  let algValid = true;

  for (const t of tokens) {
    if (!SUPPORTED_TOKEN.test(t)) {
      algValid = false;
      unknownTokens.set(t, (unknownTokens.get(t) || 0) + 1);
    }
  }
  if (algValid) validCount++;
}

console.log(`Total algoritmos: ${data.length}`);
console.log(`Compatibles con ftoEngine: ${validCount}`);

if (unknownTokens.size > 0) {
  console.log('\nTokens no soportados encontrados (token -> apariciones):');
  for (const [tok, count] of [...unknownTokens.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${tok} -> ${count}`);
  }
} else {
  console.log('Todos los tokens son compatibles.');
}