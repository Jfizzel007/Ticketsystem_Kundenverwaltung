// localStorage-Implementierung des Store-Vertrags (Phase 1, Single-User).
// Alle Methoden sind async, damit der spätere PocketBase-Umstieg (Phase 2) die UI
// nicht berührt. Der GESAMTE Datenbestand liegt als ein JSON-Objekt unter EINEM Key.
//
// Datenmodell (spec.md): mehrere Sammlungen nebeneinander. Beziehungen über stabile
// uid()-IDs, NIE über Array-Index (Lesson aus der Kundenverwaltung). status_transition,
// worklog, kommentar, sprint sind hier strukturell vorgesehen; ihre Schreib-APIs
// (moveTicket → M1.2, addWorklog → M5, addKommentar → M2.2, saveSprint → M4) kommen
// in den jeweiligen Meilensteinen dazu. M1.1 implementiert Projekt- & Ticket-CRUD.

import { DEFAULTS, LIST_FIELDS, STATUS_START, STATUS_DONE } from '../schema.js';

const STORE_KEY = 'ticketsystem_v1';

// Urheber eines Statuswechsels. Single-User → fester Wert; in Phase 2 (PocketBase)
// wird das der echte angemeldete Nutzer.
const MOVER = 'lokal';

// Leerer Datenbestand — eine Quelle für die Liste der Sammlungen.
const EMPTY = () => ({
  projekte: [],
  tickets: [],
  transitions: [],   // status_transition (Append-only) — ab M1.2
  worklogs: [],       // ab M5
  kommentare: [],     // ab M2.2
  sprints: [],        // ab M4
});

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function nowIso() {
  return new Date().toISOString();
}

// Liest den Bestand robust: defekter/fehlender Inhalt → leerer Stand; jede Sammlung
// wird garantiert zu einem Array (alter/teilweiser Inhalt crasht nichts).
function read() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { /* defekt → leer */ }
  const data = EMPTY();
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(data)) {
      if (Array.isArray(raw[key])) data[key] = raw[key];
    }
  }
  return data;
}

function write(data) {
  localStorage.setItem(STORE_KEY, JSON.stringify(data));
}

// Macht einen Ticket-Datensatz vollständig: fehlende Felder bekommen Defaults,
// Listen-Felder werden hart zu Arrays. So crasht ein Alt-Ticket ohne neue Felder nicht
// und die UI darf sich auf das vollständige Schema verlassen.
function normalizeTicket(t) {
  const o = { ...t };
  if (o.typ == null)        o.typ = DEFAULTS.typ;
  if (o.status == null)     o.status = DEFAULTS.status;
  if (o.prioritaet == null) o.prioritaet = DEFAULTS.prioritaet;
  if (o.titel == null)        o.titel = '';
  if (o.beschreibung == null) o.beschreibung = '';
  if (o.zustaendig == null)   o.zustaendig = '';
  if (o.projekt_id === undefined)   o.projekt_id = null;
  if (o.sprint_id === undefined)    o.sprint_id = null;
  if (o.kunde_id === undefined)     o.kunde_id = null;
  if (o.started_at === undefined)   o.started_at = null;
  if (o.completed_at === undefined) o.completed_at = null;
  if (o.updated_at === undefined)   o.updated_at = null;
  if (o.created_at == null)         o.created_at = nowIso();
  if (typeof o.reihenfolge !== 'number') o.reihenfolge = 0;
  for (const f of LIST_FIELDS) {
    if (!Array.isArray(o[f])) o[f] = [];
  }
  return o;
}

// Laufende Nummer PRO Projekt (Anzeige z. B. „WEB-12").
function nextNr(tickets, projekt_id) {
  const max = tickets
    .filter(t => t.projekt_id === projekt_id)
    .reduce((m, t) => Math.max(m, parseInt(t.nr, 10) || 0), 0);
  return max + 1;
}

// --- Projekte ----------------------------------------------------------------

export async function listProjekte() {
  return read().projekte;
}

// Anlegen ODER aktualisieren — die id entscheidet.
export async function saveProjekt(p) {
  const data = read();
  if (p.id) {
    const i = data.projekte.findIndex(x => x.id === p.id);
    if (i === -1) throw new Error(`Projekt ${p.id} nicht gefunden.`);
    // created_at ist systemvergeben & unveränderlich → aus dem Bestand erhalten.
    const merged = {
      ...p,
      key: p.key ?? '',
      name: p.name ?? '',
      beschreibung: p.beschreibung ?? '',
      created_at: p.created_at ?? data.projekte[i].created_at,
    };
    data.projekte[i] = merged;
    write(data);
    return merged;
  }
  const created = {
    ...p,
    id: uid(),
    key: p.key ?? '',
    name: p.name ?? '',
    beschreibung: p.beschreibung ?? '',
    created_at: p.created_at ?? nowIso(),
  };
  data.projekte.push(created);
  write(data);
  return created;
}

// --- Tickets -----------------------------------------------------------------

// Optional auf ein Projekt einschränken. Immer normalisiert (vollständige Felder).
export async function listTickets(projekt_id) {
  const tickets = read().tickets.map(normalizeTicket);
  return projekt_id ? tickets.filter(t => t.projekt_id === projekt_id) : tickets;
}

