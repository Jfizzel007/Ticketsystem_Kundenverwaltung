// Integriertes Kunden-Modul (aus der Kundenverwaltung portiert). Eigenes Modul →
// Helfer (esc/fmtD/toast/pill) sind modul-gescopt, kollidieren NICHT mit app.js.
// DOM-IDs sind k-präfixiert (kstats/ksearch/kfStatus/kcards …), weil die Ticket-App
// dieselben Namen (cards/search/fStatus/ov …) belegt. Kennt nur die Store-Fassade.
// M6.2: Übersicht (Karten/KPIs/Filter/Sort/Kundenmodus) + Modal (CRUD) + Detailseite
// (Stammdaten/inline-Edit, Gesprächsverlauf inkl. Q&A, To-dos).

import * as store from './store/index.js';
import { STATUS, SW, PROG, PRIO, KANAL, AMPEL, DEFAULTS, COLS, FIELDS, find } from './kundeschema.js';
import { STATUS as TICKET_STATUS } from './schema.js';
import { ticketKey } from './ticketfilter.js';

const $ = id => document.getElementById(id);

function esc(s) {
  return (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtD(d) {
  if (!d) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return esc(d);
  const [y, m, dd] = d.split('-');
  return `${dd}.${m}.${y.slice(2)}`;
}
// Gültiges ISO-Datum (YYYY-MM-DD)? Termin-Kacheln zerlegen das Datum per split('-');
// ein krummer Import-Wert ergäbe sonst „undefined"-Kacheln (Audit-Befund).
const isISO = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
// Timeline-Datum: nimmt Datum-Teil aus ISO-Datum oder -Zeitstempel.
const tlDate = at => fmtD(String(at || '').slice(0, 10));

// Vereint Ereignisse rund um einen Kunden chronologisch (neueste zuerst, max. 60):
// angelegte Tickets, Statuswechsel (Transition-Log), Kommentare, Gespräche. (F.1, USP)
function buildKundeTimeline(k, myTickets) {
  const ref = {}; const ids = new Set();
  myTickets.forEach(tk => { ref[tk.id] = ticketKey(tk, projMapK); ids.add(tk.id); });
  const ev = [];
  const cut = s => { s = String(s || ''); return s.length > 80 ? s.slice(0, 80) + '…' : s; };
  myTickets.forEach(tk => ev.push({ at: tk.created_at || '', icon: '🆕',
    html: `Ticket <span class="cv mono">${esc(ref[tk.id])}</span> angelegt: ${esc(tk.titel || '—')}` }));
  allTransitions.filter(tr => ids.has(tr.ticket_id)).forEach(tr => {
    const von = find(TICKET_STATUS, tr.von), nach = find(TICKET_STATUS, tr.nach);
    ev.push({ at: tr.at || '', icon: '🔄', html: `<span class="cv mono">${esc(ref[tr.ticket_id])}</span>: ${esc(von.label)} → ${esc(nach.label)}` });
  });
  allKommentare.filter(c => ids.has(c.ticket_id)).forEach(c =>
    ev.push({ at: c.created_at || '', icon: '💬', html: `Kommentar zu <span class="cv mono">${esc(ref[c.ticket_id])}</span>: ${esc(cut(c.text))}` }));
  (k.gespraeche || []).forEach(g => {
    const ch = KANAL.find(x => x.id === g.kanal);
    ev.push({ at: g.datum || '', icon: ch ? ch.icon : '📝', html: `Gespräch${ch ? ' (' + esc(ch.label) + ')' : ''}: ${esc(cut(g.text))}` });
  });
  return ev.filter(e => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60);
}
// Heute in LOKALER Zeit (kein UTC-Tagesversatz bei Termin-Markierung).
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function toast(m) {
  const t = $('toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2200);
}

let kunden = [];
let privacy = false;          // Kundenmodus: Karten unkenntlich (Blur + Platzhalter)
let revealedId = null;        // im Kundenmodus aktuell aufgedeckte Karte (immer nur EINE)
let sortKey = 'nr', sortDir = 1;
// Detail-Seite (#view-kunde) — State:
let currentKundeId = null;    // gesetzt, wenn die Kunden-Detailseite offen ist
let selKanal = 'telefon';     // gewählter Kanal in der Gesprächs-Eingabe
let editGespraechId = null;   // gerade bearbeiteter Gesprächseintrag (id)
let editTodoId = null;        // gerade bearbeitetes To-do (id)
let gMode = 'notiz';          // Gesprächs-Eingabemodus: 'notiz' | 'qa'
let qaOpenId = null;          // aufgeklappter Q&A-Eintrag (id)
let heuteFragenOpen = new Set();  // im Heute-Cockpit aufgeklappte Fragen-Gruppen (Kunden-ids)
let detailReturn = 'kunden';      // Ursprungs-View der offenen Detailseite (für „Zurück")
let allTickets = [];              // alle Tickets (für „Verknüpfte Tickets" je Kunde)
let allTransitions = [];          // status_transition-Log (für Kunden-Timeline, F.1)
let allKommentare = [];           // Kommentare (für Kunden-Timeline, F.1)
let projMapK = {};                // projekt_id -> Projekt (für ticketKey)
let ticketOpener = null;          // von app.js registriert: öffnet ein Ticket-Detail
let ticketCreator = null;         // von app.js registriert: legt ein Ticket für einen Kunden an

// app.js reicht hierüber sein openDetail durch (vermeidet zirkulären Import).
export function setTicketOpener(fn) { ticketOpener = fn; }
export function setTicketCreator(fn) { ticketCreator = fn; }

// Customer-Success-Zugriff (von app.js gesetzt, basierend auf „angemeldet als" + Team-Flag).
// true = darf Kundennotizen/-details sehen. Steuert: Notizen-Spalte der Übersicht + Detailseite.
let kundenZugriff = true;
export function setKundenZugriff(b) { kundenZugriff = !!b; }

// Name des „angemeldeten" Nutzers — Heute/Termine zeigen nur die EIGENEN Kunden
// (k.verantwortlich === meinName). Leer = kein Filter (Fallback).
let meinName = '';
export function setCurrentUserName(n) { meinName = (n || '').trim(); }
const meineKunden = () => meinName ? kunden.filter(k => (k.verantwortlich || '').trim() === meinName) : kunden;

// Undo-Runner (von app.js gesetzt): führt eine destruktive Aktion mit Rückgängig-Toast aus.
let undoRunner = null;
export function setUndoRunner(fn) { undoRunner = fn; }

// Kunde von außen öffnen (Command-Palette, Deep-Link) — per id ODER Kundennummer.
export async function openKundeExtern(idOrNr) {
  try {
    await loadKunden();
    const k = kunden.find(x => x.id === idOrNr || String(x.nr) === String(idOrNr));
    if (k) openKundeSeite(k.id);
  } catch (e) { console.error(e); }
}

function pill(arr, id) {
  const o = find(arr, id);
  return `<span class="pill" style="background:${o.soft};color:${o.color}"><span class="pd" style="background:${o.color}"></span>${esc(o.label)}</span>`;
}
function prioPill(id) {
  const o = PRIO[id] || PRIO.mittel;
  return `<span class="pill" style="background:${o.soft};color:${o.color}">${esc(o.label)}</span>`;
}

// --- Kunden-Ampel (Aktiv/Risiko/Kritisch) ------------------------------------
let ampelFilter = '';   // aktiver Ampel-Filter ('' = alle), geteilt von Karten- + Tabellen-View
const ampelOf = id => AMPEL.find(a => a.id === id) || null;
const ampelRank = id => ({ rot: 0, gelb: 1, gruen: 2 }[id] ?? 3);   // Sortierung: Kritisch zuerst
function ampelDot(id) {
  const a = ampelOf(id);
  return a ? `<span class="ampeldot" style="background:${a.color}" title="${esc(a.label)}"></span>` : '';
}
// Klickbare Zähl-Leiste (wie Screenshot): pro Ampelfarbe Anzahl; Klick filtert beide Kunden-Ansichten.
// Rendert in ALLE .js-kampel (Karten-View + Tabellen-View), Filterzustand ist gemeinsam.
function renderAmpelLeiste() {
  const hosts = document.querySelectorAll('.js-kampel');
  if (!hosts.length) return;
  const html = AMPEL.map(a => {
    const n = kunden.filter(k => k.ampel === a.id).length;
    return `<button type="button" class="kampel-row${ampelFilter === a.id ? ' active' : ''}" data-ampel="${esc(a.id)}">
      <span class="kampel-dot" style="background:${a.color}"></span><span class="kampel-label">${esc(a.label)}</span><span class="kampel-n">${n}</span></button>`;
  }).join('');
  hosts.forEach(host => {
    host.innerHTML = html;
    host.querySelectorAll('.kampel-row').forEach(b => b.onclick = () => {
      ampelFilter = (ampelFilter === b.dataset.ampel) ? '' : b.dataset.ampel;
      renderCards();
      renderKundenliste();
    });
  });
}

function renderStats() {
  const t = today();
  const s = [
    ['Gesamt',         kunden.length,                                                                      'var(--accent)'],
    ['Neu',            kunden.filter(x => x.status === 'neu').length,                                       find(STATUS, 'neu').color],
    ['In Arbeit',      kunden.filter(x => ['onboarding', 'umsetzung', 'test'].includes(x.status)).length,  find(STATUS, 'umsetzung').color],
    ['Live/fertig',    kunden.filter(x => x.status === 'live').length,                                      find(STATUS, 'live').color],
    ['On Hold',        kunden.filter(x => x.status === 'onhold').length,                                    find(STATUS, 'onhold').color],
    ['Offene Termine', kunden.filter(x => x.naechster && x.naechster >= t).length,                         'var(--blue)'],
  ];
  $('kstats').innerHTML = s.map(([l, n, c]) =>
    `<div class="stat" style="--stat-accent:${c}"><div class="n">${n}</div><div class="l">${esc(l)}</div></div>`).join('');
}

function refreshFilters() {
  const vers = [...new Set(kunden.map(k => k.verantwortlich).filter(Boolean))].sort();
  const lands = [...new Set(kunden.map(k => k.land).filter(Boolean))].sort();
  const fv = $('kfVer'), fl = $('kfLand');
  const keepV = fv.value, keepL = fl.value;
  fv.innerHTML = '<option value="">Alle Verantwortlichen</option>' + vers.map(v => `<option>${esc(v)}</option>`).join('');
  fl.innerHTML = '<option value="">Alle Länder</option>' + lands.map(v => `<option>${esc(v)}</option>`).join('');
  fv.value = keepV; fl.value = keepL;
}

const statusRank = s => { const i = STATUS.findIndex(x => x.id === s); return i < 0 ? 99 : i; };
function sortRows(rows) {
  return rows.sort((a, b) => {
    let r;
    if (sortKey === 'nr') r = (parseInt(a.nr) || 0) - (parseInt(b.nr) || 0);
    else if (sortKey === 'prio') r = (PRIO[a.prio]?.rank ?? 9) - (PRIO[b.prio]?.rank ?? 9);
    else if (sortKey === 'status') r = statusRank(a.status) - statusRank(b.status);
    else if (sortKey === 'naechster') {
      const x = a.naechster || '', y = b.naechster || '';
      if (x && y) r = x.localeCompare(y);
      else if (!x && !y) r = 0;
      else return x ? -1 : 1;
    } else r = String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? ''), 'de');
    return r * sortDir;
  });
}

function searchHay(k) {
  const parts = FIELDS.map(f => k[f]).filter(v => typeof v === 'string');
  (k.gespraeche || []).forEach(g => {
    parts.push(g.text, g.datum);
    (g.qa || []).forEach(p => parts.push(p.frage, p.antwort));
  });
  (k.todos || []).forEach(t => parts.push(t.text));
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function renderCards() {
  refreshFilters();
  renderAmpelLeiste();
  const q = $('ksearch').value.trim().toLowerCase();
  const fs = $('kfStatus').value, fv = $('kfVer').value, fl = $('kfLand').value;
  const rows = kunden.filter(k => {
    if (fs && k.status !== fs) return false;
    if (fv && k.verantwortlich !== fv) return false;
    if (fl && k.land !== fl) return false;
    if (ampelFilter && k.ampel !== ampelFilter) return false;
    if (!q) return true;
    return searchHay(k).includes(q);
  });
  sortRows(rows);

  const el = $('kcards');
  if (!rows.length) {
    const leer = !kunden.length;
    el.innerHTML = `<div class="empty"><div class="big">${leer ? 'Noch keine Kunden' : 'Keine Treffer'}</div><div>${leer ? 'Lege deinen ersten Kunden an.' : 'Filter anpassen.'}</div></div>`;
    return;
  }
  const t = today();
  el.innerHTML = rows.map((k, idx) => {
    const over = k.naechster && k.naechster < t && k.status !== 'live';
    const masked = privacy && k.id !== revealedId;
    const revealed = privacy && k.id === revealedId;
    const name = masked ? `Kunde #${esc(k.nr || (idx + 1))}` : (esc(k.kunde) || '—');
    const sub = [k.ap, k.land, k.erp].filter(Boolean).map(esc).join(' · ') || '—';
    return `<div class="card ${masked ? 'blur' : ''} ${revealed ? 'revealed' : ''}" data-id="${esc(k.id)}">
      ${revealed ? '<button class="cardhide" type="button" title="Wieder verbergen">✕</button>' : ''}
      <div class="crow1">${pill(STATUS, k.status)}${prioPill(k.prio)}${ampelDot(k.ampel)}</div>
      <h3 class="cname">${name}</h3>
      <div class="csub">${sub}</div>
      <div class="cfacts">
        <div><div class="cl">Verantwortlich</div><div class="cv">${esc(k.verantwortlich) || '–'}</div></div>
        <div><div class="cl">Software</div><div class="cv">${pill(SW, k.sw)}</div></div>
        <div class="cfull"><div class="cl">Nächster Termin</div><div class="cv mono ${over ? 'over' : ''}">${over ? '⚠ ' : ''}${fmtD(k.naechster) || '–'}</div></div>
      </div>
    </div>`;
  }).join('');

  el.querySelectorAll('.card').forEach(c => c.onclick = () => {
    const id = c.dataset.id;
    if (!privacy) { openKundeSeite(id); return; }
    if (revealedId === id) {
      openKundeSeite(id);
    } else if (revealedId) {
      toast('Erst die aufgedeckte Karte mit ✕ verbergen');
    } else {
      revealedId = id;
      renderCards();
      toast('Aufgedeckt — erneut klicken zum Öffnen');
    }
  });
  el.querySelectorAll('.card .cardhide').forEach(b => b.onclick = e => {
    e.stopPropagation();
    revealedId = null;
    renderCards();
  });
}

// --- Kundenübersicht (eigener Reiter: Tabelle aller Kunden) -------------------
// Spalten der Kundentabelle: alle Stammdaten, zusätzlich die Ampel.
let sortKeyL = 'nr', sortDirL = 1;
const KL_COLS = [
  { k: 'nr',             l: 'Nr',                  cls: 'mono' },
  { k: 'kunde',          l: 'Kunde',               cls: 'kl-name' },
  { k: 'ampel',          l: 'Ampel' },
  { k: 'verantwortlich', l: 'Verantwortlicher' },
  { k: 'status',         l: 'Status' },
  { k: 'ap',             l: 'Ap beim Kunden' },
  { k: 'kanal',          l: 'Kanal' },
  { k: 'letzter',        l: 'Letzter Kontakt',     cls: 'mono' },
  { k: 'naechster',      l: 'Nächster Termin',     cls: 'mono' },
  { k: 'sw',             l: 'Status Software-Instanz' },
  { k: 'importer',       l: 'Importer' },
  { k: 'bpmn',           l: 'BPMN erstellt' },
  { k: 'lagerort',       l: 'Lagerort Daten',      cls: 'kl-trunc' },
  { k: 'notizenprio',    l: 'Notizen/Prio',        cls: 'kl-trunc' },
  { k: 'erp',            l: 'ERP' },
  { k: 'land',           l: 'Land' },
  { k: 'userstory',      l: 'UserStoryTask',       cls: 'kl-trunc' },
];
const setRank = (arr, id) => { const i = arr.findIndex(x => x.id === id); return i < 0 ? 99 : i; };

// Eine Zelle rendern (Pills/Datum/Prio + Spezialfälle Ampel & kombinierte Notizen/Prio-Spalte).
function klCell(k, key) {
  if (key === 'ampel') { const a = ampelOf(k.ampel); return a ? `${ampelDot(k.ampel)}${esc(a.label)}` : dash; }
  if (key === 'notizenprio') {
    const n = (k.notizen || '').trim();
    return prioPill(k.prio) + (n ? ` <span class="kl-sub">${esc(n)}</span>` : '');
  }
  const c = COLS.find(x => x.k === key);
  const v = k[key];
  if (c && c.pill) return pill(c.pill, v);
  if (c && c.date) return v ? fmtD(v) : dash;
  return esc(v) || dash;
}

function klSortCompare(a, b) {
  const key = sortKeyL; let r;
  if (key === 'nr') r = (parseInt(a.nr) || 0) - (parseInt(b.nr) || 0);
  else if (key === 'ampel') r = ampelRank(a.ampel) - ampelRank(b.ampel);
  else if (key === 'status') r = setRank(STATUS, a.status) - setRank(STATUS, b.status);
  else if (key === 'sw') r = setRank(SW, a.sw) - setRank(SW, b.sw);
  else if (key === 'importer') r = setRank(PROG, a.importer) - setRank(PROG, b.importer);
  else if (key === 'bpmn') r = setRank(PROG, a.bpmn) - setRank(PROG, b.bpmn);
  else if (key === 'notizenprio') r = (PRIO[a.prio]?.rank ?? 9) - (PRIO[b.prio]?.rank ?? 9);
  else if (key === 'letzter' || key === 'naechster') {
    const x = a[key] || '', y = b[key] || '';
    if (x && y) r = x.localeCompare(y);
    else if (!x && !y) r = 0;
    else return x ? -1 : 1;   // leere Termine immer hinten (richtungsunabhängig)
  } else r = String(a[key] ?? '').localeCompare(String(b[key] ?? ''), 'de');
  return r * sortDirL;
}

function renderKundenliste() {
  const el = $('kliste');
  if (!el) return;   // Tabellen-View nicht im DOM → nichts tun (z. B. Aufruf aus Karten-View)
  renderAmpelLeiste();
  // Nicht-CS sehen die operative Tabelle OHNE die private Notizen/Prio-Spalte.
  const cols = kundenZugriff ? KL_COLS : KL_COLS.filter(c => c.k !== 'notizenprio');
  const sel = $('klStatus');
  if (sel && sel.options.length <= 1) {
    sel.innerHTML = '<option value="">Alle Status</option>' +
      STATUS.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
  }
  const q = ($('klSearch').value || '').trim().toLowerCase();
  const fs = sel ? sel.value : '';
  const rows = kunden.filter(k => {
    if (ampelFilter && k.ampel !== ampelFilter) return false;
    if (fs && k.status !== fs) return false;
    if (!q) return true;
    return searchHay(k).includes(q);
  });
  const t = today();
  rows.sort(klSortCompare);
  const thead = `<thead><tr>${cols.map(c =>
    `<th data-k="${c.k}" class="${sortKeyL === c.k ? 'sorted ' + (sortDirL > 0 ? 'asc' : 'desc') : ''}">${esc(c.l)}</th>`).join('')}</tr></thead>`;
  let tbody;
  if (!rows.length) {
    tbody = `<tbody><tr><td class="kl-empty" colspan="${cols.length}">${kunden.length ? 'Keine Treffer — Filter anpassen.' : 'Noch keine Kunden.'}</td></tr></tbody>`;
  } else {
    tbody = '<tbody>' + rows.map(k => {
      const over = k.naechster && k.naechster < t && k.status !== 'live';
      const masked = privacy && k.id !== revealedId;
      const tds = cols.map(c => {
        let cls = c.cls || '';
        let html;
        if (c.k === 'kunde') html = esc(k.kunde) || dash;
        else if (c.k === 'naechster') { html = (over ? '⚠ ' : '') + (k.naechster ? fmtD(k.naechster) : dash); if (over) cls += ' over'; }
        else html = klCell(k, c.k);
        return `<td class="${cls.trim()}" title="${c.k === 'kunde' ? esc(k.kunde) : ''}">${html}</td>`;
      }).join('');
      return `<tr data-id="${esc(k.id)}" class="${masked ? 'blur' : ''}">${tds}</tr>`;
    }).join('') + '</tbody>';
  }
  el.innerHTML = thead + tbody;
  el.querySelectorAll('th[data-k]').forEach(th => th.onclick = () => {
    const k = th.dataset.k;
    if (sortKeyL === k) sortDirL = -sortDirL; else { sortKeyL = k; sortDirL = 1; }
    renderKundenliste();
  });
  el.querySelectorAll('tbody tr[data-id]').forEach(tr => tr.onclick = () => {
    const id = tr.dataset.id;
    if (!kundenZugriff) { toast('Kundendetails sind nur für Customer Success sichtbar.'); return; }
    if (!privacy) { openKundeSeite(id); return; }
    if (revealedId === id) openKundeSeite(id);
    else if (revealedId) toast('Erst die aufgedeckte Zeile erneut antippen');
    else { revealedId = id; renderKundenliste(); toast('Aufgedeckt — erneut klicken zum Öffnen'); }
  });
}

export async function renderKundenuebersicht() {
  try {
    await loadKunden();
    renderKundenliste();
  } catch (e) {
    toast('Kunden konnten nicht geladen werden.');
    console.error(e);
  }
}

// --- Kunden-Modal (anlegen/bearbeiten/löschen) -------------------------------
// Karten-Klick öffnet die Detailseite; „Bearbeiten" dort öffnet dieses Modal.
const F = id => $('kf_' + id);

function fillSelect(el, arr, sel) {
  el.innerHTML = arr.map(o => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('');
  if (sel) el.value = sel;
}

function nextNr() {
  return kunden.reduce((m, k) => Math.max(m, parseInt(k.nr) || 0), 0) + 1;
}

function markInvalid(field) {
  const el = F(field);
  el.classList.add('invalid');
  el.addEventListener('input', () => el.classList.remove('invalid'), { once: true });
}

function openModal(id) {
  const k = id ? kunden.find(x => x.id === id) : null;
  $('kmTitle').textContent = k ? 'Kunde bearbeiten' : 'Neuer Kunde';
  F('id').value = k ? k.id : '';
  FIELDS.forEach(f => {
    const def = DEFAULTS[f] ?? '';
    F(f).value = k ? (k[f] ?? def) : (f === 'nr' ? nextNr() : def);
    F(f).classList.remove('invalid');
  });
  F('ampel').value = k ? (k.ampel || '') : '';   // Ampel separat (nicht in FIELDS)
  F('delete').style.visibility = k ? 'visible' : 'hidden';
  $('kov').classList.add('show');
  setTimeout(() => F('kunde').focus(), 50);
}

function closeModal() { $('kov').classList.remove('show'); }

async function saveModal() {
  const id = F('id').value;
  // Basis = bestehender Kunde (inkl. gespraeche/todos!) → Listen-Felder gehen nicht verloren.
  const o = id ? { ...(kunden.find(x => x.id === id) || { id }) } : {};
  FIELDS.forEach(f => { o[f] = F(f).value.trim ? F(f).value.trim() : F(f).value; });
  o.ampel = F('ampel').value;   // Ampel separat (nicht in FIELDS)
  if (!o.kunde) { markInvalid('kunde'); F('kunde').focus(); toast('Bitte einen Kundennamen angeben'); return; }
  if (o.letzter && o.naechster && o.naechster < o.letzter) {
    markInvalid('letzter'); markInvalid('naechster');
    toast('„Nächster Termin" darf nicht vor „Letzter Kontakt" liegen'); return;
  }
  const btn = $('kf_save'); btn.disabled = true;
  try {
    await store.saveKunde(o);
    closeModal();
    await refresh();   // aktive Ansicht (Übersicht ODER offene Detailseite) aktualisieren
    toast(id ? 'Gespeichert' : 'Kunde angelegt');
  } catch (e) { toast('Speichern fehlgeschlagen.'); console.error(e); }
  finally { btn.disabled = false; }
}

// Löschen — zweistufig (Doppelsicherung): Warnung bestätigen + Kundennamen exakt eintippen.
async function deleteModal() {
  const id = F('id').value;
  const k = kunden.find(x => x.id === id);
  const name = (k && k.kunde) ? k.kunde : '';
  if (!confirm(`„${name || 'Dieser Kunde'}" endgültig löschen?\n\nStammdaten, Gespräche und To-dos gehen UNWIDERRUFLICH verloren. Tickets dieses Kunden bleiben erhalten (Verknüpfung wird gelöst).`)) return;
  const typed = prompt(`Sicherheitsabfrage: zum Löschen den Kundennamen exakt eingeben:\n\n${name}`);
  if (typed === null) return;
  if (typed.trim() !== (name || '').trim()) { toast('Name stimmt nicht — Löschen abgebrochen'); return; }
  if (undoRunner) await undoRunner(`Kunde „${name}" gelöscht.`, () => store.deleteKunde(id));
  else { await store.deleteKunde(id); toast('Gelöscht'); }
  closeModal();
  await refresh();   // löscht man den offenen Kunden, fällt refresh→renderKundeSeite auf die Übersicht zurück
}

// ERP-Combobox (eigenes Popup statt nicht-stylebarem <datalist>).
const ERP_OPTIONS = ['SAP S/4HANA', 'SAP Business One', 'SAP ERP / ECC', 'Microsoft Dynamics 365 Business Central', 'Microsoft Dynamics NAV (Navision)', 'Odoo', 'Sage 100', 'Sage 50', 'Lexware', 'DATEV', 'abas ERP', 'proALPHA', 'Infor LN', 'Oracle NetSuite', 'weclapp', 'Xentral', 'JTL-Wawi', 'Comarch ERP', 'myfactory'];
function initErpCombo() {
  const input = F('erp'), list = $('kerpList');
  if (!input || !list) return;
  const renderList = () => {
    const q = input.value.trim().toLowerCase();
    const matches = ERP_OPTIONS.filter(o => o.toLowerCase().includes(q));
    if (!matches.length) { list.hidden = true; list.innerHTML = ''; return; }
    list.innerHTML = matches.map(o => `<li>${esc(o)}</li>`).join('');
    list.hidden = false;
  };
  input.addEventListener('focus', renderList);
  input.addEventListener('input', renderList);
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 120));
  list.addEventListener('mousedown', e => {
    const li = e.target.closest('li');
    if (!li) return;
    e.preventDefault();
    input.value = li.textContent;
    list.hidden = true;
  });
}

function togglePrivacy() {
  privacy = !privacy;
  revealedId = null;
  const b = $('kprivBtn');
  if (b) { b.classList.toggle('on', privacy); b.setAttribute('aria-pressed', privacy ? 'true' : 'false'); }
  $('kstats').classList.toggle('priv-blur', privacy);
  renderCards();
  toast(privacy ? 'Kundenmodus an — Karten unkenntlich' : 'Kundenmodus aus');
}

// --- Kunden-Detailseite (#view-kunde) ----------------------------------------

const dash = '<span style="color:var(--ink-soft)">–</span>';

// Serialisiert Store-Schreibzugriffe (liest pro Vorgang frisch) → kein Lost-Update.
let writeChain = Promise.resolve();
function queueWrite(id, mutate) {
  const run = writeChain.then(async () => {
    const k = await store.getKunde(id);
    if (k) await store.saveKunde(mutate(k));
  });
  writeChain = run.catch(() => {});
  return run;
}

// Nach einer Mutation: frisch laden + die aktive Kunden-Ansicht neu rendern.
async function refresh() {
  await loadKunden();
  if (currentKundeId && $('view-kunde').style.display !== 'none') renderKundeSeite();
  else { renderStats(); renderCards(); }
  renderKundenliste();   // Tabellen-Reiter konsistent halten (rendert auch ausgeblendet)
}

function kanalLink(v) {
  const s = (v == null ? '' : String(v)).trim();
  if (!s) return dash;
  if (s.includes('@')) return `<a class="chlink" href="mailto:${esc(s)}">${esc(s)}</a>`;
  const tel = s.replace(/[^\d+]/g, '');
  if (tel.length >= 4) return `<a class="chlink" href="tel:${esc(tel)}">${esc(s)}</a>`;
  return esc(s);
}
function copyField(v) {
  const s = (v == null ? '' : String(v)).trim();
  if (!s) return dash;
  return `<span class="copyval" data-copy="${esc(s)}" title="Klicken zum Kopieren">${esc(s)} <span class="copyic">⧉</span></span>`;
}
function fieldVal(k, key) {
  const c = COLS.find(x => x.k === key);
  const v = k[key];
  if (key === 'kanal') return kanalLink(v);
  if (key === 'lagerort') return copyField(v);
  if (c && c.pill) return pill(c.pill, v);
  if (c && c.prio) return prioPill(v);
  if (c && c.date) return v ? fmtD(v) : dash;
  return esc(v) || dash;
}

const STAMM_GROUPS = [
  ['Status & Einordnung', ['status', 'prio', 'sw', 'importer', 'bpmn']],
  ['Kontakt',             ['verantwortlich', 'ap', 'kanal', 'land', 'erp']],
  ['Termine',             ['letzter', 'naechster']],
];
const STAMM_LONG = ['lagerort', 'userstory', 'notizen'];

function qaRowHtml(frage = '', antwort = '') {
  return `<div class="qarow">
    <span class="qanum"></span>
    <input class="qafrage" placeholder="Frage …" value="${esc(frage)}">
    <input class="qaantwort" placeholder="Antwort …" value="${esc(antwort)}">
    <button class="qadel evbtn" type="button" title="Zeile entfernen">✕</button>
  </div>`;
}
function qaRenumber() {
  const ed = $('qaeditor');
  if (ed) ed.querySelectorAll('.qarow .qanum').forEach((el, i) => { el.textContent = (i + 1) + '.'; });
}

function sortTodos(todos) {
  return todos.map((t, i) => ({ t, i })).sort((a, b) => {
    if (!!a.t.erledigt !== !!b.t.erledigt) return a.t.erledigt ? 1 : -1;
    const fa = a.t.faellig || '', fb = b.t.faellig || '';
    if (fa && fb && fa !== fb) return fa.localeCompare(fb);
    if (!!fa !== !!fb) return fa ? -1 : 1;
    return a.i - b.i;
  }).map(x => x.t);
}

// Inline-Bearbeitung eines Stammdaten-Felds (typgerechter Editor, Enter/Blur speichert, Esc bricht ab).
function startFieldEdit(fld, key) {
  const k = kunden.find(x => x.id === currentKundeId);
  if (!k) return;
  const kv = fld.querySelector('.kv');
  if (!kv || kv.querySelector('.kfin')) return;
  const c = COLS.find(x => x.k === key);
  const cur = k[key] ?? '';
  let editor;
  if (c && c.pill) {
    editor = document.createElement('select');
    editor.innerHTML = c.pill.map(o => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('');
    editor.value = cur || DEFAULTS[key] || c.pill[0].id;
  } else if (c && c.prio) {
    editor = document.createElement('select');
    editor.innerHTML = Object.entries(PRIO).map(([id, o]) => `<option value="${esc(id)}">${esc(o.label)}</option>`).join('');
    editor.value = cur || 'mittel';
  } else if (c && c.date) {
    editor = document.createElement('input'); editor.type = 'date'; editor.value = cur || '';
  } else if (STAMM_LONG.includes(key)) {
    editor = document.createElement('textarea'); editor.value = cur;
  } else {
    editor = document.createElement('input'); editor.type = 'text'; editor.value = cur;
  }
  editor.className = 'kfin';
  kv.innerHTML = '';
  kv.appendChild(editor);
  editor.focus();
  if (editor.select) editor.select();

  let done = false;
  const cancel = () => { if (done) return; done = true; renderKundeSeite(); };
  const commit = async () => {
    if (done) return;
    const val = editor.value;
    if ((key === 'naechster' && val && k.letzter && val < k.letzter) ||
        (key === 'letzter' && val && k.naechster && k.naechster < val)) {
      editor.classList.add('invalid'); editor.focus();
      toast('„Nächster Termin" darf nicht vor „Letzter Kontakt" liegen'); return;
    }
    done = true;
    try { await queueWrite(currentKundeId, kk => ({ ...kk, [key]: val })); await refresh(); toast('Gespeichert'); }
    catch { toast('Speichern fehlgeschlagen'); renderKundeSeite(); }
  };
  if (editor.tagName === 'SELECT') {
    editor.addEventListener('change', commit);
    editor.addEventListener('blur', cancel);
    editor.addEventListener('keydown', e => { if (e.key === 'Escape') cancel(); });
  } else if (editor.tagName === 'TEXTAREA') {
    editor.addEventListener('blur', commit);
    editor.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); }
    });
  } else {
    editor.addEventListener('blur', commit);
    editor.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    });
  }
}

