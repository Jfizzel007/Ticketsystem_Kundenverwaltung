// localStorage-Implementierung des Store-Vertrags (für eine Person, ohne Server).
// Alle Methoden sind async, damit ein späterer Umstieg auf ein Backend die UI
// nicht berührt. Der GESAMTE Datenbestand liegt als ein JSON-Objekt unter EINEM Key.
//
// Datenmodell: mehrere Sammlungen nebeneinander. Beziehungen laufen über stabile
// uid()-IDs, NIE über den Array-Index. status_transition, worklog, kommentar und
// sprint sind eigene Sammlungen und hängen nur per ID am Ticket.

import { DEFAULTS, LIST_FIELDS, STATUS_START, STATUS_DONE, STATUS_ORDER } from '../schema.js';
import { LIST_FIELDS as KUNDE_LIST_FIELDS } from '../kundeschema.js';
import { baueDemoBestand } from './demoData.js';

const STORE_KEY = 'ticketsystem_v1';
const DEMO_KEY = 'ticketsystem_demo';

// Urheber eines Statuswechsels. Ohne Benutzerkonten ein fester Wert; mit einem
// Backend würde daraus der angemeldete Nutzer.
const MOVER = 'lokal';

// Leerer Datenbestand — eine Quelle für die Liste der Sammlungen.
const EMPTY = () => ({
  projekte: [],
  tickets: [],
  transitions: [],   // status_transition (Append-only)
  worklogs: [],
  kommentare: [],
  sprints: [],
  kunden: [],         // integriertes Kunden-Modul
  personen: [],       // Team/Personen — Vorstufe zu echten Benutzerkonten
  teams: [],          // Gruppen (mit Bereichen) für Ticket-Routing/Feintriage
  vorlagen: [],       // Ticket-Vorlagen {id,name,vorlage:{…}}
});

// Verschiebt ein ISO-Datum (YYYY-MM-DD) um ein Wiederkehr-Intervall; leere/ungültige
// Basis → ab heute. Für wiederkehrende Tickets.
function shiftDate(baseIso, interval) {
  const d = (baseIso && /^\d{4}-\d{2}-\d{2}$/.test(baseIso)) ? new Date(baseIso + 'T00:00:00') : new Date();
  if (interval === 'woechentlich') d.setDate(d.getDate() + 7);
  else if (interval === 'monatlich') d.setMonth(d.getMonth() + 1);
  else if (interval === 'quartalsweise') d.setMonth(d.getMonth() + 3);
  else if (interval === 'jaehrlich') d.setFullYear(d.getFullYear() + 1);
  else return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function uid() {
  // crypto.randomUUID ist auf localhost (Secure Context) und in Node verfügbar und
  // praktisch kollisionsfrei. Fallback mit verlängertem Zufallsanteil (8 statt 4 Zeichen),
  // da 4 Zeichen im selben ms-Fenster real kollidieren.
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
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
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch (e) {
    // localStorage-Limit (~5–10 MB) erreicht — v. a. durch Foto-Anhänge. Sauber melden
    // statt still scheitern; der alte Stand bleibt erhalten (setItem ist atomar).
    if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(e.message || ''))) {
      const err = new Error('Speicherlimit erreicht — bitte ein Backup machen und/oder Fotos entfernen.');
      err.code = 'QUOTA';
      throw err;
    }
    throw e;
  }
}

