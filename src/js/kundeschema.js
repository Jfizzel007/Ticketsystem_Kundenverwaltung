// Single Source of Truth des KUNDEN-Moduls (aus der integrierten Kundenverwaltung).
// Bewusst ein EIGENES Modul neben schema.js (Tickets) — beide definieren STATUS/PRIO,
// eine gemeinsame Datei gäbe Namenskollisionen. Konsumenten importieren mit Alias,
// z. B. `import { STATUS as KUNDE_STATUS } from './kundeschema.js'`.
//
// Farben referenzieren CSS-Variablen aus styles.css (themefähig).

// --- Status-Sets (Pills) ---
export const STATUS = [
  { id: 'neu',        label: 'Neu',          color: 'var(--grey)',   soft: 'var(--grey-soft)' },
  { id: 'onboarding', label: 'Onboarding',   color: 'var(--blue)',   soft: 'var(--blue-soft)' },
  { id: 'umsetzung',  label: 'In Umsetzung', color: 'var(--amber)',  soft: 'var(--amber-soft)' },
  { id: 'test',       label: 'Test',         color: 'var(--violet)', soft: 'var(--violet-soft)' },
  { id: 'live',       label: 'Live',         color: 'var(--green)',  soft: 'var(--green-soft)' },
  { id: 'onhold',     label: 'On Hold',      color: 'var(--grey)',   soft: 'var(--grey-soft)' },
];

export const SW = [
  { id: 'nicht',       label: 'Nicht aufgesetzt', color: 'var(--grey)',  soft: 'var(--grey-soft)' },
  { id: 'einrichtung', label: 'In Einrichtung',   color: 'var(--blue)',  soft: 'var(--blue-soft)' },
  { id: 'laeuft',      label: 'Läuft',            color: 'var(--green)', soft: 'var(--green-soft)' },
  { id: 'fehler',      label: 'Fehler',           color: 'var(--red)',   soft: 'var(--red-soft)' },
];

// Fortschritts-Set für Importer & BPMN.
export const PROG = [
  { id: 'offen',  label: 'Offen',     color: 'var(--grey)',  soft: 'var(--grey-soft)' },
  { id: 'arbeit', label: 'In Arbeit', color: 'var(--amber)', soft: 'var(--amber-soft)' },
  { id: 'fertig', label: 'Fertig',    color: 'var(--green)', soft: 'var(--green-soft)' },
  { id: 'na',     label: 'n. a.',     color: 'var(--grey)',  soft: 'var(--grey-soft)' },
];

// Kommunikationskanäle für Gesprächsnotizen.
export const KANAL = [
  { id: 'telefon', label: 'Telefon', icon: '📞' },
  { id: 'teams',   label: 'Teams',   icon: '💻' },
  { id: 'vorort',  label: 'Vor Ort', icon: '📍' },
  { id: 'email',   label: 'E-Mail',  icon: '✉' },
];

export const PRIO = {
  hoch:    { label: 'Hoch',    color: 'var(--red)',   soft: 'var(--red-soft)',   rank: 0 },
  mittel:  { label: 'Mittel',  color: 'var(--amber)', soft: 'var(--amber-soft)', rank: 1 },
  niedrig: { label: 'Niedrig', color: 'var(--green)', soft: 'var(--green-soft)', rank: 2 },
};

// Kunden-Ampel (zusätzlicher Gesundheits-/Risikostatus, unabhängig vom Projekt-STATUS).
// Leerer Wert '' = kein Ampel-Status gesetzt.
export const AMPEL = [
  { id: 'gruen', label: 'Aktiv',    color: 'var(--green)', soft: 'var(--green-soft)' },
  { id: 'gelb',  label: 'Risiko',   color: 'var(--amber)', soft: 'var(--amber-soft)' },
  { id: 'rot',   label: 'Kritisch', color: 'var(--red)',   soft: 'var(--red-soft)' },
];

// --- Default-Werte je Feld (für „Neuer Kunde") ---
export const DEFAULTS = {
  status: 'neu',
  sw: 'nicht',
  importer: 'offen',
  bpmn: 'offen',
  prio: 'mittel',
};

// --- Listen-Felder pro Kunde (keine Tabellenspalte; Default = leeres Array) ---
// gespraeche: [{ id, datum, kanal, text, qa?:[{frage,antwort}] }]
// todos:      [{ id, text, erledigt, faellig? }]
export const LIST_FIELDS = ['gespraeche', 'todos'];

// --- Felder/Spalten eines Kunde-Datensatzes ---
// k: Feldschlüssel | l: Label | pill: Pill-Set | prio: true | date: true | trunc: true
export const COLS = [
  { k: 'nr',            l: 'NR',             cls: 'nr', s: 's1' },
  { k: 'kunde',         l: 'Kunde',          cls: 'kunde', s: 's2' },
  { k: 'verantwortlich', l: 'Verantwortlicher' },
  { k: 'status',        l: 'Status',         pill: STATUS },
  { k: 'ap',            l: 'AP beim Kunden' },
  { k: 'kanal',         l: 'Kanal' },
  { k: 'letzter',       l: 'Letzter Kontakt', date: true },
  { k: 'naechster',     l: 'Nächster Termin', date: true, dead: true },
  { k: 'sw',            l: 'Status Software-Instanz', pill: SW },
  { k: 'importer',      l: 'Importer',       pill: PROG },
  { k: 'bpmn',          l: 'BPMN erstellt',  pill: PROG },
  { k: 'lagerort',      l: 'Lagerort Daten', trunc: true },
  { k: 'prio',          l: 'Priorität',      prio: true },
  { k: 'erp',           l: 'ERP' },
  { k: 'land',          l: 'Land' },
  { k: 'notizen',       l: 'Notizen',        trunc: true },
  { k: 'userstory',     l: 'Userstory/Task', trunc: true },
];

// Alle Feldschlüssel eines Kunde-Datensatzes (für Modal & Speichern).
export const FIELDS = COLS.map(c => c.k);

// Hilfsfunktion: Eintrag in einem Set anhand id finden (Fallback: erstes Element).
export const find = (arr, id) => arr.find(x => x.id === id) || arr[0];