function openKundeSeite(id) {
  if (!kundenZugriff) { toast('Kundendetails sind nur für Customer Success sichtbar.'); return; }
  const k = kunden.find(x => x.id === id);
  if (!k) return;
  currentKundeId = id;
  selKanal = 'telefon'; editGespraechId = null; editTodoId = null; gMode = 'notiz'; qaOpenId = null;
  // Ursprungs-View merken, damit „Zurück" dorthin führt.
  detailReturn = $('view-heute').style.display !== 'none' ? 'heute'
    : $('view-termine').style.display !== 'none' ? 'termine' : 'kunden';
  $('view-kunden').style.display = 'none';
  $('view-heute').style.display = 'none';
  $('view-termine').style.display = 'none';
  $('view-kunde').style.display = '';
  renderKundeSeite();
  window.scrollTo(0, 0);
}

function backToUebersicht() {
  currentKundeId = null;
  $('view-kunde').style.display = 'none';
  // Zur Ursprungs-View zurück (Heute/Termine/Kunden) + Nav-active konsistent setzen.
  if (detailReturn === 'heute') { $('view-heute').style.display = ''; renderHeute(); }
  else if (detailReturn === 'termine') { $('view-termine').style.display = ''; renderTermine(); }
  else { $('view-kunden').style.display = ''; renderStats(); renderCards(); }
  document.querySelectorAll('.nav button[data-view]').forEach(b =>
    b.classList.toggle('active', b.dataset.view === detailReturn));
}

