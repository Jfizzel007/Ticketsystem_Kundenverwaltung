// localStorage-Implementierung des Store-Vertrags (Phase 1, Single-User).
// Alle Methoden sind async, damit der spätere PocketBase-Umstieg (Phase 2) die UI
// nicht berührt. Der GESAMTE Datenbestand liegt als ein JSON-Objekt unter EINEM Key.
//
// Datenmodell (spec.md): mehrere Sammlungen nebeneinander. Beziehungen über stabile
// uid()-IDs, NIE über Array-Index (Lesson aus der Kundenverwaltung). status_transition,
// worklog, kommentar, sprint sind hier strukturell vorgesehen; ihre Schreib-APIs
// (moveTicket → M1.2, addWorklog → M5, addKommentar → M2.2, saveSprint → M4) kommen
// in den jeweiligen Meilensteinen dazu. M1.1 implementiert Projekt- & Ticket-CRUD.

import { DEFAULTS, LIST_FIELDS, STATUS_START, STATUS_DONE, STATUS_ORDER } from '../schema.js';
import { LIST_FIELDS as KUNDE_LIST_FIELDS } from '../kundeschema.js';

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
  kunden: [],         // integriertes Kunden-Modul — ab M6
  personen: [],       // Team/Personen — Vorstufe zu echten Accounts (Phase 2)
  teams: [],          // Gruppen (mit Bereichen) für Ticket-Routing/Feintriage (C)
  vorlagen: [],       // Ticket-Vorlagen {id,name,vorlage:{…}} (F.2)
});

