// Baut src/_e2e.html: Kopie von src/index.html mit injiziertem E2E-Treiber (nach app.js).
// src/_e2e.html ist temporär (gitignored). Aufruf: `node tests/e2e/gen-drive.mjs`
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..', 'src');
let html = readFileSync(join(src, 'index.html'), 'utf8');
html = html.replace(
  '<script type="module" src="js/app.js"></script>',
  '<script type="module" src="js/app.js"></script>\n<script type="module" src="../tests/e2e/driver.js"></script>'
);
writeFileSync(join(src, '_e2e.html'), html);
console.log('src/_e2e.html erzeugt');