// Macht einen Ticket-Datensatz vollständig: fehlende Felder bekommen Defaults,
// Listen-Felder werden hart zu Arrays. So crasht ein Alt-Ticket ohne neue Felder nicht
// und die UI darf sich auf das vollständige Schema verlassen.
function normalizeTicket(t) {
  const o = { ...t };
  if (o.typ == null)        o.typ = DEFAULTS.typ;
  // Unbekannter Status (z. B. aus einem Fremd-Import) → auf Default zwingen, damit das
  // Ticket nicht vom Board „verschwindet" (Board filtert strikt nach STATUS-Spalten;).
  if (o.status == null || !STATUS_ORDER.includes(o.status)) o.status = DEFAULTS.status;
  if (o.prioritaet == null) o.prioritaet = DEFAULTS.prioritaet;
  if (o.titel == null)        o.titel = '';
  if (o.beschreibung == null) o.beschreibung = '';
  if (o.zustaendig == null)   o.zustaendig = '';
  if (o.projekt_id === undefined)   o.projekt_id = null;
  if (o.sprint_id === undefined)    o.sprint_id = null;
  if (o.kunde_id === undefined)     o.kunde_id = null;
  if (o.team_id === undefined)      o.team_id = null;   // zuständige Gruppe (Routing)
  if (o.kategorie == null)          o.kategorie = '';   // Bereich im Team (Feintriage)
  if (o.faellig == null)            o.faellig = '';     // Fälligkeitsdatum YYYY-MM-DD
  if (o.betrag === undefined)       o.betrag = null;    // Betrag in € (Zahl) oder null
  if (!Array.isArray(o.checkliste)) o.checkliste = [];  // Subtasks {id,text,erledigt}
  if (!Array.isArray(o.fotos))      o.fotos = [];       // Foto-Anhänge (data-URLs)
  if (!Array.isArray(o.anhaenge))   o.anhaenge = [];     // Datei-Anhänge {id,name,type,size,data,at} (beliebige Dateien)
  o.archiviert = !!o.archiviert;                          // archivierte Tickets: aus Arbeitsansichten raus, Historie bleibt
  if (o.wiederkehr == null)         o.wiederkehr = '';  // '' | woechentlich | monatlich | quartalsweise | jaehrlich
  if (!Array.isArray(o.blockiert_von)) o.blockiert_von = [];   // ticket-ids, die dieses Ticket blockieren
  if (o.schaetzung_sek === undefined)  o.schaetzung_sek = null; // Zeitschätzung in Sekunden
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
    // Echtes Merge auf dem Bestand (analog saveSprint): ein Teil-Update (z. B. nur
    // Umbenennen) darf key/beschreibung nicht mit '' überschreiben.
    // created_at ist systemvergeben & unveränderlich → aus dem Bestand erhalten.
    const merged = { ...data.projekte[i], ...p, created_at: data.projekte[i].created_at };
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
  const t = read().tickets.find(t => t && t.id === id);
  return t ? normalizeTicket(t) : null;
}