function renderKundeSeite() {
  const k = kunden.find(x => x.id === currentKundeId);
  if (!k) { backToUebersicht(); return; }
  const myTickets = allTickets.filter(tk => tk.kunde_id === k.id);
  const timeline = buildKundeTimeline(k, myTickets);
  const meta = ['№ ' + esc(k.nr)];
  if (ampelOf(k.ampel)) meta.push(`${ampelDot(k.ampel)} ${esc(ampelOf(k.ampel).label)}`);
  if (k.ap) meta.push(esc(k.ap));
  if (k.land) meta.push(esc(k.land));
  if (k.erp) meta.push(esc(k.erp));
  if (k.verantwortlich) meta.push('Verantwortlich: ' + esc(k.verantwortlich));
  const chips = KANAL.map(ch => `<button class="chip ${selKanal === ch.id ? 'on' : ''}" data-ch="${ch.id}">${ch.icon} ${esc(ch.label)}</button>`).join('');

  const gesprSorted = (k.gespraeche || []).slice().sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
  const gEditEntry = editGespraechId ? (k.gespraeche || []).find(g => g.id === editGespraechId) : null;
  const gDatumVal = gEditEntry ? gEditEntry.datum : today();
  const gTextVal  = (gEditEntry && gMode === 'notiz') ? esc(gEditEntry.text || '') : '';
  const gBtnLabel = gEditEntry ? 'Änderung speichern' : 'Eintrag speichern';
  const seedRows = gMode === 'qa'
    ? ((gEditEntry && gEditEntry.qa && gEditEntry.qa.length) ? gEditEntry.qa : [{}, {}, {}]) : [];
  const modeToggle = `<div class="gmode">
    <button class="gmodebtn ${gMode === 'notiz' ? 'on' : ''}" type="button" data-mode="notiz">Notiz</button>
    <button class="gmodebtn ${gMode === 'qa' ? 'on' : ''}" type="button" data-mode="qa">Frage &amp; Antwort</button>
  </div>`;
  const entryBody = gMode === 'qa'
    ? `<div class="qaeditor" id="qaeditor">${seedRows.map(r => qaRowHtml(r.frage, r.antwort)).join('')}</div>
       <button class="linktext qaadd" id="qaadd" type="button">+ Frage hinzufügen</button>`
    : `<div class="chips">${chips}</div>
       <textarea id="gtext" placeholder="Notiz zum Gespräch …">${gTextVal}</textarea>`;

  const verlaufHtml = gesprSorted.length
    ? gesprSorted.map(g => {
        const actBtns = `<span class="evact"><button class="evbtn" data-gedit="${g.id}" title="Bearbeiten">✎</button><button class="evbtn" data-gdel="${g.id}" title="Löschen">🗑</button></span>`;
        if (g.qa && g.qa.length) {
          const qa = g.qa, open = qaOpenId === g.id;
          const head = `<div class="gd">${fmtD(g.datum)} <span class="gch">❓ Frage &amp; Antwort · ${qa.length}</span>${actBtns}</div>`;
          const body = open
            ? `<div class="qagrid"><div class="qahd">Frage</div><div class="qahd">Antwort</div>${qa.map((p, i) => `<div class="qacell qf">${i + 1}. ${esc(p.frage)}</div><div class="qacell qa2">${esc(p.antwort) || dash}</div>`).join('')}</div>`
            : `<div class="qaprev">${qa.slice(0, 3).map((p, i) => `<span class="qachip">${i + 1}. ${esc(p.frage) || '—'}</span>`).join('')}${qa.length > 3 ? `<span class="qachip more">+${qa.length - 3}</span>` : ''}<span class="qaexpand">▸</span></div>`;
          return `<div class="gev qa ${open ? 'open' : ''}" data-gi="${g.id}"><div class="qatoggle" data-qaopen="${g.id}">${head}${body}</div></div>`;
        }
        return `<div class="gev" data-gi="${g.id}">
          <div class="gd">${fmtD(g.datum)} <span class="gch">${find(KANAL, g.kanal).icon} ${esc(find(KANAL, g.kanal).label)}</span>${actBtns}</div>
          <div class="gt">${esc(g.text)}</div></div>`;
      }).join('')
    : '<div class="kplaceholder">Noch keine Gespräche erfasst.</div>';

  const t0 = today();
  const todosHtml = (k.todos || []).length
    ? sortTodos(k.todos).map(t => {
        if (editTodoId === t.id) {
          return `<div class="todo editing"><input type="checkbox" disabled ${t.erledigt ? 'checked' : ''}>
            <input class="tdedit" id="tdedit" value="${esc(t.text)}"><input type="date" class="tdeditdate" id="tdeditdate" value="${esc(t.faellig || '')}" title="Fällig am (optional)"><button class="evbtn" data-tdsave="${t.id}" title="Speichern">✓</button><button class="evbtn" data-tdcancel="1" title="Abbrechen">✕</button></div>`;
        }
        const over = t.faellig && t.faellig < t0 && !t.erledigt;
        const dueBadge = t.faellig ? `<span class="tddue ${over ? 'over' : ''}" title="Fällig am">${over ? '⚠ ' : ''}${fmtD(t.faellig)}</span>` : '';
        return `<label class="todo ${t.erledigt ? 'done' : ''}"><input type="checkbox" ${t.erledigt ? 'checked' : ''} data-ti="${t.id}"><span>${esc(t.text)}</span>${dueBadge}
          <span class="evact"><button class="evbtn" data-tdedit="${t.id}" title="Bearbeiten">✎</button><button class="evbtn" data-tddel="${t.id}" title="Löschen">🗑</button></span></label>`;
      }).join('')
    : '<div class="kplaceholder">Noch keine Aufgaben.</div>';

  $('view-kunde').innerHTML = `
    <button class="kback" id="kback"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="15 18 9 12 15 6"/></svg>Zurück zur Übersicht</button>
    <div class="khead"><h2>${esc(k.kunde) || '—'}</h2>${pill(STATUS, k.status)}</div>
    <div class="kmeta">${meta.join(' · ')}</div>
    <div class="kcols">
      <div>
        <div class="kbox"><h4>Gesprächsverlauf <span class="cnt">${(k.gespraeche || []).length} Einträge</span></h4>
          <div class="gentry">
            ${modeToggle}
            <input type="date" id="gdatum" value="${esc(gDatumVal)}">
            ${entryBody}
            <div class="gactions"><button class="btn" id="gsave">${gBtnLabel}</button>${gEditEntry ? '<button class="linktext" id="gcancel">Abbrechen</button>' : `<span class="ghint">${gMode === 'qa' ? 'Fragen + Antworten als ein Eintrag' : 'wird oben einsortiert'}</span>`}</div>
          </div>
          <div class="gtl">${verlaufHtml}</div>
        </div>
      </div>
      <div>
        <div class="kbox"><h4>Stammdaten <button class="kedit" id="kedit">Bearbeiten</button></h4>${(() => {
          const grp = STAMM_GROUPS.map(([titel, keys]) => `
            <div class="ksub">${esc(titel)}</div>
            <div class="kdgrid">${keys.map(key => {
              const c = COLS.find(x => x.k === key);
              return `<div class="kfld" data-edit="${key}"><div class="kl">${esc(c.l)}</div><div class="kv">${fieldVal(k, key)}</div><button class="kfedit" type="button" title="Direkt bearbeiten">✎</button></div>`;
            }).join('')}</div>`).join('');
          const lang = STAMM_LONG.map(key => {
            const c = COLS.find(x => x.k === key);
            return `<div class="kfld full" data-edit="${key}"><div class="kl">${esc(c.l)}</div><div class="kv">${fieldVal(k, key)}</div><button class="kfedit" type="button" title="Direkt bearbeiten">✎</button></div>`;
          }).join('');
          return grp + '<div class="kdgrid" style="margin-top:12px">' + lang + '</div>';
        })()}</div>
        <div class="kbox"><h4>Aufgaben (To-dos) <span class="cnt">${(k.todos || []).length}</span></h4>
          <div class="tdlist">${todosHtml}</div>
          <div class="tdadd"><input id="tdnew" placeholder="Neue Aufgabe …"><input type="date" id="tdnewdate" title="Fällig am (optional)"><button class="btn" id="tdadd">+ Hinzufügen</button></div>
        </div>
        <div class="kbox"><h4 style="display:flex;align-items:center;gap:8px">Verknüpfte Tickets <span class="cnt">${myTickets.length}</span><button class="btn ghost ktnew" type="button" style="margin-left:auto;padding:4px 10px">+ Neues Ticket</button></h4>
          <div class="ktlist">${myTickets.length
            ? myTickets.map(tk => {
                const s = find(TICKET_STATUS, tk.status);
                return `<div class="ktrow" data-tid="${esc(tk.id)}"><span class="cv mono">${esc(ticketKey(tk, projMapK))}</span><span class="ktt">${tk.titel ? esc(tk.titel) : '—'}</span><span class="pill" style="background:${s.soft};color:${s.color}">${esc(s.label)}</span></div>`;
              }).join('')
            : '<div class="kplaceholder">Keine verknüpften Tickets.</div>'}</div>
        </div>
        <div class="kbox" style="grid-column:1/-1"><h4>Verlauf <span class="cnt">${timeline.length}</span></h4>
          <div class="ktimeline">${timeline.length
            ? timeline.map(e => `<div class="tlrow"><span class="tlicon">${e.icon}</span><span class="tldate">${esc(tlDate(e.at))}</span><span class="tltext">${e.html}</span></div>`).join('')
            : '<div class="kplaceholder">Noch keine Ereignisse.</div>'}</div>
        </div>
      </div>
    </div>`;

  $('kback').onclick = backToUebersicht;
  $('kedit').onclick = () => openModal(currentKundeId);

  // Verknüpftes Ticket öffnen (über den von app.js registrierten Opener).
  $('view-kunde').querySelectorAll('.ktrow').forEach(r => r.onclick = () => {
    if (ticketOpener) ticketOpener(r.dataset.tid);
  });
  // Schnell ein neues Ticket für DIESEN Kunden anlegen (vorausgefüllt).
  const ktnew = $('view-kunde').querySelector('.ktnew');
  if (ktnew) ktnew.onclick = () => { if (ticketCreator) ticketCreator(currentKundeId); };

  $('view-kunde').querySelectorAll('.kfld[data-edit]').forEach(fld => fld.onclick = e => {
    if (e.target.closest('a, .copyval')) return;
    startFieldEdit(fld, fld.dataset.edit);
  });
  $('view-kunde').querySelectorAll('.copyval').forEach(el => el.onclick = async () => {
    try { await navigator.clipboard.writeText(el.dataset.copy); toast('In Zwischenablage kopiert'); }
    catch { toast('Kopieren nicht möglich'); }
  });
  $('view-kunde').querySelectorAll('.chip').forEach(c => c.onclick = () => {
    selKanal = c.dataset.ch;
    $('view-kunde').querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x.dataset.ch === selKanal));
  });
  $('view-kunde').querySelectorAll('.gmodebtn').forEach(b => b.onclick = () => {
    if (gMode === b.dataset.mode) return;
    gMode = b.dataset.mode; editGespraechId = null; renderKundeSeite();
  });
  if ($('qaeditor')) {
    qaRenumber();
    $('qaadd').onclick = () => {
      const tmp = document.createElement('div'); tmp.innerHTML = qaRowHtml();
      const row = tmp.firstElementChild; $('qaeditor').appendChild(row); qaRenumber();
      row.querySelector('.qafrage').focus();
    };
    $('qaeditor').onclick = e => {
      const del = e.target.closest('.qadel'); if (!del) return;
      del.closest('.qarow').remove(); qaRenumber();
    };
  }
  $('view-kunde').querySelectorAll('[data-qaopen]').forEach(el => el.onclick = e => {
    if (e.target.closest('.evbtn')) return;
    const gid = el.dataset.qaopen; qaOpenId = (qaOpenId === gid) ? null : gid; renderKundeSeite();
  });

  $('gsave').onclick = async () => {
    const datum = $('gdatum').value || today();
    const id = currentKundeId;
    if (!kunden.find(x => x.id === id)) return;
    const savedId = editGespraechId;
    let entry;
    if (gMode === 'qa') {
      const rows = [...$('qaeditor').querySelectorAll('.qarow')].map(r => ({
        frage: r.querySelector('.qafrage').value.trim(),
        antwort: r.querySelector('.qaantwort').value.trim(),
      })).filter(r => r.frage || r.antwort);
      if (!rows.length) { toast('Bitte mindestens eine Frage oder Antwort eingeben'); return; }
      entry = { datum, kanal: selKanal, qa: rows };
    } else {
      const text = $('gtext').value.trim();
      if (!text) { $('gtext').classList.add('invalid'); $('gtext').focus(); toast('Bitte eine Notiz eingeben'); return; }
      entry = { datum, kanal: selKanal, text };
    }
    $('gsave').disabled = true;
    try {
      await queueWrite(id, k => {
        if (savedId && (k.gespraeche || []).some(g => g.id === savedId)) {
          return { ...k, gespraeche: k.gespraeche.map(g => g.id === savedId ? { ...entry, id: g.id } : g) };
        }
        return { ...k, gespraeche: [...(k.gespraeche || []), entry] };
      });
      editGespraechId = null; gMode = 'notiz'; qaOpenId = null;
      await refresh();
      toast(savedId ? 'Eintrag aktualisiert' : 'Eintrag gespeichert');
    } catch { $('gsave').disabled = false; toast('Speichern fehlgeschlagen'); }
  };
  if ($('gcancel')) $('gcancel').onclick = () => { editGespraechId = null; gMode = 'notiz'; renderKundeSeite(); };

  $('view-kunde').querySelectorAll('[data-gedit]').forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    const gid = btn.dataset.gedit;
    const kk = kunden.find(x => x.id === currentKundeId);
    const g = kk && (kk.gespraeche || []).find(x => x.id === gid);
    editGespraechId = gid;
    // Kanal des Eintrags immer übernehmen, sonst überschreibt das Speichern den
    // ursprünglichen Kanal mit dem zuletzt aktiven Default (Audit-Befund).
    selKanal = (g && g.kanal) ? g.kanal : 'telefon';
    if (g && g.qa && g.qa.length) gMode = 'qa';
    else gMode = 'notiz';
    renderKundeSeite();
    if ($('gtext')) $('gtext').focus();
  });
  $('view-kunde').querySelectorAll('[data-gdel]').forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    const gid = btn.dataset.gdel;
    if (!confirm('Diesen Gesprächseintrag löschen?')) return;
    await queueWrite(currentKundeId, k => ({ ...k, gespraeche: (k.gespraeche || []).filter(g => g.id !== gid) }));
    if (editGespraechId === gid) { editGespraechId = null; gMode = 'notiz'; }
    if (qaOpenId === gid) qaOpenId = null;
    await refresh(); toast('Eintrag gelöscht');
  });

  $('view-kunde').querySelectorAll('input[data-ti]').forEach(cb => cb.onchange = async () => {
    const tid = cb.dataset.ti, checked = cb.checked;
    cb.disabled = true;
    try { await queueWrite(currentKundeId, k => ({ ...k, todos: (k.todos || []).map(t => t.id === tid ? { ...t, erledigt: checked } : t) })); await refresh(); }
    catch { cb.disabled = false; toast('Speichern fehlgeschlagen'); }
  });
  $('view-kunde').querySelectorAll('[data-tdedit]').forEach(btn => btn.onclick = e => {
    e.stopPropagation(); e.preventDefault();
    editTodoId = btn.dataset.tdedit; renderKundeSeite();
    if ($('tdedit')) $('tdedit').focus();
  });
  $('view-kunde').querySelectorAll('[data-tdsave]').forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    const tid = btn.dataset.tdsave, inp = $('tdedit');
    if (!inp) return;
    const v = inp.value.trim(); if (!v) { inp.focus(); return; }
    const faellig = $('tdeditdate') ? $('tdeditdate').value : '';
    await queueWrite(currentKundeId, k => ({ ...k, todos: (k.todos || []).map(t => t.id === tid ? { ...t, text: v, faellig } : t) }));
    editTodoId = null; await refresh(); toast('Aufgabe aktualisiert');
  });
  $('view-kunde').querySelectorAll('[data-tdcancel]').forEach(btn => btn.onclick = e => {
    e.stopPropagation(); editTodoId = null; renderKundeSeite();
  });
  if ($('tdedit')) $('tdedit').onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); const b = $('view-kunde').querySelector('[data-tdsave]'); if (b) b.click(); }
    else if (e.key === 'Escape') { editTodoId = null; renderKundeSeite(); }
  };
  $('view-kunde').querySelectorAll('[data-tddel]').forEach(btn => btn.onclick = async e => {
    e.stopPropagation(); e.preventDefault();
    const tid = btn.dataset.tddel;
    if (!confirm('Diese Aufgabe löschen?')) return;
    await queueWrite(currentKundeId, k => ({ ...k, todos: (k.todos || []).filter(t => t.id !== tid) }));
    if (editTodoId === tid) editTodoId = null;
    await refresh(); toast('Aufgabe gelöscht');
  });
  $('tdnew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('tdadd').click(); } };
  $('tdadd').onclick = async () => {
    const text = $('tdnew').value.trim();
    if (!text) { $('tdnew').classList.add('invalid'); $('tdnew').focus(); toast('Bitte eine Aufgabe eingeben'); return; }
    const faellig = $('tdnewdate').value || '';
    if (!kunden.find(x => x.id === currentKundeId)) return;
    $('tdadd').disabled = true;
    try { await queueWrite(currentKundeId, k => ({ ...k, todos: [...(k.todos || []), { text, erledigt: false, faellig }] })); await refresh(); toast('Aufgabe hinzugefügt'); }
    catch { $('tdadd').disabled = false; toast('Aufgabe konnte nicht gespeichert werden'); }
  };
}

