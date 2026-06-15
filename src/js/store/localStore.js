// localStorage-Implementierung des Store-Vertrags (Phase 1).
// Alle Methoden sind async, damit der spätere Supabase-Umstieg app.js nicht berührt.
// Daten liegen als ein JSON-Objekt { kunden: Kunde[] } unter EINEM Key.

import { LIST_FIELDS } from '../schema.js';

const STORE_KEY = 'werkbank_v2';

// Stellt sicher, dass alle Listen-Felder (gespraeche, todos) immer Arrays sind UND jeder Eintrag eine
// stabile `id` hat (für id-basiertes Bearbeiten/Löschen statt fragiler Array-Indizes).
// Deckt fehlendes Feld UND falschen Typ (null, string, …) ab.
function normalize(kunde) {
  for (const f of LIST_FIELDS) {
    if (!Array.isArray(kunde[f])) kunde[f] = [];
    else kunde[f] = kunde[f].map(it => (it && it.id) ? it : { ...it, id: uid() });
  }
  return kunde;
}

// Einmalige Migration: bestehenden gespraeche/todos eine stabile id geben und persistieren,
// damit die im UI gemerkte id über Reads/Reloads hinweg stabil bleibt.
function ensureIds() {
  const data = read();
  let changed = false;
  for (const k of data.kunden) {
    for (const f of LIST_FIELDS) {
      if (!Array.isArray(k[f])) continue;
      k[f] = k[f].map(it => {
        if (it && it.id) return it;
        changed = true;
        return { ...it, id: uid() };
      });
    }
  }
  if (changed) write(data);
}

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY));
    if (raw && Array.isArray(raw.kunden)) return raw;
  } catch {
    // defekter/fehlender Inhalt -> leerer Stand
  }
  return { kunden: [] };
}