// Verschiebt ein ISO-Datum (YYYY-MM-DD) um ein Wiederkehr-Intervall; leere/ungültige
// Basis → ab heute. Für F.3 (wiederkehrende Tickets).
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
  // da 4 Zeichen im selben ms-Fenster real kollidieren (Audit-Befund M5).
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
    // localStorage-Limit (~5–10 MB) erreicht — v. a. durch Foto-Anhänge (D.4). Sauber melden
    // statt still scheitern; der alte Stand bleibt erhalten (setItem ist atomar).
    if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(e.message || ''))) {
      const err = new Error('Speicherlimit erreicht — bitte ein Backup machen und/oder Fotos entfernen. (Foto-Storage ist lokal begrenzt; großzügig erst mit dem Backend in Phase 2.)');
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
  // Ticket nicht vom Board „verschwindet" (Board filtert strikt nach STATUS-Spalten; Audit-Befund).
  if (o.status == null || !STATUS_ORDER.includes(o.status)) o.status = DEFAULTS.status;
  if (o.prioritaet == null) o.prioritaet = DEFAULTS.prioritaet;
  if (o.titel == null)        o.titel = '';
  if (o.beschreibung == null) o.beschreibung = '';
  if (o.zustaendig == null)   o.zustaendig = '';
  if (o.projekt_id === undefined)   o.projekt_id = null;
  if (o.sprint_id === undefined)    o.sprint_id = null;
  if (o.kunde_id === undefined)     o.kunde_id = null;
  if (o.team_id === undefined)      o.team_id = null;   // zuständige Gruppe (Routing, C.2)
  if (o.kategorie == null)          o.kategorie = '';   // Bereich im Team (Feintriage, C.2)
  if (o.faellig == null)            o.faellig = '';     // Fälligkeitsdatum YYYY-MM-DD (D.1)
  if (o.betrag === undefined)       o.betrag = null;    // Betrag in € (Zahl) oder null (D.1)
  if (!Array.isArray(o.checkliste)) o.checkliste = [];  // Subtasks {id,text,erledigt} (D.3)
  if (!Array.isArray(o.fotos))      o.fotos = [];       // Foto-Anhänge (data-URLs) (D.4)
  if (!Array.isArray(o.anhaenge))   o.anhaenge = [];     // Datei-Anhänge {id,name,type,size,data,at} (beliebige Dateien)
  o.archiviert = !!o.archiviert;                          // archivierte Tickets: aus Arbeitsansichten raus, Historie bleibt
  if (o.wiederkehr == null)         o.wiederkehr = '';  // '' | woechentlich | monatlich | quartalsweise | jaehrlich (F.3)
  if (!Array.isArray(o.blockiert_von)) o.blockiert_von = [];   // ticket-ids, die dieses Ticket blockieren (G.1)
  if (o.schaetzung_sek === undefined)  o.schaetzung_sek = null; // Zeitschätzung in Sekunden (G.4)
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
    // Umbenennen) darf key/beschreibung nicht mit '' überschreiben (Audit-Befund M3).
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
// sondern über moveTicket (ab M1.2) — nur so entsteht die status_transition-Zeile.
export async function saveTicket(t) {
  const data = read();
  if (t.id) {
    const i = data.tickets.findIndex(x => x.id === t.id);
    if (i === -1) throw new Error(`Ticket ${t.id} nicht gefunden.`);
    // nr & created_at sind systemvergeben & unveränderlich → aus dem Bestand erhalten,
    // damit sie auch bei einem unvollständigen Update-Objekt nicht verloren gehen
    // (nr-Schutz auch bei leerem String, analog saveKunde — Audit-Befund M2).
    // Status sowie started_at/completed_at/reihenfolge werden AUSSCHLIESSLICH über
    // moveTicket gepflegt → hier immer aus dem Bestand erhalten, sonst kann ein
    // veralteter Detail-Save eine zwischenzeitliche Statusänderung zurücksetzen und
    // Status/Transition-Log dauerhaft auseinanderlaufen lassen (Audit-Befund C1).
    const prev = data.tickets[i];
    // Projektwechsel → neue laufende Nr. im Zielprojekt (Nr. ist pro Projekt eindeutig);
    // sonst die bestehende Nr. erhalten (auch bei leerem String, Audit-Befund M2).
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
    // (Backlog, neue Fälligkeit, Checkliste zurückgesetzt, ohne Fotos). (F.3)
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
  // Infinity<=0 ist false → würde sonst Summen/Reports vergiften, Audit-Befund M1).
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

// EINMALIG bei jungfräulichem Start (Key noch nie gesetzt) Demo anlegen. Wer alles
// löscht, bekommt es NICHT zurück. Alles sind normale, löschbare Datensätze.
// Tickets werden über eine kleine Status-Kette „durchgespielt", damit konsistente
// status_transitions + Zeitstempel entstehen (Basis für plausible Reports in M5).
function seedDemoIfFirstStart() {
  if (localStorage.getItem(STORE_KEY) !== null) return;
  write(buildDemoData());
}

// Voller, realitätsnaher Demo-Bestand (Single-User-SMB: Software-/Service-Dienstleister).
// Relative Datumswerte → „heute/überfällig/nächste Termine" stimmen beim Laden. Wird vom
// Erst-Start-Seed UND vom Demo-Export (scripts/gen-demo.mjs) verwendet. day(n)=vor n Tagen
// (n>0 = Vergangenheit, n<0 = Zukunft).
export function buildDemoData() {
  const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString();
  const day = n => daysAgo(n).slice(0, 10);
  const data = EMPTY();

  // --- Teams (Gruppen mit Bereichen) ---
  const tCS = { id: uid(), name: 'Customer Success', bereiche: ['Onboarding', 'Vertrag', 'Schulung', 'Sonstiges'], kundenzugriff: true, created_at: daysAgo(120) };
  const tTech = { id: uid(), name: 'Technik', bereiche: ['Datenbank', 'Netzwerk', 'VPS', 'Frontend', 'API'], created_at: daysAgo(120) };
  const tVer = { id: uid(), name: 'Vertrieb', bereiche: ['Leads', 'Angebote', 'Demo'], created_at: daysAgo(120) };
  data.teams = [tCS, tTech, tVer];

  // --- Personen / Accounts ---
  const P = {};
  const person = (name, email, teams) => { const p = { id: uid(), name, email, aktiv: true, teams, created_at: daysAgo(120) }; data.personen.push(p); P[name] = p; return p; };
  person('A. Berger', 'anna.berger@firma.example', [tCS.id, tTech.id]);   // Teamleitung, in CS + Technik
  person('T. Klein', 'tom.klein@firma.example', [tTech.id]);
  person('S. Wagner', 'sara.wagner@firma.example', [tTech.id]);
  person('R. Yilmaz', 'rana.yilmaz@firma.example', [tTech.id]);
  person('M. Schmidt', 'max.schmidt@firma.example', [tCS.id]);
  person('L. Hofer', 'lea.hofer@firma.example', [tCS.id, tVer.id]);
  person('J. Brandt', 'jan.brandt@firma.example', [tVer.id]);
  person('C. Sommer', 'clara.sommer@firma.example', [tCS.id]);            // NUR CS → reduzierte Maske bei Technik

  // --- Projekte ---
  const pWeb = { id: uid(), key: 'WEB', name: 'Website Relaunch', beschreibung: 'Neuer Webauftritt + Shop.', created_at: daysAgo(90) };
  const pApp = { id: uid(), key: 'APP', name: 'Mobile App', beschreibung: 'iOS/Android-App für Kunden.', created_at: daysAgo(70) };
  const pErp = { id: uid(), key: 'ERP', name: 'ERP-Anbindung', beschreibung: 'Schnittstellen zu Kunden-ERPs.', created_at: daysAgo(40) };
  data.projekte = [pWeb, pApp, pErp];

  // --- Sprints (verschiedene Stati) ---
  const sWeb23 = { id: uid(), projekt_id: pWeb.id, name: 'Sprint 23', start: daysAgo(28), ende: daysAgo(14), status: 'abgeschlossen', created_at: daysAgo(30) };
  const sWeb24 = { id: uid(), projekt_id: pWeb.id, name: 'Sprint 24', start: daysAgo(7), ende: daysAgo(-7), status: 'aktiv', created_at: daysAgo(8) };
  const sWeb25 = { id: uid(), projekt_id: pWeb.id, name: 'Sprint 25', start: daysAgo(-8), ende: daysAgo(-21), status: 'geplant', created_at: daysAgo(2) };
  const sApp5 = { id: uid(), projekt_id: pApp.id, name: 'App Sprint 5', start: daysAgo(5), ende: daysAgo(-9), status: 'aktiv', created_at: daysAgo(6) };
  const sErpK = { id: uid(), projekt_id: pErp.id, name: 'ERP Kickoff', start: daysAgo(-3), ende: daysAgo(-17), status: 'geplant', created_at: daysAgo(3) };
  data.sprints = [sWeb23, sWeb24, sWeb25, sApp5, sErpK];

  // --- Kunden-IDs vorab (für Ticket-Verknüpfung) ---
  const kMust = uid(), kCafe = uid(), kNord = uid(), kAlp = uid(), kTech = uid(), kMeyer = uid();

  // --- Tickets ---
  const nrBy = {};
  function addTicket(o) {
    const pid = o.projekt_id;
    nrBy[pid] = (nrBy[pid] || 0) + 1;
    const created_at = daysAgo(o.createdDay ?? 20);
    const t = normalizeTicket({
      id: uid(), projekt_id: pid, nr: nrBy[pid], status: 'backlog',
      typ: o.typ, titel: o.titel, beschreibung: o.beschreibung || '', prioritaet: o.prioritaet || 'mittel',
      zustaendig: o.zustaendig || '', labels: o.labels || [], sprint_id: o.sprint_id || null,
      team_id: o.team_id || null, kategorie: o.kategorie || '', kunde_id: o.kunde_id || null,
      faellig: o.faellig || '', betrag: o.betrag ?? null, schaetzung_sek: o.schaetzung_sek ?? null,
      wiederkehr: o.wiederkehr || '', checkliste: o.checkliste || [], anhaenge: o.anhaenge || [],
      created_at, updated_at: created_at, reihenfolge: nrBy[pid],
    });
    let von = 'backlog';
    for (const s of (o.chain || [])) {
      const at = daysAgo(s.day);
      data.transitions.push({ id: uid(), ticket_id: t.id, feld: 'status', von, nach: s.status, at, by: MOVER });
      if (s.status === STATUS_START && t.started_at == null) t.started_at = at;
      if (s.status === STATUS_DONE) t.completed_at = at; else if (von === STATUS_DONE) t.completed_at = null;
      t.status = s.status; t.updated_at = at; von = s.status;
    }
    data.tickets.push(t);
    return t;
  }
  const ck = (...items) => items.map(x => ({ id: uid(), text: x[0], erledigt: !!x[1] }));
  const wl = (tid, h, dayN, kommentar) => data.worklogs.push({ id: uid(), ticket_id: tid, sekunden: Math.round(h * 3600), started_at: day(dayN), kommentar, by: MOVER, created_at: daysAgo(dayN) });
  const km = (tid, text, dayN, by) => data.kommentare.push({ id: uid(), ticket_id: tid, text, by: by || MOVER, created_at: daysAgo(dayN) });
  // Datei-Anhang (kleine, echte Inhalte als data-URL) — damit das Anhang-Feature im Demo sichtbar/ladbar ist.
  const b64 = s => (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64'));
  const anh = (name, type, text, dayN) => ({ id: uid(), name, type, size: text.length, data: `data:${type};base64,${b64(text)}`, at: daysAgo(dayN) });

  // WEB · Sprint 24 (aktiv)
  const tWarenkorb = addTicket({ projekt_id: pWeb.id, typ: 'bug', titel: 'Warenkorb verliert Artikel', prioritaet: 'hoch', zustaendig: 'S. Wagner', labels: ['shop', 'kritisch'], sprint_id: sWeb24.id, team_id: tTech.id, kategorie: 'Datenbank', kunde_id: kMust, faellig: day(1), betrag: 2400, schaetzung_sek: 8 * 3600, createdDay: 12, checkliste: ck(['Reproduziert', true], ['Ursache (Session-Cache)', true], ['Fix + Test', false]), anhaenge: [anh('Fehler-Log.csv', 'text/csv', 'Bestellnr,Artikel,Ursache\n10231,Schuhe,Session-Cache\n10244,Hose,Timeout\n', 8), anh('Stacktrace.txt', 'text/plain', 'NullPointerException at CartService.merge()\n  at line 142\n', 6)], chain: [{ status: 'todo', day: 10 }, { status: 'in_arbeit', day: 6 }, { status: 'review', day: 1 }] });
  const tLogin = addTicket({ projekt_id: pWeb.id, typ: 'aufgabe', titel: 'Login mit 2FA', prioritaet: 'hoch', zustaendig: 'T. Klein', labels: ['auth', 'security'], sprint_id: sWeb24.id, team_id: tTech.id, kategorie: '', schaetzung_sek: 10 * 3600, createdDay: 11, chain: [{ status: 'todo', day: 9 }, { status: 'in_arbeit', day: 5 }] });
  const tMobile = addTicket({ projekt_id: pWeb.id, typ: 'bug', titel: 'Mobile-Menü klemmt', prioritaet: 'mittel', zustaendig: 'R. Yilmaz', labels: ['frontend', 'mobile'], sprint_id: sWeb24.id, team_id: tTech.id, kategorie: 'Frontend', faellig: day(2), createdDay: 9, chain: [{ status: 'todo', day: 7 }, { status: 'in_arbeit', day: 3 }] });
  addTicket({ projekt_id: pWeb.id, typ: 'story', titel: 'Newsletter Double-Opt-in', prioritaet: 'niedrig', zustaendig: 'M. Schmidt', labels: ['marketing'], sprint_id: sWeb24.id, team_id: tCS.id, kategorie: 'Sonstiges', createdDay: 8, chain: [{ status: 'todo', day: 6 }] });
  const tBild = addTicket({ projekt_id: pWeb.id, typ: 'aufgabe', titel: 'Bildkomprimierung (WebP)', prioritaet: 'mittel', zustaendig: 'S. Wagner', labels: ['performance'], sprint_id: sWeb24.id, team_id: tTech.id, kategorie: 'API', createdDay: 7, chain: [{ status: 'todo', day: 5 }] });
  // WEB · Sprint 23 (abgeschlossen)
  const tCheckout = addTicket({ projekt_id: pWeb.id, typ: 'bug', titel: 'Checkout-Fehler auf iOS', prioritaet: 'hoch', zustaendig: 'T. Klein', labels: ['shop', 'ios'], sprint_id: sWeb23.id, team_id: tTech.id, kategorie: 'Frontend', createdDay: 27, chain: [{ status: 'todo', day: 26 }, { status: 'in_arbeit', day: 24 }, { status: 'review', day: 20 }, { status: 'erledigt', day: 18 }] });
  const tCookie = addTicket({ projekt_id: pWeb.id, typ: 'aufgabe', titel: 'Cookie-Banner (DSGVO)', prioritaet: 'mittel', zustaendig: 'A. Berger', labels: ['legal'], sprint_id: sWeb23.id, team_id: tCS.id, kategorie: 'Vertrag', createdDay: 26, chain: [{ status: 'todo', day: 25 }, { status: 'in_arbeit', day: 23 }, { status: 'erledigt', day: 16 }] });
  // WEB · Backlog
  addTicket({ projekt_id: pWeb.id, typ: 'story', titel: 'Dark Mode', prioritaet: 'niedrig', labels: ['frontend'], createdDay: 15 });
  addTicket({ projekt_id: pWeb.id, typ: 'aufgabe', titel: 'SEO-Grundoptimierung', prioritaet: 'niedrig', zustaendig: 'M. Schmidt', createdDay: 14 });

  // APP · App Sprint 5 (aktiv)
  const tPush = addTicket({ projekt_id: pApp.id, typ: 'bug', titel: 'Push-Benachrichtigungen kommen nicht an', prioritaet: 'hoch', zustaendig: 'R. Yilmaz', labels: ['mobile'], sprint_id: sApp5.id, team_id: tTech.id, kategorie: 'Netzwerk', kunde_id: kNord, faellig: day(0), betrag: 1800, schaetzung_sek: 6 * 3600, createdDay: 6, chain: [{ status: 'todo', day: 5 }, { status: 'in_arbeit', day: 2 }] });
  const tCrash = addTicket({ projekt_id: pApp.id, typ: 'bug', titel: 'Crash beim Login (Android 14)', prioritaet: 'hoch', zustaendig: 'S. Wagner', labels: ['mobile', 'kritisch'], sprint_id: sApp5.id, team_id: tTech.id, kategorie: '', createdDay: 5, chain: [{ status: 'todo', day: 4 }, { status: 'blockiert', day: 1 }] });
  addTicket({ projekt_id: pApp.id, typ: 'aufgabe', titel: 'Onboarding-Screens', prioritaet: 'mittel', zustaendig: 'M. Schmidt', sprint_id: sApp5.id, team_id: tCS.id, kategorie: 'Onboarding', kunde_id: kAlp, createdDay: 5, checkliste: ck(['Texte final', true], ['Illustrationen', false], ['Übersetzungen', false]), chain: [{ status: 'todo', day: 3 }] });
  addTicket({ projekt_id: pApp.id, typ: 'story', titel: 'Offline-Modus', prioritaet: 'mittel', zustaendig: 'T. Klein', sprint_id: sApp5.id, team_id: tTech.id, kategorie: 'API', schaetzung_sek: 16 * 3600, createdDay: 4, chain: [{ status: 'todo', day: 2 }] });
  // APP · Backlog
  addTicket({ projekt_id: pApp.id, typ: 'aufgabe', titel: 'App-Store-Screenshots', prioritaet: 'niedrig', zustaendig: 'J. Brandt', team_id: tVer.id, kategorie: 'Demo', createdDay: 10 });

  // ERP · ERP Kickoff (geplant)
  const tSap = addTicket({ projekt_id: pErp.id, typ: 'aufgabe', titel: 'SAP-Schnittstelle spezifizieren', prioritaet: 'hoch', zustaendig: 'A. Berger', labels: ['integration'], sprint_id: sErpK.id, team_id: tTech.id, kategorie: 'API', kunde_id: kMust, faellig: day(-5), betrag: 9500, createdDay: 6, anhaenge: [anh('SAP-Anforderungen.csv', 'text/csv', 'Modul;Prioritaet\nFI;Hoch\nMM;Mittel\nSD;Niedrig\n', 4)], chain: [{ status: 'todo', day: 3 }] });
  addTicket({ projekt_id: pErp.id, typ: 'aufgabe', titel: 'Datenmodell abstimmen', prioritaet: 'mittel', zustaendig: 'S. Wagner', sprint_id: sErpK.id, team_id: tTech.id, kategorie: 'Datenbank', kunde_id: kMust, createdDay: 5 });
  addTicket({ projekt_id: pErp.id, typ: 'story', titel: 'Rollen & Rechte', prioritaet: 'mittel', createdDay: 8 });

  // Übergreifend: Vertrieb / CS / Wartung
  addTicket({ projekt_id: pWeb.id, typ: 'aufgabe', titel: 'Angebot Alpenhof erstellen', prioritaet: 'hoch', zustaendig: 'J. Brandt', team_id: tVer.id, kategorie: 'Angebote', kunde_id: kAlp, faellig: day(1), betrag: 4500, createdDay: 4, chain: [{ status: 'todo', day: 3 }] });
  addTicket({ projekt_id: pWeb.id, typ: 'aufgabe', titel: 'Schulung Café-Team', prioritaet: 'mittel', zustaendig: 'L. Hofer', team_id: tCS.id, kategorie: 'Schulung', kunde_id: kCafe, faellig: day(-3), createdDay: 5, chain: [{ status: 'todo', day: 4 }] });
  const tWart = addTicket({ projekt_id: pErp.id, typ: 'aufgabe', titel: 'Monatliche Server-Wartung', prioritaet: 'mittel', zustaendig: 'T. Klein', team_id: tTech.id, kategorie: 'VPS', wiederkehr: 'monatlich', faellig: day(-6), createdDay: 30, checkliste: ck(['Backups prüfen', false], ['Updates einspielen', false], ['Monitoring sichten', false]) });
  const tVpn = addTicket({ projekt_id: pApp.id, typ: 'bug', titel: 'VPN-Verbindung instabil', prioritaet: 'hoch', zustaendig: 'R. Yilmaz', team_id: tTech.id, kategorie: 'Netzwerk', kunde_id: kTech, createdDay: 9, chain: [{ status: 'todo', day: 8 }, { status: 'in_arbeit', day: 5 }, { status: 'blockiert', day: 2 }] });
  addTicket({ projekt_id: pErp.id, typ: 'aufgabe', titel: 'Rechnung Nordsee Q2', prioritaet: 'mittel', zustaendig: 'A. Berger', team_id: tCS.id, kategorie: 'Vertrag', kunde_id: kNord, createdDay: 22, chain: [{ status: 'todo', day: 20 }, { status: 'in_arbeit', day: 18 }, { status: 'erledigt', day: 15 }] });

  // Abhängigkeiten (Blocker)
  tCrash.blockiert_von = [tPush.id];   // Crash hängt am Push-Fix
  tBild.blockiert_von = [tLogin.id];

  // Worklogs (gebuchte Zeit für Reports)
  wl(tWarenkorb.id, 3, 6, 'Reproduziert + Ursache eingegrenzt'); wl(tWarenkorb.id, 2, 1, 'Fix begonnen');
  wl(tLogin.id, 2, 5, 'Auth-Flow aufgesetzt'); wl(tLogin.id, 1.5, 2, 'TOTP integriert');
  wl(tCheckout.id, 4, 22, 'Debugging iOS'); wl(tCheckout.id, 2, 19, 'Fix + Regressionstest');
  wl(tCookie.id, 3, 20, 'Consent-Tool eingebaut');
  wl(tPush.id, 2.5, 2, 'APNs-Token-Handling geprüft');
  wl(tWart.id, 1, 30, 'Letzte Wartung dokumentiert');

  // Kommentare
  km(tWarenkorb.id, 'Tritt nur bei Gast-Checkout auf. **Session-Cache** verdächtig.', 5, 'S. Wagner');
  km(tWarenkorb.id, 'Mit Kunde Mustermann Rücksprache gehalten – hohe Prio.', 2, 'A. Berger');
  km(tLogin.id, 'TOTP via `otplib`. Recovery-Codes folgen.', 4, 'T. Klein');
  km(tPush.id, 'Firebase-Konfig vom Kunden steht noch aus.', 1, 'R. Yilmaz');
  km(tCrash.id, 'Wartet auf Push-Fix (Blocker).', 1, 'S. Wagner');

  // --- Kunden ---
  const qa = (frage, antwort) => ({ frage, antwort });
  data.kunden = [
    { id: kMust, nr: '1', kunde: 'Mustermann Logistik GmbH', verantwortlich: 'A. Berger', status: 'umsetzung', ampel: 'gelb',
      ap: 'Frau Schulz', kanal: '+49 30 23125 560', letzter: day(10), naechster: day(3), sw: 'einrichtung', importer: 'arbeit',
      bpmn: 'fertig', lagerort: '\\\\srv01\\daten\\mlog', prio: 'hoch', erp: 'SAP', land: 'DE',
      notizen: 'Rollout Lagersystem + ERP-Anbindung. Wichtigster Kunde.', userstory: 'US-204 Wareneingang automatisieren',
      gespraeche: [
        { id: uid(), datum: day(10), kanal: 'telefon', text: 'Kick-off Lagersystem-Anbindung.' },
        { id: uid(), datum: day(3), kanal: 'teams', text: 'Status: Import-Konfiguration zu 70 % fertig.' },
        { id: uid(), datum: day(1), kanal: 'email', text: 'Offene Punkte vor Go-Live.', qa: [qa('Wann Testdaten?', 'Bis Freitag'), qa('Wer macht Abnahme?', '')] },
      ],
      todos: [{ id: uid(), text: 'Mapping-Dokument einholen', erledigt: true, faellig: day(4) }, { id: uid(), text: 'Chargen-Logik umsetzen', erledigt: false, faellig: day(-2) }] },
    { id: kCafe, nr: '2', kunde: 'Café Sonnenschein', verantwortlich: 'M. Schmidt', status: 'onboarding', ampel: 'gruen',
      ap: 'Tom Klein', kanal: 'tom@sonnenschein.example', letzter: day(5), naechster: day(0), sw: 'nicht', importer: 'offen',
      bpmn: 'offen', lagerort: '', prio: 'mittel', erp: 'Lexware', land: 'AT', notizen: 'Reservierungstool gewünscht.', userstory: '',
      gespraeche: [{ id: uid(), datum: day(5), kanal: 'email', text: 'Anforderungsanalyse Reservierungstool.' }],
      todos: [{ id: uid(), text: 'Onboarding-Workshop terminieren', erledigt: false, faellig: day(0) }] },
    { id: kNord, nr: '3', kunde: 'Nordsee Reederei AG', verantwortlich: 'A. Berger', status: 'live', ampel: 'gruen',
      ap: 'Herr Petersen', kanal: '+49 40 66969 877', letzter: day(20), naechster: day(-6), sw: 'live', importer: 'fertig',
      bpmn: 'fertig', lagerort: '\\\\nas\\nordsee', prio: 'mittel', erp: 'MS Dynamics', land: 'DE',
      notizen: 'Live seit Q1. Wartungsvertrag aktiv.', userstory: 'US-310 Frachtpapiere',
      gespraeche: [{ id: uid(), datum: day(20), kanal: 'vor-ort', text: 'Quartals-Review, sehr zufrieden.' }],
      todos: [{ id: uid(), text: 'Wartungsbericht senden', erledigt: false, faellig: day(-6) }] },
    { id: kAlp, nr: '4', kunde: 'Alpenhof Hotels GmbH', verantwortlich: 'L. Hofer', status: 'umsetzung', ampel: 'gelb',
      ap: 'Frau Gruber', kanal: 'gruber@alpenhof.example', letzter: day(4), naechster: day(-2), sw: 'einrichtung', importer: 'arbeit',
      bpmn: 'in-arbeit', lagerort: '', prio: 'hoch', erp: 'protel', land: 'AT', notizen: 'App-Onboarding + Angebot offen.', userstory: 'US-141 Gäste-App',
      gespraeche: [{ id: uid(), datum: day(4), kanal: 'teams', text: 'App-Screens abgestimmt; Angebot angefragt.' }],
      todos: [{ id: uid(), text: 'Angebot finalisieren', erledigt: false, faellig: day(1) }] },
    { id: kTech, nr: '5', kunde: 'TechParts24 GmbH', verantwortlich: 'R. Yilmaz', status: 'onhold', ampel: 'rot',
      ap: 'Herr Vogel', kanal: '+49 89 99998 566', letzter: day(40), naechster: '', sw: 'einrichtung', importer: 'offen',
      bpmn: 'offen', lagerort: '', prio: 'niedrig', erp: 'Sage', land: 'DE', notizen: 'Pausiert bis Budgetfreigabe Q3.', userstory: '',
      gespraeche: [{ id: uid(), datum: day(40), kanal: 'telefon', text: 'Projekt vorerst on hold (Budget).' }],
      todos: [{ id: uid(), text: 'Im Juli nachfassen', erledigt: false, faellig: day(-20) }] },
    { id: kMeyer, nr: '6', kunde: 'Dr. Meyer Praxis', verantwortlich: 'M. Schmidt', status: 'test', ampel: 'gruen',
      ap: 'Dr. Meyer', kanal: 'praxis@meyer.example', letzter: day(1), naechster: day(-9), sw: 'einrichtung', importer: 'arbeit',
      bpmn: 'fertig', lagerort: '', prio: 'mittel', erp: 'keins', land: 'DE', notizen: 'Testphase Terminbuchung.', userstory: 'US-077 Online-Termine',
      gespraeche: [{ id: uid(), datum: day(1), kanal: 'email', text: 'Testzugang bereitgestellt.' }],
      todos: [{ id: uid(), text: 'Feedback Testphase einholen', erledigt: false, faellig: day(-9) }] },
  ];

  // --- Vorlagen ---
  data.vorlagen = [
    { id: uid(), name: 'Standard-Bug', vorlage: { typ: 'bug', prioritaet: 'hoch', team_id: tTech.id, kategorie: '', labels: ['bug'], beschreibung: 'Schritte zur Reproduktion:\n1.\n2.\n\nErwartet:\nTatsächlich:', checkliste: [{ text: 'Reproduziert' }, { text: 'Ursache gefunden' }, { text: 'Fix + Test' }] }, created_at: daysAgo(60) },
    { id: uid(), name: 'Kunden-Onboarding', vorlage: { typ: 'aufgabe', prioritaet: 'mittel', team_id: tCS.id, kategorie: 'Onboarding', labels: ['onboarding'], beschreibung: 'Onboarding-Schritte für Neukunden.', checkliste: [{ text: 'Kick-off-Termin' }, { text: 'Zugänge anlegen' }, { text: 'Schulung planen' }, { text: 'Go-Live-Check' }] }, created_at: daysAgo(60) },
  ];

  return data;
}

seedDemoIfFirstStart();
ensureKundeIds();   // Alt-/Importdaten ohne Eintrags-id einmalig migrieren

// --- Kunden (integriertes Kunden-Modul, M6) ----------------------------------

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
// das vollständige Objekt, sonst gehen Listen-Felder verloren — Lesson save-vollstaendiges-objekt.)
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

// --- Personen / Team (Vorstufe zu echten Accounts in Phase 2) ----------------
// Bewusst schlank: Name (Pflicht) + optionale E-Mail + aktiv-Flag. In Phase 2
// (PocketBase Auth) werden daraus echte Account-Nutzer; die Ticket-Zuweisung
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

// --- Teams / Gruppen (Routing + Bereiche für Feintriage, C) -------------------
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

// --- Ticket-Vorlagen (F.2) ---------------------------------------------------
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
  //   (M6.4) übernimmt nur die Kunden und lässt Tickets/Sprints/… unangetastet.
  const data = read();
  for (const key of Object.keys(EMPTY())) {
    if (Array.isArray(incoming[key])) data[key] = incoming[key];
  }
  // Kaputte/primitive Elemente (null, Strings …) aus einem Fremd-Backup wegfiltern,
  // sonst stirbt der GESAMTE Import an einem einzigen Element (Audit-Befund C3).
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
  // und die Sortierung wird NaN (Audit-Befund M4).
  for (const t of data.tickets) {
    if (t.nr == null || t.nr === '') t.nr = nextNr(data.tickets, t.projekt_id ?? null);
  }
  write(data);
}