// --- Heute-Cockpit ----------------------------------------------------------

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

export async function renderHeute() {
  try { await loadKunden(); renderHeuteBody(); }
  catch (e) { toast('Heute-Daten konnten nicht geladen werden.'); console.error(e); }
}

function renderHeuteBody() {
  const t = today();
  const mine = meineKunden();   // nur eigene Kunden (verantwortlich = angemeldeter Nutzer)
  const mitTermin = mine.filter(k => isISO(k.naechster));
  const ueberfaellig = mitTermin.filter(k => k.naechster < t && k.status !== 'live')
    .sort((a, b) => a.naechster.localeCompare(b.naechster));
  const heuteTermine = mitTermin.filter(k => k.naechster === t)
    .sort((a, b) => String(a.kunde).localeCompare(String(b.kunde), 'de'));

  const ueberTodos = [], heuteTodos = [], offeneTodos = [];
  mine.forEach(k => (k.todos || []).forEach(td => {
    if (td.erledigt) return;
    const it = { k, text: td.text, faellig: td.faellig || '' };
    if (it.faellig && it.faellig < t) ueberTodos.push(it);
    else if (it.faellig === t) heuteTodos.push(it);
    else offeneTodos.push(it);
  }));
  ueberTodos.sort((a, b) => a.faellig.localeCompare(b.faellig));

  const fragenProKunde = mine.map(k => {
    const alle = (k.gespraeche || []).flatMap(g => (g.qa || []).filter(p => p.frage && p.frage.trim()));
    const offen = alle.filter(p => !(p.antwort && p.antwort.trim()));
    return { k, offen, total: alle.length };
  }).filter(x => x.offen.length).sort((a, b) => b.offen.length - a.offen.length);
  const offeneFragenGesamt = fragenProKunde.reduce((n, x) => n + x.offen.length, 0);

  const terminRow = (k, over) => {
    const [, m, d] = k.naechster.split('-');
    return `<div class="trow ${over ? 'over' : ''}" data-id="${esc(k.id)}">
      <div class="dt ${over ? 'over' : ''}"><div class="d">${esc(d)}</div><div class="m">${MON[+m - 1]}</div></div>
      <div class="bd"><div class="ti">${esc(k.kunde || '—')}${over ? ' · überfällig' : ''}</div>
      <div class="in">${esc(find(STATUS, k.status).label)}${k.verantwortlich ? ' · ' + esc(k.verantwortlich) : ''}</div></div>
    </div>`;
  };
  const todoRow = (it, over) => `<div class="ckrow" data-id="${esc(it.k.id)}">
      <div class="ckbul">○</div>
      <div class="bd"><div class="ti">${esc(it.text)}</div><div class="in">${esc(it.k.kunde || '—')}${it.faellig ? ' · ' + (over ? '⚠ ' : '') + fmtD(it.faellig) : ''}</div></div>
    </div>`;
  const fragenGroup = x => {
    const open = heuteFragenOpen.has(x.k.id);
    const head = `<div class="ckqhead" data-ckq="${esc(x.k.id)}"><span class="ckqarrow">${open ? '▾' : '▸'}</span><span class="ckqname">${esc(x.k.kunde || '—')}</span><span class="ckqcount">${x.offen.length}/${x.total} Fragen offen</span></div>`;
    const body = open ? `<div class="ckqlist">${x.offen.map(p => `<div class="ckqitem" data-id="${esc(x.k.id)}">❓ ${esc(p.frage)}</div>`).join('')}</div>` : '';
    return `<div class="ckqgroup ${open ? 'open' : ''}">${head}${body}</div>`;
  };
  const block = (titel, n, inner, warn) =>
    `<div class="ckblock"><div class="ckhead ${warn ? 'warn' : ''}">${esc(titel)} <span class="cnt">${n}</span></div><div class="term-list">${inner}</div></div>`;

  const parts = [];
  if (ueberfaellig.length) parts.push(block('Überfällige Termine', ueberfaellig.length, ueberfaellig.map(k => terminRow(k, true)).join(''), true));
  if (heuteTermine.length) parts.push(block('Heute fällige Termine', heuteTermine.length, heuteTermine.map(k => terminRow(k, false)).join('')));
  if (fragenProKunde.length) parts.push(block('Offene Fragen', offeneFragenGesamt, fragenProKunde.map(fragenGroup).join('')));
  if (ueberTodos.length) parts.push(block('Überfällige Aufgaben', ueberTodos.length, ueberTodos.map(it => todoRow(it, true)).join(''), true));
  if (heuteTodos.length) parts.push(block('Heute fällige Aufgaben', heuteTodos.length, heuteTodos.map(it => todoRow(it, false)).join('')));
  if (offeneTodos.length) parts.push(block('Offene Aufgaben (ohne Termin)', offeneTodos.length, offeneTodos.map(it => todoRow(it, false)).join('')));

  const el = $('kheuteBody');
  if (!parts.length) {
    el.innerHTML = '<div class="empty"><div class="big">Alles im grünen Bereich 🎉</div><div>Keine überfälligen oder heutigen Termine, keine offenen Aufgaben oder Fragen.</div></div>';
    return;
  }
  el.innerHTML = parts.join('');
  el.querySelectorAll('[data-id]').forEach(r => r.onclick = () => openKundeSeite(r.dataset.id));
  el.querySelectorAll('[data-ckq]').forEach(h => h.onclick = () => {
    const id = h.dataset.ckq;
    if (heuteFragenOpen.has(id)) heuteFragenOpen.delete(id); else heuteFragenOpen.add(id);
    renderHeuteBody();
  });
}

