import { mkdir, copyFile, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Source stays queryable by the project's graph. dist is disposable hosting output.
const root = new URL('./', import.meta.url);
await mkdir(new URL('dist/', root), { recursive: true });
for (const name of ['index.html', 'style.css', 'app.mjs', 'engine.mjs', 'exporters.mjs', 'timeline.mjs', 'presentation.mjs', 'dropdowns.mjs', 'density-reveal.mjs', 'mosaic-tiles.mjs', 'mesh-field.mjs', 'favicon.svg', 'modelo.html', 'modelo.mjs', 'modelo.css']) {
  await copyFile(new URL(`src/${name}`, root), new URL(`dist/${name}`, root));
}
await cp(new URL('src/assets/', root), new URL('dist/assets/', root), { recursive: true });
console.log(`Laboratório de Padrões preparado em ${fileURLToPath(new URL('dist/', root))}`);
