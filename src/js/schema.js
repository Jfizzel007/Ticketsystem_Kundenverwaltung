// Single Source of Truth des Ticketsystems: Status-Workflow, Prioritäten, Typen
// und Feld-Metadaten eines Tickets. UI UND Store lesen NUR von hier — Labels,
// Farben, Reihenfolge und Defaults werden an keiner anderen Stelle dupliziert.
//
// Farben referenzieren CSS-Variablen aus styles.css (themefähig). Der UI-Akzent
// (--accent) wird bewusst NICHT in Pills verwendet (siehe spec.md "Look & Feel").

// --- Status-Workflow ---------------------------------------------------------
// Reihenfolge dieser Liste == Reihenfolge der Kanban-Spalten (spec.md):
//   backlog → todo → in_arbeit → blockiert → review → erledigt
// `wip` (optional) = WIP-Limit der Board-Spalte; nur an den aktiven Arbeitsspalten
// gesetzt. Spalten ohne `wip` sind unbegrenzt (Backlog/To do/Erledigt).
export const STATUS = [
  { id: 'backlog',   label: 'Backlog',   color: 'var(--grey)',   soft: 'var(--grey-soft)' },
  { id: 'todo',      label: 'To do',     color: 'var(--blue)',   soft: 'var(--blue-soft)' },
  { id: 'in_arbeit', label: 'In Arbeit', color: 'var(--amber)',  soft: 'var(--amber-soft)', wip: 3 },
  { id: 'blockiert', label: 'Blockiert', color: 'var(--red)',    soft: 'var(--red-soft)' },
  { id: 'review',    label: 'Review',    color: 'var(--violet)', soft: 'var(--violet-soft)', wip: 2 },
  { id: 'erledigt',  label: 'Erledigt',  color: 'var(--green)',  soft: 'var(--green-soft)' },
];

// Reihenfolge der Status-Keys (Board-Spalten, Sortierung). Aus STATUS abgeleitet,
// damit es nur EINE Quelle gibt.
export const STATUS_ORDER = STATUS.map(s => s.id);

// Erster Status nach Verlassen des Backlogs = "Commitment" (Basis für Lead Time,
// siehe spec.md / Reports M5). Beim ersten Wechsel nach 'in_arbeit' → started_at,
// nach 'erledigt' → completed_at (umgesetzt in moveTicket(), M1.2).
export const STATUS_START = 'in_arbeit';
export const STATUS_DONE  = 'erledigt';

// --- Prioritäten -------------------------------------------------------------
// rank: kleiner = wichtiger (für Sortierung). Objekt, da per Key referenziert.
export const PRIO = {
  hoch:    { label: 'Hoch',    color: 'var(--red)',   soft: 'var(--red-soft)',   rank: 0 },
  mittel:  { label: 'Mittel',  color: 'var(--amber)', soft: 'var(--amber-soft)', rank: 1 },
  niedrig: { label: 'Niedrig', color: 'var(--green)', soft: 'var(--green-soft)', rank: 2 },
};

// --- Ticket-Typen ------------------------------------------------------------
export const TYP = [
  { id: 'aufgabe', label: 'Aufgabe', icon: '◆', color: 'var(--blue)',   soft: 'var(--blue-soft)' },
  { id: 'bug',     label: 'Bug',     icon: '●', color: 'var(--red)',    soft: 'var(--red-soft)' },
  { id: 'story',   label: 'Story',   icon: '▲', color: 'var(--violet)', soft: 'var(--violet-soft)' },
];

// --- Defaults für ein neues Ticket ------------------------------------------
export const DEFAULTS = {
  typ: 'aufgabe',
  status: 'backlog',
  prioritaet: 'mittel',
};

// --- Listen-Felder eines Tickets (immer Array, Default []) -------------------
// Nur Felder, die direkt am Ticket hängen. Kommentare, Worklogs und
// status_transitions leben in EIGENEN Sammlungen (spec.md Datenmodell), nicht
// als Ticket-Listenfeld.
export const LIST_FIELDS = ['labels'];

// --- Feld-Metadaten eines Tickets -------------------------------------------
// Single Source of Truth für Formular/Anzeige (genutzt ab M2).
//   k: Feldschlüssel | l: Label
//   pill: Status-Set | prio: true → Prio-Pill | typ: Typ-Set | list: Listen-Feld
//   ref: verweist auf eine andere Entität (per id)
export const FIELDS = [
  { k: 'nr',           l: 'Nr.' },
  { k: 'typ',          l: 'Typ',         typ: TYP },
  { k: 'titel',        l: 'Titel' },
  { k: 'beschreibung', l: 'Beschreibung' },
  { k: 'status',       l: 'Status',      pill: STATUS },
  { k: 'prioritaet',   l: 'Priorität',   prio: true },
  { k: 'zustaendig',   l: 'Zuständig' },
  { k: 'labels',       l: 'Labels',      list: true },
  { k: 'sprint_id',    l: 'Sprint',      ref: 'sprint' },
  { k: 'kunde_id',     l: 'Kunde',       ref: 'kunde' },
];

// Reine Schlüssel-Liste (z. B. zum Einsammeln der Formularwerte).
export const FIELD_KEYS = FIELDS.map(f => f.k);

// Hilfsfunktion: Eintrag in einem Set per id finden (Fallback: erstes Element).
export const find = (arr, id) => arr.find(x => x.id === id) || arr[0];