// --- Termine ----------------------------------------------------------------

export async function renderTermine() {
  try { await loadKunden(); renderTermineBody(); }
  catch (e) { toast('Termine konnten nicht geladen werden.'); console.error(e); }
}

function renderTermineBody() {
  const t = today();
  const list = meineKunden().filter(k => isISO(k.naechster)).sort((a, b) => a.naechster.localeCompare(b.naechster));
  const el = $('ktermList');
  if (!list.length) {
    el.innerHTML = '<div class="empty"><div class="big">Keine Termine</div><div>Trag bei einem Kunden „Nächster Termin" ein.</div></div>';
    return;
  }
  el.innerHTML = list.map(k => {
    const [, m, d] = k.naechster.split('-');
    const over = k.naechster < t && k.status !== 'live';
    return `<div class="trow ${over ? 'over' : ''}" data-id="${esc(k.id)}">
      <div class="dt ${over ? 'over' : ''}"><div class="d">${esc(d)}</div><div class="m">${MON[+m - 1]}</div></div>
      <div class="bd"><div class="ti">${esc(k.kunde || '—')}${over ? ' · überfällig' : ''}</div>
      <div class="in">${esc(find(STATUS, k.status).label)}${k.verantwortlich ? ' · ' + esc(k.verantwortlich) : ''}${k.userstory ? ' · ' + esc(k.userstory) : ''}</div></div>
    </div>`;
  }).join('');
  el.querySelectorAll('.trow').forEach(r => r.onclick = () => openKundeSeite(r.dataset.id));
}

