import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.resolve('scripts/lowcubes-dump.html'), 'utf-8');

// 1. Buscar enlaces internos relacionados con FTO
const links = [...new Set([...html.matchAll(/href=["']([^"']*fto[^"']*)["']/gi)].map(m => m[1]))];
console.log('--- ENLACES FTO ENCONTRADOS ---');
console.log(links.length ? links.slice(0, 30) : 'Ninguno');

// 2. Buscar referencias a archivos .json o .js de datos
const dataFiles = [...new Set([...html.matchAll(/["']([^"']*\.(?:json|csv|txt))["']/gi)].map(m => m[1]))];
console.log('\n--- ARCHIVOS JSON/CSV ENCONTRADOS ---');
console.log(dataFiles.length ? dataFiles.slice(0, 20) : 'Ninguno');

// 3. Comprobar si es Next.js (__NEXT_DATA__) o si hay secuencias de algoritmos dentro de <script>
console.log('\n--- DATOS EMBEBIDOS ---');
console.log('¿Tiene __NEXT_DATA__?:', html.includes('__NEXT_DATA__'));
const algMatches = html.match(/(?:R'?|L'?|U'?|F'?)\s+(?:R'?|L'?|U'?|F'?)\s+(?:R'?|L'?|U'?|F'?)/g);
console.log('Posibles secuencias en bruto en el HTML:', algMatches ? algMatches.length : 0);
if (algMatches) {
  console.log('Muestra:', algMatches.slice(0, 5));
}