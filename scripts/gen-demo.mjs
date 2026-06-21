// Erzeugt demo-daten.json (Repo-Wurzel) — den vollen Demo-Bestand zum Einlesen über
// „Backup einlesen" in der App (ersetzt den aktuellen Bestand). Datumswerte sind relativ
// zum Erzeugungszeitpunkt → für eine aktuelle Präsentation am besten frisch erzeugen:
//   node scripts/gen-demo.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k), clear: () => mem.clear(),
};

const here = dirname(fileURLToPath(import.meta.url));
const S = await import('../src/js/store/localStore.js');   // Import seedet den Demo-Bestand
const data = await S.exportAll();
const out = join(here, '..', 'demo-daten.json');
writeFileSync(out, JSON.stringify(data, null, 2));
const n = c => (data[c] || []).length;
console.log(`demo-daten.json geschrieben: ${n('projekte')} Projekte, ${n('sprints')} Sprints, ${n('tickets')} Tickets, ${n('kunden')} Kunden, ${n('personen')} Personen, ${n('teams')} Teams, ${n('vorlagen')} Vorlagen`);