async function loadKunden() {
  const [k, t, p, dump] = await Promise.all([store.listKunden(), store.listTickets(), store.listProjekte(), store.exportAll()]);
  kunden = k;
  allTickets = t;
  allTransitions = dump.transitions || [];
  allKommentare = dump.kommentare || [];
  projMapK = Object.fromEntries(p.map(x => [x.id, x]));
}

// Wird von app.js nach einer (Ticket-)Mutation aufgerufen: wenn die Kunden-Detailseite
// offen ist, frisch laden + neu rendern (z.B. „Verknüpfte Tickets" nach Ticket-Edit, Restore).
export async function rerenderDetailIfOpen() {
  if (currentKundeId && $('view-kunde').style.display !== 'none') {
    await loadKunden();
    if (kunden.find(x => x.id === currentKundeId)) renderKundeSeite();
    else backToUebersicht();
  }
}

// Wird beim Anzeigen der Kunden-View aufgerufen (frisch laden + rendern).
export async function renderKunden() {
  try {
    await loadKunden();
    renderStats();
    renderCards();
  } catch (e) {
    toast('Kunden konnten nicht geladen werden.');
    console.error(e);
  }
}

// Einmaliges Wiring (aus app.js init aufgerufen).
export async function initKunden() {
  $('kfStatus').innerHTML = '<option value="">Alle Status</option>' +
    STATUS.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
  ['ksearch', 'kfStatus', 'kfVer', 'kfLand'].forEach(id => $(id).addEventListener('input', renderCards));
  // Kundenübersicht (Tabellen-Reiter)
  // Null-sicher: falls eine ältere index.html (Cache) den Tabellen-Reiter noch nicht hat,
  // soll initKunden NICHT abbrechen (sonst bricht die ganze App-Verdrahtung).
  const klSearch = $('klSearch'); if (klSearch) klSearch.addEventListener('input', renderKundenliste);
  const klStatus = $('klStatus'); if (klStatus) klStatus.addEventListener('change', renderKundenliste);
  const klAddBtn = $('klAddBtn'); if (klAddBtn) klAddBtn.onclick = () => openModal(null);
  $('kfSort').onchange = () => { sortKey = $('kfSort').value; renderCards(); };
  $('ksortDir').onclick = () => { sortDir *= -1; $('ksortDir').textContent = sortDir > 0 ? '↑' : '↓'; renderCards(); };
  $('kprivBtn').onclick = togglePrivacy;
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'p' || e.key === 'P')) {
      // Bei offenem Modal nicht greifen — sonst rendert das Karten-Grid im Hintergrund
      // neu, während der Nutzer im Formular tippt (Audit-Befund).
      const ov = $('ov'), kov = $('kov');
      if ((ov && ov.classList.contains('show')) || (kov && kov.classList.contains('show'))) return;
      e.preventDefault();
      togglePrivacy();
    }
  });

  // Modal: Selects befüllen, ERP-Combobox, Buttons + Schließen verdrahten.
  fillSelect(F('status'), STATUS, DEFAULTS.status);
  fillSelect(F('sw'), SW, DEFAULTS.sw);
  fillSelect(F('importer'), PROG, DEFAULTS.importer);
  fillSelect(F('bpmn'), PROG, DEFAULTS.bpmn);
  initErpCombo();
  $('kAddBtn').onclick = () => openModal(null);
  $('kf_save').onclick = saveModal;
  $('kf_delete').onclick = deleteModal;
  document.querySelectorAll('#kov [data-kclose]').forEach(b => b.onclick = closeModal);
  $('kov').addEventListener('click', e => { if (e.target === $('kov')) closeModal(); });
  document.addEventListener('keydown', e => {
    // Command-Palette (app.js) liegt oben → Esc schließt erst sie, nicht das Kunden-Modal.
    if (e.key === 'Escape' && $('kov').classList.contains('show') && !($('cmdk') && $('cmdk').classList.contains('show'))) closeModal();
  });
}