function write(data) {
  localStorage.setItem(STORE_KEY, JSON.stringify(data));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function nextNr(kunden) {
  const max = kunden.reduce((m, k) => Math.max(m, parseInt(k.nr) || 0), 0);
  return max + 1;
}

// Demo-Daten EINMALIG bei jungfräulichem Start anlegen (Key noch nie gesetzt).
// Wer alle Kunden löscht, bekommt sie NICHT zurück. Leicht entfernbar: normale
// Datensätze, per Modal löschbar oder durch Backup-Restore überschreibbar.
function seedDemoIfFirstStart() {
  if (localStorage.getItem(STORE_KEY) !== null) return;
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  write({ kunden: [
    { id: uid(), nr: '1', kunde: 'Mustermann Logistik (Demo)', verantwortlich: 'A. Berger', status: 'umsetzung', ap: 'Frau Schulz', kanal: '+49 30 23125 456', letzter: day(0), naechster: day(2), sw: 'einrichtung', importer: 'arbeit', bpmn: 'fertig', lagerort: '\\\\srv01\\daten\\mlog', prio: 'hoch', erp: 'SAP', land: 'DE', notizen: 'Demo-Datensatz – jederzeit löschbar. Anbindung Lagersystem priorisiert.', userstory: 'US-204 Wareneingang automatisieren',
      gespraeche: [
        { datum: day(-7), kanal: 'telefon', text: 'Kick-off zur Lagersystem-Anbindung. Frau Schulz bestätigt, dass der Wareneingangs-Prozess bis Ende des Monats abgebildet sein soll. Mapping-Dokument wird von ihr bis Freitag geliefert.' },
        { datum: day(0),  kanal: 'teams',   text: 'Status-Call: Import-Konfiguration zu 70 % fertig. Offene Frage zu Chargen-Nummern — Klärung intern läuft, nächster Termin in 2 Tagen.' },
      ],
      todos: [
        { text: 'Mapping-Dokument von Frau Schulz einholen', erledigt: true },
        { text: 'Chargen-Nummern-Logik im Importer umsetzen', erledigt: false },
      ],
    },
    { id: uid(), nr: '2', kunde: 'Café Sonnenschein (Demo)', verantwortlich: 'T. Klein', status: 'onboarding', ap: 'Tom Klein', kanal: 'tom@sonnenschein.example', letzter: day(-5), naechster: day(-1), sw: 'nicht', importer: 'offen', bpmn: 'offen', lagerort: '', prio: 'mittel', erp: 'Lexware', land: 'AT', notizen: 'Demo-Datensatz – jederzeit löschbar. Reservierungstool gewünscht.', userstory: '',
      gespraeche: [
        { datum: day(-5), kanal: 'email', text: 'Tom Klein fragt nach dem Stand des Reservierungs-Moduls. Hat Beispiel-Screenshots aus einem anderen System geschickt, die als Vorlage dienen sollen. Antwort: Anforderungsanalyse diese Woche.' },
      ],
      todos: [
        { text: 'Anforderungsanalyse Reservierungstool abschließen', erledigt: false },
        { text: 'Termin für Onboarding-Workshop vereinbaren', erledigt: false },
      ],
    },
    { id: uid(), nr: '3', kunde: 'Schneider GmbH (Demo)', verantwortlich: 'A. Berger', status: 'live', ap: 'P. Schneider', kanal: '+49 89 99998 654', letzter: day(-12), naechster: '', sw: 'laeuft', importer: 'fertig', bpmn: 'fertig', lagerort: 'Cloud / EU', prio: 'niedrig', erp: 'Odoo', land: 'CH', notizen: 'Demo-Datensatz – jederzeit löschbar. Läuft stabil, Support-Vertrag aktiv.', userstory: '—',
      gespraeche: [
        { datum: day(-12), kanal: 'vorort', text: 'Quartalstreffen bei Schneider GmbH. System läuft stabil, keine offenen Fehler. P. Schneider wünscht im nächsten Quartal ein kurzes Reporting-Feature — wird als Wunsch notiert, kein akuter Bedarf.' },
        { datum: day(-30), kanal: 'telefon', text: 'Kurzer Support-Call: Benutzer konnte sich nicht einloggen — Passwort-Reset erledigt. Keine systemischen Probleme.' },
      ],
      todos: [
        { text: 'Reporting-Feature für Q3 bewerten und schätzen', erledigt: false },
        { text: 'Support-Vertrag für nächstes Jahr verlängern', erledigt: true },
      ],
    },
  ] });
}

seedDemoIfFirstStart();
ensureIds();   // Alt-Daten ohne Eintrags-id einmalig migrieren

export async function listKunden() {
  return read().kunden.map(normalize);
}

export async function getKunde(id) {
  const k = read().kunden.find(k => k.id === id);
  return k ? normalize(k) : null;
}

// Anlegen ODER aktualisieren — die id entscheidet.
export async function saveKunde(kunde) {
  const data = read();
  if (kunde.id) {
    const i = data.kunden.findIndex(k => k.id === kunde.id);
    if (i === -1) throw new Error(`Kunde ${kunde.id} nicht gefunden.`);
    data.kunden[i] = normalize(kunde);
  } else {
    // NR automatisch hochzählen, aber eine bereits gesetzte NR respektieren (überschreibbar).
    const nr = (kunde.nr === '' || kunde.nr == null) ? String(nextNr(data.kunden)) : kunde.nr;
    kunde = normalize({ ...kunde, id: uid(), nr });
    data.kunden.push(kunde);
  }
  write(data);
  return kunde;
}

export async function deleteKunde(id) {
  const data = read();
  data.kunden = data.kunden.filter(k => k.id !== id);
  write(data);
}

// Backup: vollständiger Datenbestand. normalize stellt sicher, dass JEDER Datensatz die
// Listen-Felder (gespraeche/todos) explizit enthält — auch nie-gespeicherte Alt-Datensätze.
export async function exportAll() {
  return { kunden: read().kunden.map(normalize) };
}

export async function importAll(data) {
  if (!data || !Array.isArray(data.kunden)) {
    throw new Error('Ungültiges Backup: { kunden: [...] } erwartet.');
  }
  // Jeden Datensatz normalisieren (Listen-Felder als Arrays) UND eine fehlende id ergänzen —
  // sonst lassen sich importierte Kunden später nicht über saveKunde/deleteKunde bearbeiten.
  write({ kunden: data.kunden.map(k => normalize({ ...k, id: k.id || uid() })) });
}