// Anlegen ODER aktualisieren — die id entscheidet. Beim Anlegen wird nr (pro Projekt)
// hochgezählt, sofern nicht gesetzt. Hinweis: Statuswechsel laufen NICHT über saveTicket,
// sondern über moveTicket — nur so entsteht die status_transition-Zeile.
export async function saveTicket(t) {
  const data = read();
  if (t.id) {
    const i = data.tickets.findIndex(x => x.id === t.id);
    if (i === -1) throw new Error(`Ticket ${t.id} nicht gefunden.`);
    // nr & created_at sind systemvergeben & unveränderlich → aus dem Bestand erhalten,
    // damit sie auch bei einem unvollständigen Update-Objekt nicht verloren gehen
    // (nr-Schutz auch bei leerem String, analog saveKunde).
    // Status sowie started_at/completed_at/reihenfolge werden AUSSCHLIESSLICH über
    // moveTicket gepflegt → hier immer aus dem Bestand erhalten, sonst kann ein
    // veralteter Detail-Save eine zwischenzeitliche Statusänderung zurücksetzen und
    // Status/Transition-Log dauerhaft auseinanderlaufen lassen.
    const prev = data.tickets[i];
    // Projektwechsel → neue laufende Nr. im Zielprojekt (Nr. ist pro Projekt eindeutig);
    // sonst die bestehende Nr. erhalten (auch bei leerem String).
    const projChanged = t.projekt_id !== undefined && t.projekt_id !== prev.projekt_id;
    const nr = projChanged
      ? nextNr(data.tickets.filter(x => x.id !== t.id), t.projekt_id ?? null)
      : ((t.nr === '' || t.nr == null) ? prev.nr : t.nr);
    const merged = normalizeTicket({
      ...t,
      nr,
      created_at: t.created_at ?? prev.created_at,
      status: prev.status,
      started_at: prev.started_at,
      completed_at: prev.completed_at,
      reihenfolge: prev.reihenfolge,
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
// EISERNE REGEL: Bei einem Statuswechsel wird AUTOMATISCH eine
// status_transition-Zeile (Append-only) geschrieben — sie ist nicht nachträglich
// rekonstruierbar und Basis aller Zeit-Reports. Statuswechsel laufen DESHALB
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
  let becameDone = false;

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
    if (nach === STATUS_DONE) { ticket.completed_at = at; becameDone = true; }
    else if (von === STATUS_DONE) ticket.completed_at = null; // wieder eröffnet
    changed = true;
  }

  if (changes.sprint_id !== undefined && changes.sprint_id !== ticket.sprint_id) {
    ticket.sprint_id = changes.sprint_id;
    changed = true;
  }

  if (changes.reihenfolge !== undefined && Number.isFinite(changes.reihenfolge)
      && changes.reihenfolge !== ticket.reihenfolge) {
    ticket.reihenfolge = changes.reihenfolge;
    changed = true;
  }

  if (changed) {
    ticket.updated_at = at;
    data.tickets[i] = ticket;
    // Wiederkehrendes Ticket: beim Abschließen automatisch das nächste Vorkommen anlegen
    // (Backlog, neue Fälligkeit, Checkliste zurückgesetzt, ohne Fotos).
    if (becameDone && ticket.wiederkehr) {
      data.tickets.push(normalizeTicket({
        ...ticket,
        id: uid(),
        nr: nextNr(data.tickets, ticket.projekt_id ?? null),
        status: 'backlog',
        started_at: null,
        completed_at: null,
        created_at: at,
        updated_at: at,
        reihenfolge: 0,
        faellig: shiftDate(ticket.faellig, ticket.wiederkehr),
        checkliste: (ticket.checkliste || []).map(it => ({ id: uid(), text: it.text, erledigt: false })),
        fotos: [],
        anhaenge: [],
        archiviert: false,
      }));
    }
    write(data);
  }
  return ticket;
}

// --- Kommentare --------------------------------------------------------------

// Kommentare eines Tickets, chronologisch (älteste zuerst).
export async function listKommentare(ticket_id) {
  return read().kommentare
    .filter(k => k.ticket_id === ticket_id)
    .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
}

// Hängt einen Kommentar an ein Ticket. Leerer Text wird abgewiesen.
export async function addKommentar(ticket_id, k = {}) {
  const data = read();
  if (!data.tickets.some(t => t.id === ticket_id)) {
    throw new Error(`Ticket ${ticket_id} nicht gefunden.`);
  }
  const text = String(k.text ?? '').trim();
  if (!text) throw new Error('Kommentar darf nicht leer sein.');
  const created = { id: uid(), ticket_id, text, by: MOVER, created_at: nowIso() };
  data.kommentare.push(created);
  write(data);
  return created;
}

// --- Worklogs (Zeiterfassung) ------------------------------------------------

// Worklogs eines Tickets, chronologisch (älteste zuerst).
export async function listWorklogs(ticket_id) {
  return read().worklogs
    .filter(w => w.ticket_id === ticket_id)
    .sort((a, b) => (a.started_at || a.created_at || '').localeCompare(b.started_at || b.created_at || ''));
}

// Bucht Zeit auf ein Ticket. `sekunden` muss > 0 sein.
export async function addWorklog(ticket_id, w = {}) {
  const data = read();
  if (!data.tickets.some(t => t.id === ticket_id)) {
    throw new Error(`Ticket ${ticket_id} nicht gefunden.`);
  }
  const sekunden = Math.round(Number(w.sekunden) || 0);
  // Number.isFinite fängt auch Infinity ab (Math.round(Infinity)===Infinity, und
  // Infinity<=0 ist false → würde sonst Summen/Reports vergiften).
  if (!Number.isFinite(sekunden) || sekunden <= 0) throw new Error('Dauer muss größer als 0 sein.');
  const created = {
    id: uid(),
    ticket_id,
    sekunden,
    started_at: w.started_at || nowIso().slice(0, 10),
    kommentar: String(w.kommentar ?? '').trim(),
    by: MOVER,
    created_at: nowIso(),
  };
  data.worklogs.push(created);
  write(data);
  return created;
}

// --- Sprints -----------------------------------------------------------------

const SPRINT_STATI = ['geplant', 'aktiv', 'abgeschlossen'];

// Sprints (optional je Projekt), sortiert nach Start, dann Anlegedatum.
export async function listSprints(projekt_id) {
  const all = read().sprints;
  const list = projekt_id ? all.filter(s => s.projekt_id === projekt_id) : all;
  return list.slice().sort((a, b) =>
    (a.start || '').localeCompare(b.start || '') || (a.created_at || '').localeCompare(b.created_at || ''));
}

// Anlegen ODER aktualisieren. Geschäftsregel: pro Projekt höchstens EIN aktiver
// Sprint — wird einer auf 'aktiv' gesetzt, fallen andere aktive desselben Projekts
// auf 'geplant' zurück.
export async function saveSprint(s) {
  const data = read();
  const status = SPRINT_STATI.includes(s.status) ? s.status : 'geplant';
  let saved;
  if (s.id) {
    const i = data.sprints.findIndex(x => x.id === s.id);
    if (i === -1) throw new Error(`Sprint ${s.id} nicht gefunden.`);
    saved = { ...data.sprints[i], ...s, status, created_at: data.sprints[i].created_at };
    data.sprints[i] = saved;
  } else {
    saved = {
      id: uid(),
      projekt_id: s.projekt_id ?? null,
      name: s.name ?? '',
      start: s.start ?? '',
      ende: s.ende ?? '',
      status,
      created_at: nowIso(),
    };
    data.sprints.push(saved);
  }
  if (status === 'aktiv') {
    for (const sp of data.sprints) {
      if (sp.id !== saved.id && sp.projekt_id === saved.projekt_id && sp.status === 'aktiv') {
        sp.status = 'geplant';
      }
    }
  }
  write(data);
  return saved;
}

// Löscht den Sprint UND gibt zugeordnete Tickets frei (zurück in den Backlog).
export async function deleteSprint(id) {
  const data = read();
  data.sprints = data.sprints.filter(s => s.id !== id);
  for (const t of data.tickets) if (t.sprint_id === id) t.sprint_id = null;
  write(data);
}

// --- Demo-Daten --------------------------------------------------------------

// Ein frischer Browser (Key noch nie gesetzt) startet mit den Beispieldaten aus
// demoData.js. Danach passiert nichts mehr von allein: Wer leer startet, bleibt leer.
// Es sind ganz normale Datensätze, jeder lässt sich ändern und löschen.
export function buildDemoData() {
  return baueDemoBestand({ leer: EMPTY, uid, normalizeTicket });
}

function seedDemoIfFirstStart() {
  if (localStorage.getItem(STORE_KEY) !== null) return;
  write(buildDemoData());
  setDemo(true);
}

// Merker „hier liegen Beispieldaten" — steuert nur Hinweise in der Oberfläche und
// steht bewusst neben dem Bestand, damit Backups ihn nicht mitschleppen.
export function isDemo() {
  try { return localStorage.getItem(DEMO_KEY) === '1'; } catch { return false; }
}
export function setDemo(an) {
  try { if (an) localStorage.setItem(DEMO_KEY, '1'); else localStorage.removeItem(DEMO_KEY); } catch { /* nur ein Hinweis */ }
}

// Ersetzt den GESAMTEN Bestand durch frische Beispieldaten (Datumswerte ab heute).
export async function loadDemo() {
  write(buildDemoData());
  setDemo(true);
}

// Entfernt den GESAMTEN Bestand. Der Key bleibt gesetzt, sonst käme beim nächsten
// Laden die Demo zurück.
export async function clearAll() {
  write(EMPTY());
  setDemo(false);
}

seedDemoIfFirstStart();
ensureKundeIds();   // Alt-/Importdaten ohne Eintrags-id einmalig migrieren

// --- Kunden (integriertes Kunden-Modul) ----------------------------------

// Stellt sicher, dass Listen-Felder (gespraeche/todos) Arrays sind UND jeder Eintrag
// eine stabile `id` hat (id-basiertes Bearbeiten statt fragiler Array-Indizes).
function normalizeKunde(kunde) {
  const k = { ...kunde };
  if (k.ampel == null) k.ampel = '';   // Kunden-Ampel (Aktiv/Risiko/Kritisch), '' = nicht gesetzt
  for (const f of KUNDE_LIST_FIELDS) {
    if (!Array.isArray(k[f])) k[f] = [];
    else k[f] = k[f].map(it => (it && it.id) ? it : { ...it, id: uid() });
  }
  return k;
}

function nextKundeNr(kunden) {
  const max = kunden.reduce((m, k) => Math.max(m, parseInt(k.nr, 10) || 0), 0);
  return max + 1;
}

// Einmalige Migration: bestehenden gespraeche/todos eine stabile id geben und
// persistieren, damit die im UI gemerkte id über Reads/Reloads stabil bleibt.
function ensureKundeIds() {
  const data = read();
  let changed = false;
  for (const k of data.kunden) {
    for (const f of KUNDE_LIST_FIELDS) {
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

export async function listKunden() {
  return read().kunden.map(normalizeKunde);
}

export async function getKunde(id) {
  const k = read().kunden.find(k => k && k.id === id);
  return k ? normalizeKunde(k) : null;
}

// Anlegen ODER aktualisieren — die id entscheidet. (Aufrufer übergibt beim Bearbeiten
// das vollständige Objekt, sonst gehen Listen-Felder verloren.)
export async function saveKunde(kunde) {
  const data = read();
  if (kunde.id) {
    const i = data.kunden.findIndex(k => k.id === kunde.id);
    if (i === -1) throw new Error(`Kunde ${kunde.id} nicht gefunden.`);
    // nr ist systemvergeben → aus dem Bestand erhalten (auch bei leerem String, analog saveTicket).
    const nr = (kunde.nr === '' || kunde.nr == null) ? data.kunden[i].nr : kunde.nr;
    const merged = normalizeKunde({ ...kunde, nr });
    data.kunden[i] = merged;
    write(data);
    return merged;
  }
  const nr = (kunde.nr === '' || kunde.nr == null) ? String(nextKundeNr(data.kunden)) : kunde.nr;
  const created = normalizeKunde({ ...kunde, id: uid(), nr });
  data.kunden.push(created);
  write(data);
  return created;
}

// Löscht den Kunden UND löst Ticket-Verknüpfungen (kunde_id → null).
export async function deleteKunde(id) {
  const data = read();
  data.kunden = data.kunden.filter(k => k.id !== id);
  for (const t of data.tickets) if (t.kunde_id === id) t.kunde_id = null;
  write(data);
}

// --- Personen / Team (Vorstufe zu echten Benutzerkonten) ----------------
// Bewusst schlank: Name (Pflicht) + optionale E-Mail + aktiv-Flag.
// Mit einem Backend würden daraus echte Konten; die Ticket-Zuweisung
// (`zustaendig`) bleibt vorerst ein Name-String (Combobox), kein harter Verweis.
function normalizePerson(p) {
  const o = { ...p };
  if (o.name == null)  o.name = '';
  if (o.email == null) o.email = '';
  if (o.aktiv == null) o.aktiv = true;
  if (!Array.isArray(o.teams)) o.teams = [];   // Team-Mitgliedschaften (team-ids), mehrfach möglich
  if (o.created_at == null) o.created_at = nowIso();
  return o;
}

export async function listPersonen() {
  return read().personen.filter(p => p && typeof p === 'object').map(normalizePerson);
}

export async function savePerson(p) {
  const data = read();
  if (p.id) {
    const i = data.personen.findIndex(x => x && x.id === p.id);
    if (i === -1) throw new Error(`Person ${p.id} nicht gefunden.`);
    const merged = normalizePerson({ ...data.personen[i], ...p, created_at: data.personen[i].created_at });
    data.personen[i] = merged;
    write(data);
    return merged;
  }
  const created = normalizePerson({ ...p, id: uid() });
  data.personen.push(created);
  write(data);
  return created;
}

// Löscht nur den Stammsatz. `zustaendig` an Tickets ist Freitext (kein Verweis) →
// historische Zuweisungen bleiben erhalten, keine Kaskade nötig.
export async function deletePerson(id) {
  const data = read();
  data.personen = data.personen.filter(p => p && p.id !== id);
  write(data);
}

// --- Teams / Gruppen (Routing + Bereiche für Feintriage) -------------------
// Eine Gruppe (z. B. „Technik") hat Bereiche/Kategorien (z. B. Datenbank/Netzwerk/VPS).
// Tickets werden grob an ein Team geroutet (ticket.team_id) und intern in einen Bereich
// gelegt (ticket.kategorie). Mitgliedschaft liegt an der Person (person.teams[]).
function normalizeTeam(t) {
  const o = { ...t };
  if (o.name == null) o.name = '';
  if (!Array.isArray(o.bereiche)) o.bereiche = [];
  else o.bereiche = o.bereiche.map(b => String(b)).filter(Boolean);
  o.kundenzugriff = !!o.kundenzugriff;   // Customer-Success-Flag: darf Kunden(-notizen) sehen
  if (o.created_at == null) o.created_at = nowIso();
  return o;
}

export async function listTeams() {
  return read().teams.filter(t => t && typeof t === 'object').map(normalizeTeam);
}

export async function saveTeam(t) {
  const data = read();
  if (t.id) {
    const i = data.teams.findIndex(x => x && x.id === t.id);
    if (i === -1) throw new Error(`Team ${t.id} nicht gefunden.`);
    const merged = normalizeTeam({ ...data.teams[i], ...t, created_at: data.teams[i].created_at });
    data.teams[i] = merged;
    write(data);
    return merged;
  }
  const created = normalizeTeam({ ...t, id: uid() });
  data.teams.push(created);
  write(data);
  return created;
}

// Löscht das Team und räumt Referenzen: Tickets verlieren team_id+kategorie,
// Personen die Mitgliedschaft.
export async function deleteTeam(id) {
  const data = read();
  data.teams = data.teams.filter(t => t && t.id !== id);
  for (const tk of data.tickets) if (tk.team_id === id) { tk.team_id = null; tk.kategorie = ''; }
  for (const p of data.personen) if (Array.isArray(p.teams)) p.teams = p.teams.filter(x => x !== id);
  write(data);
}

// --- Ticket-Vorlagen ---------------------------------------------------
// Eine Vorlage ist ein benanntes Feld-Set, aus dem neue Tickets vorbelegt werden.
function normalizeVorlage(v) {
  const o = { ...v };
  if (o.name == null) o.name = '';
  if (o.vorlage == null || typeof o.vorlage !== 'object') o.vorlage = {};
  if (o.created_at == null) o.created_at = nowIso();
  return o;
}

export async function listVorlagen() {
  return read().vorlagen.filter(v => v && typeof v === 'object').map(normalizeVorlage);
}

export async function saveVorlage(v) {
  const data = read();
  if (v.id) {
    const i = data.vorlagen.findIndex(x => x && x.id === v.id);
    if (i === -1) throw new Error(`Vorlage ${v.id} nicht gefunden.`);
    const merged = normalizeVorlage({ ...data.vorlagen[i], ...v, created_at: data.vorlagen[i].created_at });
    data.vorlagen[i] = merged;
    write(data);
    return merged;
  }
  const created = normalizeVorlage({ ...v, id: uid() });
  data.vorlagen.push(created);
  write(data);
  return created;
}

export async function deleteVorlage(id) {
  const data = read();
  data.vorlagen = data.vorlagen.filter(v => v && v.id !== id);
  write(data);
}

// --- Backup ------------------------------------------------------------------

// Vollständiger Bestand. Tickets normalisiert, damit jeder Datensatz alle Felder
// (inkl. Listen-Felder) explizit enthält — auch nie-gespeicherte Alt-Datensätze.
export async function exportAll() {
  const data = read();
  return { ...data, tickets: data.tickets.map(normalizeTicket), kunden: data.kunden.map(normalizeKunde) };
}

export async function importAll(incoming) {
  if (!incoming || typeof incoming !== 'object') {
    throw new Error('Ungültiges Backup: Objekt mit { projekte, tickets, … } erwartet.');
  }
  // Bestehende Sammlungen BEHALTEN; nur die im Backup enthaltenen überschreiben.
  // → Vollrestore (alle Sammlungen vorhanden) ersetzt alles; ein „nur-kunden"-Backup
  //   übernimmt nur die Kunden und lässt Tickets/Sprints/… unangetastet.
  const data = read();
  for (const key of Object.keys(EMPTY())) {
    if (Array.isArray(incoming[key])) data[key] = incoming[key];
  }
  // Kaputte/primitive Elemente (null, Strings …) aus einem Fremd-Backup wegfiltern,
  // sonst stirbt der GESAMTE Import an einem einzigen Element.
  const isObj = x => x && typeof x === 'object';
  for (const key of Object.keys(EMPTY())) data[key] = data[key].filter(isObj);
  // IDs sicherstellen, damit importierte Sätze über save/delete bearbeitbar bleiben.
  data.projekte = data.projekte.map(p => ({ ...p, id: p.id || uid() }));
  data.tickets  = data.tickets.map(t => normalizeTicket({ ...t, id: t.id || uid() }));
  data.kunden   = data.kunden.map(k => normalizeKunde({ ...k, id: k.id || uid() }));
  data.personen = data.personen.map(p => normalizePerson({ ...p, id: p.id || uid() }));
  data.teams    = data.teams.map(t => normalizeTeam({ ...t, id: t.id || uid() }));
  data.vorlagen = data.vorlagen.map(v => normalizeVorlage({ ...v, id: v.id || uid() }));
  // Tickets ohne nr nachnummerieren (pro Projekt), sonst zeigt ticketKey „X-undefined"
  // und die Sortierung wird NaN.
  for (const t of data.tickets) {
    if (t.nr == null || t.nr === '') t.nr = nextNr(data.tickets, t.projekt_id ?? null);
  }
  write(data);
}