export async function getTicket(id) {
  const t = read().tickets.find(t => t.id === id);
  return t ? normalizeTicket(t) : null;
}

// Anlegen ODER aktualisieren — die id entscheidet. Beim Anlegen wird nr (pro Projekt)
// hochgezählt, sofern nicht gesetzt. Hinweis: Statuswechsel laufen NICHT über saveTicket,
// sondern über moveTicket (ab M1.2) — nur so entsteht die status_transition-Zeile.
export async function saveTicket(t) {
  const data = read();
  if (t.id) {
    const i = data.tickets.findIndex(x => x.id === t.id);
    if (i === -1) throw new Error(`Ticket ${t.id} nicht gefunden.`);
    // nr & created_at sind systemvergeben & unveränderlich → aus dem Bestand erhalten,
    // damit sie auch bei einem unvollständigen Update-Objekt nicht verloren gehen.
    const prev = data.tickets[i];
    const merged = normalizeTicket({
      ...t,
      nr: t.nr ?? prev.nr,
      created_at: t.created_at ?? prev.created_at,
      updated_at: nowIso(),
    });
    data.tickets[i] = merged;
    write(data);
    return merged;
  }
  const nr = (t.nr == null || t.nr === '') ? nextNr(data.tickets, t.projekt_id ?? null) : t.nr;
  const created = normalizeTicket({
    ...t,
    id: uid(),
    nr,
    created_at: nowIso(),
    updated_at: nowIso(),
  });
  data.tickets.push(created);
  write(data);
  return created;
}

// Löscht das Ticket UND seine abhängigen Sätze (Transitions/Worklogs/Kommentare),
// damit keine verwaisten Zeilen zurückbleiben.
export async function deleteTicket(id) {
  const data = read();
  data.tickets     = data.tickets.filter(t => t.id !== id);
  data.transitions = data.transitions.filter(x => x.ticket_id !== id);
  data.worklogs    = data.worklogs.filter(x => x.ticket_id !== id);
  data.kommentare  = data.kommentare.filter(x => x.ticket_id !== id);
  write(data);
}

// Bewegt ein Ticket: Status, Sprint-Zuordnung und/oder Spalten-Reihenfolge.
// EISERNE REGEL (spec.md): Bei einem Statuswechsel wird AUTOMATISCH eine
// status_transition-Zeile (Append-only) geschrieben — sie ist nicht nachträglich
// rekonstruierbar und Basis aller Zeit-Reports (M5). Statuswechsel laufen DESHALB
// über moveTicket, nicht über saveTicket. Zeitstempel:
//   - erster Wechsel nach 'in_arbeit' → started_at (einmalig, danach unverändert)
//   - Wechsel nach 'erledigt' → completed_at; Wieder-Eröffnung → completed_at zurück auf null
//   - jede tatsächliche Änderung → updated_at
// Alle Zeitstempel eines Vorgangs nutzen denselben UTC-ISO-Zeitpunkt.
export async function moveTicket(id, changes = {}) {
  const data = read();
  const i = data.tickets.findIndex(t => t.id === id);
  if (i === -1) throw new Error(`Ticket ${id} nicht gefunden.`);

  const ticket = normalizeTicket(data.tickets[i]);
  const at = nowIso();
  let changed = false;

  if (changes.status !== undefined && changes.status !== ticket.status) {
    const von = ticket.status;
    const nach = changes.status;
    data.transitions.push({
      id: uid(),
      ticket_id: id,
      feld: 'status',
      von,
      nach,
      at,
      by: MOVER,
    });
    ticket.status = nach;
    if (nach === STATUS_START && ticket.started_at == null) ticket.started_at = at;
    if (nach === STATUS_DONE) ticket.completed_at = at;
    else if (von === STATUS_DONE) ticket.completed_at = null; // wieder eröffnet
    changed = true;
  }

  if (changes.sprint_id !== undefined && changes.sprint_id !== ticket.sprint_id) {
    ticket.sprint_id = changes.sprint_id;
    changed = true;
  }

  if (changes.reihenfolge !== undefined && changes.reihenfolge !== ticket.reihenfolge) {
    ticket.reihenfolge = changes.reihenfolge;
    changed = true;
  }

  if (changed) {
    ticket.updated_at = at;
    data.tickets[i] = ticket;
    write(data);
  }
  return ticket;
}

// --- Backup ------------------------------------------------------------------

// Vollständiger Bestand. Tickets normalisiert, damit jeder Datensatz alle Felder
// (inkl. Listen-Felder) explizit enthält — auch nie-gespeicherte Alt-Datensätze.
export async function exportAll() {
  const data = read();
  return { ...data, tickets: data.tickets.map(normalizeTicket) };
}

export async function importAll(incoming) {
  if (!incoming || typeof incoming !== 'object') {
    throw new Error('Ungültiges Backup: Objekt mit { projekte, tickets, … } erwartet.');
  }
  const data = EMPTY();
  for (const key of Object.keys(data)) {
    if (Array.isArray(incoming[key])) data[key] = incoming[key];
  }
  // IDs sicherstellen, damit importierte Sätze über save/delete bearbeitbar bleiben.
  data.projekte = data.projekte.map(p => ({ ...p, id: p.id || uid() }));
  data.tickets  = data.tickets.map(t => normalizeTicket({ ...t, id: t.id || uid() }));
  write(data);
}
