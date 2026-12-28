// app.js — UI. Kennt NUR die Store-Fassade (nie direkt localStorage).
// Enthält Ticket-Liste, Detail, Board, Backlog, Reports, Kalender und Dashboard.
// Die Kundenverwaltung liegt in kunden.js. Statuswechsel laufen immer über moveTicket.

import * as store from './store/index.js';
import { STATUS, PRIO, TYP, find, DEFAULTS } from './schema.js';
import { STATUS as KUNDE_STATUS, AMPEL } from './kundeschema.js';
import { filterTickets, sortByKey, sortTickets, ticketKey } from './ticketfilter.js';
import { computeReport, txOf, leadTimeMs, cycleTimeMs, computeKundenAufwand, computeAuslastung, computeBurndown } from './reports.js';
import { initKunden, renderKunden, renderKundenuebersicht, renderHeute, renderTermine, setTicketOpener, setTicketCreator, setKundenZugriff, setCurrentUserName, setUndoRunner, openKundeExtern, rerenderDetailIfOpen } from './kunden.js';
import { initThemes } from './theme.js';
import { getCurrentUserId, setCurrentUserId, getBoardBg, setBoardBg, getTicketLayout, setTicketLayout, getViews, setViews, getLastBackup, setLastBackup, getBackupHintDay, setBackupHintDay, hasViews, isDemoBarClosed, setDemoBarClosed } from './session.js';

const $ = id => document.getElementById(id);

// Escaped JEDEN Freitext vor innerHTML.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Fotos/Anhänge liegen als data-URL vor. Ein fremdes Backup könnte dort etwas anderes
// einschleusen (z. B. javascript:…) → alles, was keine data-URL ist, wird verworfen.
const dataUrl = v => (/^data:/i.test(String(v ?? '')) ? esc(v) : '');

const fmtDate = iso => {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
};

// Heutiges Datum als YYYY-MM-DD in LOKALER Zeit (nicht UTC → kein Tagesversatz).
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Mini-Markdown → sicheres HTML (escapt ZUERST, dann begrenzte Formatierung).
function mdToHtml(s) {
  let h = esc(String(s ?? ''));
  h = h.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  h = h.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  h = h.replace(/^(\s*)-\s+(.*)$/gm, '$1• $2');   // schlichte Aufzählung
  return h.replace(/\n/g, '<br>');
}
// Eingabe Stunden („1,5") → Sekunden; leer/ungültig → null.
function parseSchaetzung(s) {
  const v = parseFloat(String(s ?? '').replace(',', '.').trim());
  return (Number.isFinite(v) && v > 0) ? Math.round(v * 3600) : null;
}

// Sekunden → „1h 30m" / „45m" / „2h".
const fmtDur = sek => {
  const m = Math.round((sek || 0) / 60), h = Math.floor(m / 60), mm = m % 60;
  return h ? (mm ? `${h}h ${mm}m` : `${h}h`) : `${mm}m`;
};

// Millisekunden (Durchlaufzeiten) → „3,0 d" / „5,5 h" / „45 m" / „–".
const fmtDurMs = msv => {
  if (msv == null || !Number.isFinite(msv)) return '–';
  const h = msv / 3600000;
  if (h < 1) return `${Math.round(msv / 60000)} m`;
  if (h < 24) return `${h.toFixed(1).replace('.', ',')} h`;
  return `${(h / 24).toFixed(1).replace('.', ',')} d`;
};

let tickets = [];                 // alle Tickets (normalisiert, sortiert)
let projMap = {};                 // projekt_id -> Projekt
let sprints = [];                 // alle Sprints (sortiert)
let transitions = [];             // status_transition-Log (für Reports)
let worklogs = [];                // alle Worklogs (für Reports)
let kunden = [];                  // Kunden (für Ticket↔Kunde-Verknüpfung)
let kundeMap = {};                // kunde_id -> Kunde
let personen = [];                // Team/Personen (Zuständig-Combobox; Vorstufe Accounts)
let teams = [];                   // Gruppen mit Bereichen (Routing/Feintriage)
let teamMap = {};                 // team_id -> Team
let vorlagen = [];                // Ticket-Vorlagen
let ticketMap = {};               // ticket_id -> Ticket (für Abhängigkeiten)
let currentUserId = '';           // „angemeldet als" (lokaler Auth-Platzhalter, session.js)
let currentTicket = null;         // im Detail geöffnetes Ticket (Basis fürs vollständige Save)
let view = 'tickets';             // aktive Ansicht: 'tickets' | 'board' | 'backlog'
const filter = { q: '', status: '', zust: '', label: '', typ: '', prio: '', faellig: '', kunde: '', sprint: '' };
let views = getViews();           // gespeicherte Filter-Ansichten (session.js)
let bulkMode = false;             // Mehrfachauswahl-Modus
const bulkSel = new Set();        // ausgewählte Ticket-ids im Bulk-Modus
let ticketLayout = getTicketLayout();   // 'cards' | 'list' (Kompakt-Liste)
let archivMode = false;                 // Tickets-Ansicht zeigt Archiv statt aktiver Tickets
let alleTickets = [];                   // inkl. archivierte (Reports/Deep-Links)
let archivTickets = [];                 // nur archivierte
const backlogSort = { key: 'prio', dir: 'asc' };
let projektFilter = '';           // Board/Backlog auf ein Projekt eingrenzen ('' = alle)
let boardTeamFilter = '';         // Board zusätzlich auf eine Gruppe eingrenzen ('' = alle)
let boardGroup = 'status';        // Board-Spalten gruppieren: 'status' | 'bereich'
let boardSwim = 'none';           // Board-Swimlanes (Zeilen): 'none' | 'zustaendig' | 'kunde' | 'projekt'
let boardBg = getBoardBg();       // Board-Hintergrund (UI-Präferenz, session.js)

// Board-Hintergründe (Trello-artig) — bewusst kräftig, Spalten/Karten haben eigene Flächen.
const BOARD_BG = {
  '': '',
  ozean: 'linear-gradient(135deg,#0093E9 0%,#80D0C7 100%)',
  sonnenuntergang: 'linear-gradient(135deg,#ff9a9e 0%,#fad0c4 100%)',
  wald: 'linear-gradient(135deg,#0ba360 0%,#3cba92 100%)',
  violett: 'linear-gradient(135deg,#a18cd1 0%,#fbc2eb 100%)',
  nacht: 'linear-gradient(135deg,#2b5876 0%,#4e4376 100%)',
};
function applyBoardBg() {
  const bg = BOARD_BG[boardBg] || '';
  const el = $('board');
  el.style.background = bg;
  el.style.padding = bg ? '14px' : '';
  el.style.borderRadius = bg ? '12px' : '';
}

// Projekt-Optionen für die Selects (Board/Backlog/Sprint-Form). withAll: „Alle Projekte" voran.
function projektOptionsHtml(selectedId, withAll) {
  return (withAll ? `<option value=""${selectedId ? '' : ' selected'}>Alle Projekte</option>` : '') +
    Object.values(projMap).map(p =>
      `<option value="${esc(p.id)}"${p.id === selectedId ? ' selected' : ''}>${esc(p.key || '?')} · ${esc(p.name) || '(ohne Name)'}</option>`).join('');
}

function pill(label, soft, color) {
  return `<span class="pill" style="background:${soft};color:${color}">${esc(label)}</span>`;
}

// Betrag (Zahl) → „1.500,00 €"; leer bei null.
const fmtEuro = n => (n == null || !Number.isFinite(n)) ? ''
  : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
// Zahl → Eingabefeld („480,5"). Ohne das Komma läse parseBetrag den Punkt als
// Tausendertrenner, und beim nächsten Speichern würden aus 480,5 € plötzlich 4805 €.
const betragFeld = n => (n == null ? '' : String(n).replace('.', ','));
// Eingabe „1.500,50" / „1500,5" → Zahl; ungültig/negativ → null.
function parseBetrag(s) {
  const v = parseFloat(String(s ?? '').replace(/\./g, '').replace(',', '.').trim());
  return (Number.isFinite(v) && v >= 0) ? v : null;
}
// Überfällig: Fälligkeit in der Vergangenheit und Ticket nicht erledigt.
const isOverdue = t => !!t.faellig && t.faellig < todayStr() && t.status !== 'erledigt';

// Deterministische Farbe je Freitext (Labels/Avatare) aus einer Theme-Palette.
const COLOR_POOL = [
  ['var(--blue)', 'var(--blue-soft)'], ['var(--violet)', 'var(--violet-soft)'],
  ['var(--amber)', 'var(--amber-soft)'], ['var(--green)', 'var(--green-soft)'],
  ['var(--red)', 'var(--red-soft)'], ['var(--grey)', 'var(--grey-soft)'],
];
function hashIdx(s, n) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % n;
}
const labelColor = name => COLOR_POOL[hashIdx(name, COLOR_POOL.length)];
function labelTag(name) {
  const [c, soft] = labelColor(name);
  return `<span class="ltag" style="background:${soft};color:${c}">${esc(name)}</span>`;
}
// Initialen-Avatar zu einem Namen (Farbe deterministisch aus dem Namen).
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const take = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return take.toUpperCase();
}
function avatar(name) {
  if (!name) return '';
  const [c] = labelColor(name);
  return `<span class="avatar" style="background:${c}" title="${esc(name)}">${esc(initials(name))}</span>`;
}
// Fälligkeits-Badge (rot, wenn überfällig).
function dueBadge(t) {
  if (!t.faellig) return '';
  return `<span class="due${isOverdue(t) ? ' over' : ''}">📅 ${esc(fmtD(t.faellig))}</span>`;
}

// Live-Vorschau der Beschreibung (gleiches sicheres Markdown wie Kommentare).
function updateDescPreview() {
  const p = $('descPreview');
  if (!p) return;
  const v = ($('f_beschreibung').value || '').trim();
  if (!v || !/[*_`#\-]/.test(v)) { p.style.display = 'none'; p.innerHTML = ''; return; }
  p.style.display = '';
  p.innerHTML = `<div class="mdprev-l">Vorschau</div><div class="md">${mdToHtml(v)}</div>`;
}

// Wie lange unangetastet? Ab 14 Tagen dezenter Hinweis (Trello „Card Aging").
const STALE_DAYS = 14;
function staleBadge(t) {
  if (!t || t.status === 'erledigt' || t.archiviert || !t.updated_at) return '';
  const d = Math.floor((Date.now() - Date.parse(t.updated_at)) / 864e5);
  if (!Number.isFinite(d) || d < STALE_DAYS) return '';
  return `<span class="ckbadge stale" title="Seit ${d} Tagen unverändert">💤 ${d} T.</span>`;
}

// Stabile ID für UI-erzeugte Listen-Einträge (Checkliste).
const uiId = () => (typeof crypto !== 'undefined' && crypto.randomUUID)
  ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Checklisten-Fortschritt als Badge „✓ 2/5".
function checklistBadge(t) {
  const l = t.checkliste || [];
  if (!l.length) return '';
  const done = l.filter(i => i.erledigt).length;
  return `<span class="ckbadge${done === l.length ? ' done' : ''}">✓ ${done}/${l.length}</span>`;
}

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// Toast mit Aktions-Button (z. B. „Rückgängig") — bleibt länger stehen.
function toastAction(msg, label, fn) {
  const el = $('toast');
  el.textContent = '';
  el.append(document.createTextNode(msg + ' '));
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'toast-btn'; btn.textContent = label;
  btn.onclick = () => { clearTimeout(toastTimer); el.classList.remove('show'); fn(); };
  el.append(btn);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 6000);
}

// Destruktive Aktion mit Rückgängig: vorher kompletten Bestand sichern (exportAll),
// bei „Rückgängig" 1:1 zurückspielen (importAll). Fenster = solange der Toast steht.
async function withUndo(msg, fn) {
  let dump = null;
  const warDemo = store.isDemo(), alteAnsichten = views;
  try { dump = await store.exportAll(); } catch (e) { console.error(e); }
  await fn();
  if (!dump) { toast(msg); return; }
  toastAction(msg, 'Rückgängig', async () => {
    try { await store.importAll(dump); store.setDemo(warDemo);
      views = alteAnsichten; setViews(views); fillViewSelect('');
      await refresh(); toast('Wiederhergestellt.'); }
    catch (e) { toast('Wiederherstellen fehlgeschlagen.'); console.error(e); }
  });
}

// --- Liste -------------------------------------------------------------------

function cardHtml(t) {
  const st = find(STATUS, t.status);
  const ty = find(TYP, t.typ);
  const pr = PRIO[t.prioritaet] || PRIO.mittel;
  const labels = (t.labels || []).length
    ? t.labels.map(labelTag).join(' ')
    : '<span class="cv" style="color:var(--ink-soft)">—</span>';

  return `<div class="card" data-id="${esc(t.id)}">
    <div class="crow1">
      <span class="pill" style="background:${ty.soft};color:${ty.color}">${esc(ty.icon)} ${esc(ty.label)}</span>
      <span class="cv mono">${esc(ticketKey(t, projMap))}</span>
      ${staleBadge(t)}
      <span class="pill" style="background:${st.soft};color:${st.color}">${esc(st.label)}</span>
    </div>
    <div class="cname">${t.titel ? esc(t.titel) : '<span style="color:var(--ink-soft)">(ohne Titel)</span>'}</div>
    <div class="csub">${t.beschreibung ? esc(t.beschreibung) : '—'}</div>
    <div class="cfacts">
      <div><div class="cl">Priorität</div><div class="cv">${pill(pr.label, pr.soft, pr.color)}</div></div>
      <div><div class="cl">Zuständig</div><div class="cv">${t.zustaendig ? avatar(t.zustaendig) + ' ' + esc(t.zustaendig) : '—'}</div></div>
      ${t.faellig ? `<div><div class="cl">Fällig</div><div class="cv">${dueBadge(t)}</div></div>` : ''}
      ${t.betrag != null ? `<div><div class="cl">Betrag</div><div class="cv">${esc(fmtEuro(t.betrag))}</div></div>` : ''}
      ${(t.checkliste || []).length ? `<div><div class="cl">Checkliste</div><div class="cv">${checklistBadge(t)}</div></div>` : ''}
      ${(t.fotos || []).length ? `<div><div class="cl">Fotos</div><div class="cv">${fotoBadge(t)}</div></div>` : ''}
      ${t.wiederkehr ? `<div><div class="cl">Wiederkehr</div><div class="cv">${recurBadge(t)} ${esc(WIEDERKEHR_LABEL[t.wiederkehr] || t.wiederkehr)}</div></div>` : ''}
      ${t.schaetzung_sek ? `<div><div class="cl">Schätzung</div><div class="cv">${esc(fmtDur(t.schaetzung_sek))}</div></div>` : ''}
      ${isBlocked(t) ? `<div><div class="cl">Abhängigkeit</div><div class="cv">${blockBadge(t)}</div></div>` : ''}
      ${t.team_id && teamMap[t.team_id] ? `<div><div class="cl">Gruppe</div><div class="cv">${esc(teamMap[t.team_id].name)}${t.kategorie ? ' · ' + esc(t.kategorie) : ''}</div></div>` : ''}
      ${t.kunde_id && kundeMap[t.kunde_id] ? `<div class="cfull"><div class="cl">Kunde</div><div class="cv">${esc(kundeMap[t.kunde_id].kunde)}</div></div>` : ''}
      <div class="cfull"><div class="cl">Labels</div><div class="cv" style="display:flex;gap:6px;flex-wrap:wrap">${labels}</div></div>
    </div>
  </div>`;
}

// --- Kompakt-Liste: dichte, nach Projekt gruppierte Zeilen ---------
function ticketRowHtml(t) {
  const st = find(STATUS, t.status);
  const ty = find(TYP, t.typ);
  const pr = PRIO[t.prioritaet] || PRIO.mittel;
  const kunde = t.kunde_id && kundeMap[t.kunde_id] ? kundeMap[t.kunde_id].kunde : '';
  return `<div class="lrow" data-id="${esc(t.id)}">
    <span class="ldot" style="background:${ty.color}" title="${esc(ty.label)}"></span>
    <span class="lnr mono">${esc(ticketKey(t, projMap))}</span>
    <span class="ltitle">${t.titel ? esc(t.titel) : '<span style="color:var(--ink-soft)">(ohne Titel)</span>'}</span>
    <span class="lkunde">${kunde ? esc(kunde) : '—'}</span>
    <span class="lzu">${t.zustaendig ? avatar(t.zustaendig) : ''}</span>
    ${staleBadge(t)}
    <span class="pill lprio" style="background:${pr.soft};color:${pr.color}">${esc(pr.label)}</span>
    <span class="pill lstatus" style="background:${st.soft};color:${st.color}">${esc(st.label)}</span>
  </div>`;
}
function ticketListHtml(list) {
  const groups = new Map();
  for (const t of list) {
    const k = t.projekt_id || '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const ordered = [...groups.entries()].sort((a, b) =>
    String((projMap[a[0]] || {}).key || 'zzz').localeCompare(String((projMap[b[0]] || {}).key || 'zzz'), 'de'));
  return ordered.map(([pid, rows]) => {
    const p = projMap[pid];
    const name = p ? `${esc(p.key)} · ${esc(p.name)}` : 'Ohne Projekt';
    return `<div class="lsection"><div class="lgroup"><span class="lgname">${name}</span><span class="lgcount">${rows.length}</span></div>${rows.map(ticketRowHtml).join('')}</div>`;
  }).join('');
}

// Aktive Filter als Chips (sichtbar + einzeln abwählbar) — moderner als versteckte Dropdowns.
const CHIP_DEFS = {
  q:       { el: 'search',   label: v => `Suche: „${v}"` },
  status:  { el: 'fStatus',  label: v => 'Status: ' + find(STATUS, v).label },
  typ:     { el: 'fTyp',     label: v => 'Typ: ' + find(TYP, v).label },
  prio:    { el: 'fPrio',    label: v => 'Priorität: ' + ((PRIO[v] || {}).label || v) },
  zust:    { el: 'fZust',    label: v => 'Zuständig: ' + v },
  label:   { el: 'fLabel',   label: v => 'Label: ' + v },
  kunde:   { el: 'fKunde',   label: v => 'Kunde: ' + ((kundeMap[v] || {}).kunde || v) },
  sprint:  { el: 'fSprint',  label: v => 'Sprint: ' + (v === '__none__' ? 'ohne Sprint' : ((sprints.find(s => s.id === v) || {}).name || v)) },
  faellig: { el: 'fFaellig', label: v => 'Fälligkeit: ' + ({ overdue: 'überfällig', has: 'mit Termin', none: 'ohne Termin' }[v] || v) },
};
function renderFilterChips() {
  const host = $('filterChips');
  if (!host) return;
  const active = FILTER_KEYS.filter(k => filter[k]);
  if (!active.length) { host.innerHTML = ''; host.style.display = 'none'; return; }
  host.style.display = '';
  host.innerHTML = active.map(k =>
    `<button type="button" class="fchip" data-k="${k}" title="Filter entfernen">${esc(CHIP_DEFS[k].label(filter[k]))}<span class="fchip-x">✕</span></button>`).join('')
    + (active.length > 1 ? '<button type="button" class="fchip fchip-clear" data-k="__all__">Alle Filter löschen</button>' : '');
  host.querySelectorAll('.fchip').forEach(b => b.onclick = () => {
    const clear = key => { filter[key] = ''; const el = $(CHIP_DEFS[key].el); if (el) el.value = ''; };
    if (b.dataset.k === '__all__') FILTER_KEYS.forEach(clear); else clear(b.dataset.k);
    render();
  });
}

function applyTicketLayoutBtns() {
  const host = $('ticketLayoutToggle');
  if (!host) return;
  host.querySelectorAll('button[data-layout]').forEach(b => b.classList.toggle('active', b.dataset.layout === ticketLayout));
}

function render() {
  renderFilterChips();
  const pool = archivMode ? archivTickets : tickets;
  const shown = sortByKey(filterTickets(pool, projMap, { ...filter, today: todayStr() }), projMap);
  const host = $('cards');

  if (!pool.length) {
    host.innerHTML = archivMode
      ? '<div class="empty"><div class="big">Archiv ist leer</div>Erledigte Tickets lassen sich im Detail archivieren.</div>'
      : '<div class="empty"><div class="big">Noch keine Tickets</div>Lege ein Ticket an, um zu starten — oder sieh dir die App mit Beispieldaten an.<div class="empty-act"><button type="button" class="btn ghost js-demo-laden">Demo laden</button></div></div>';
  } else if (!shown.length) {
    host.innerHTML = '<div class="empty"><div class="big">Keine Treffer</div>Kein Ticket passt zu Suche &amp; Filter.</div>';
  } else {
    host.innerHTML = ticketLayout === 'list' ? ticketListHtml(shown) : shown.map(cardHtml).join('');
  }
  host.classList.toggle('list', ticketLayout === 'list');
  host.classList.toggle('bulk', bulkMode);
  if (bulkMode) host.querySelectorAll('.card, .lrow').forEach(c => c.classList.toggle('selected', bulkSel.has(c.dataset.id)));

  const at = $('archivToggle');
  if (at) {
    at.classList.toggle('active', archivMode);
    at.textContent = archivMode ? `🗄 ${archivTickets.length}` : '🗄';
    at.title = archivMode ? 'Zurück zu den aktiven Tickets' : `Archiv anzeigen (${archivTickets.length})`;
  }
  $('ticketSub').textContent = archivMode
    ? `Archiv: ${shown.length === pool.length ? pool.length : shown.length + ' von ' + pool.length} Tickets`
    : (shown.length === pool.length
      ? `${pool.length} ${pool.length === 1 ? 'Ticket' : 'Tickets'}`
      : `${shown.length} von ${pool.length} Tickets`);
}

// --- Dashboard: Kachel-Startseite, buendelt mehrere Module ----
const DASH_MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
function dashTicketMini(x) {
  return `<div class="bmini" data-id="${esc(x.id)}"><span class="bm-nr mono">${esc(ticketKey(x, projMap))}</span><span class="bm-t">${x.titel ? esc(x.titel) : '—'}</span></div>`;
}
function renderDashboard() {
  const host = $('dashboardBody');
  if (!host) return;
  const t = todayStr();
  const active = tickets.filter(x => x.status !== 'erledigt');
  const overdueT = tickets.filter(isOverdue);
  const spr = activeSprint();
  const sprTickets = spr ? tickets.filter(x => x.sprint_id === spr.id) : [];
  const sprDone = sprTickets.filter(x => x.status === 'erledigt').length;

  const kpis = [
    ['Tickets aktiv', active.length, ''],
    ['Kunden gesamt', kunden.length, ''],
    ['Überfällig', overdueT.length, overdueT.length ? 'red' : ''],
    ['Sprint-Fortschritt', spr ? `${sprDone} / ${sprTickets.length}` : '–', ''],
  ];
  const kpiHtml = kpis.map(([l, v, cls]) =>
    `<div class="bento-kpi"><div class="bk-l">${esc(l)}</div><div class="bk-n ${cls}">${esc(String(v))}</div></div>`).join('');

  const boardPool = spr ? sprTickets : active;
  const boardCols = ['todo', 'in_arbeit', 'blockiert'].map(cid => {
    const s = find(STATUS, cid);
    const all = boardPool.filter(x => x.status === cid);
    const cards = all.slice(0, 3).map(dashTicketMini).join('') || '<div class="bm-empty">—</div>';
    return `<div class="bcol"><div class="bcol-h"><span class="bcol-t" style="color:${s.color}">${esc(s.label)}</span><span class="bcol-c">${all.length}</span></div>${cards}</div>`;
  }).join('');

  // Kundennahe Kacheln (Heute-To-dos, Kunden-Status) nur für Customer Success — konsistent
  // zur Kunden-Sperre. Für Nicht-CS werden die Daten gar nicht erst in den DOM gerendert.
  const canKunden = currentUserCanSeeKunden();
  const csHint = '<div class="bli"><div class="bli-t">Nur für Customer Success sichtbar</div></div>';
  let heuteHtml, kStatusHtml;
  if (!canKunden) {
    heuteHtml = csHint; kStatusHtml = csHint;
  } else {
    const overdueK = kunden.filter(k => k.naechster && k.naechster < t && k.status !== 'live')
      .sort((a, b) => a.naechster.localeCompare(b.naechster)).slice(0, 2);
    const todoToday = [];
    kunden.forEach(k => (k.todos || []).forEach(td => { if (!td.erledigt && td.faellig && td.faellig <= t) todoToday.push({ k, td }); }));
    const heuteRows = [
      ...overdueK.map(k => `<div class="bli over"><div class="bli-t">${esc(k.kunde)} · überfällig</div><div class="bli-s">${esc((find(KUNDE_STATUS, k.status) || {}).label || '')}${k.verantwortlich ? ' · ' + esc(k.verantwortlich) : ''}</div></div>`),
      ...todoToday.slice(0, 3).map(({ k, td }) => `<div class="bli"><div class="bli-t">○ ${esc(td.text)}</div><div class="bli-s">${esc(k.kunde)}${td.faellig ? ' · fällig ' + esc(fmtD(td.faellig)) : ''}</div></div>`),
    ];
    heuteHtml = heuteRows.length ? heuteRows.join('') : '<div class="bli"><div class="bli-t">Alles erledigt 🎉</div></div>';
    kStatusHtml = kunden.slice(0, 5).map(k => {
      const ks = find(KUNDE_STATUS, k.status);
      const amp = AMPEL.find(a => a.id === k.ampel);
      return `<div class="bkrow"><span class="bk-amp" style="background:${amp ? amp.color : 'var(--line)'}"></span><span class="bk-name">${esc(k.kunde)}</span><span class="pill" style="background:${ks.soft};color:${ks.color}">${esc(ks.label)}</span></div>`;
    }).join('') || '<div class="bli">Noch keine Kunden</div>';
  }

  const now = new Date(t + 'T00:00:00');
  const y = now.getFullYear(), m = now.getMonth(), todayD = now.getDate();
  const startDow = (new Date(y, m, 1).getDay() + 6) % 7;
  const dim = new Date(y, m + 1, 0).getDate();
  const mp = `${y}-${String(m + 1).padStart(2, '0')}`;
  const dueDays = new Set();
  tickets.forEach(x => { if (x.faellig && x.faellig.startsWith(mp)) dueDays.add(+x.faellig.slice(8, 10)); });
  const dueCount = tickets.filter(x => x.faellig && x.faellig.startsWith(mp)).length;
  let cells = '';
  for (let i = 0; i < startDow; i++) cells += '<span class="cal-d empty"></span>';
  for (let d = 1; d <= dim; d++) cells += `<span class="cal-d ${d === todayD ? 'today' : ''} ${dueDays.has(d) ? 'due' : ''}">${d}</span>`;
  const calHtml = `<div class="cal-dow">${['M', 'D', 'M', 'D', 'F', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-grid">${cells}</div><div class="cal-foot">${dueCount} Tickets mit Fälligkeit im ${DASH_MON[m]}</div>`;

  host.innerHTML =
    `<div class="bento-kpis">${kpiHtml}</div>` +
    `<div class="bento-grid">
      <div class="bpanel bp-board"><div class="bp-h" data-goto="board">Board${spr ? ' · ' + esc(spr.name) : ''}<span class="bp-go">→</span></div><div class="bmini-cols">${boardCols}</div></div>
      <div class="bpanel"><div class="bp-h" data-goto="heute">Heute<span class="bp-go">→</span></div><div class="bli-list">${heuteHtml}</div></div>
      <div class="bpanel"><div class="bp-h" data-goto="kundenliste">Kunden · Status<span class="bp-go">→</span></div><div class="bk-list">${kStatusHtml}</div></div>
      <div class="bpanel bp-cal"><div class="bp-h" data-goto="kalender">Kalender · ${DASH_MON[m]}<span class="bp-go">→</span></div>${calHtml}</div>
    </div>`;
}

function fillFilters() {
  $('fStatus').innerHTML = '<option value="">Alle Status</option>' +
    STATUS.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');

  const zust = [...new Set(tickets.map(t => t.zustaendig).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  $('fZust').innerHTML = '<option value="">Alle Zuständigen</option>' +
    zust.map(z => `<option value="${esc(z)}">${esc(z)}</option>`).join('');

  const labels = [...new Set(tickets.flatMap(t => t.labels || []))]
    .sort((a, b) => a.localeCompare(b));
  $('fLabel').innerHTML = '<option value="">Alle Labels</option>' +
    labels.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');

  $('fTyp').innerHTML = '<option value="">Alle Typen</option>' +
    TYP.map(x => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  $('fPrio').innerHTML = '<option value="">Alle Prioritäten</option>' +
    Object.entries(PRIO).sort((a, b) => a[1].rank - b[1].rank)
      .map(([id, p]) => `<option value="${esc(id)}">${esc(p.label)}</option>`).join('');
  $('fKunde').innerHTML = '<option value="">Alle Kunden</option>' +
    kunden.map(k => `<option value="${esc(k.id)}">${esc(k.kunde) || '(ohne Name)'}</option>`).join('');
  $('fSprint').innerHTML = '<option value="">Alle Sprints</option><option value="__none__">Ohne Sprint</option>' +
    sprints.map(sp => `<option value="${esc(sp.id)}">${esc(sp.name) || '(ohne Name)'}</option>`).join('');

  // Aktuelle Filterauswahl wiederherstellen; verschwundene Option → Filter zurücksetzen.
  for (const [sel, key] of [['fStatus', 'status'], ['fTyp', 'typ'], ['fPrio', 'prio'], ['fZust', 'zust'],
    ['fLabel', 'label'], ['fKunde', 'kunde'], ['fSprint', 'sprint'], ['fFaellig', 'faellig']]) {
    const el = $(sel);
    el.value = filter[key];
    if (el.value !== filter[key]) { filter[key] = ''; el.value = ''; }
  }
}

// --- Gespeicherte Ansichten --------------------------------------------

const FILTER_KEYS = ['q', 'status', 'zust', 'label', 'typ', 'prio', 'faellig', 'kunde', 'sprint'];

function fillViewSelect(selected) {
  $('viewSelect').innerHTML = '<option value="">Ansicht …</option>' +
    views.map(v => `<option value="${esc(v.name)}"${v.name === selected ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
}

function applyView(name) {
  const v = views.find(x => x.name === name);
  if (!v) return;
  const src = v.filter || {};   // robust gegen kaputten/extern manipulierten gespeicherten Wert
  for (const k of FILTER_KEYS) filter[k] = src[k] || '';
  $('search').value = filter.q;
  fillFilters();
  render();
}

function saveCurrentView() {
  const name = (prompt('Name der Ansicht:') || '').trim();
  if (!name) return;
  const snap = {};
  for (const k of FILTER_KEYS) snap[k] = filter[k] || '';
  const i = views.findIndex(v => v.name === name);
  if (i >= 0) views[i] = { name, filter: snap }; else views.push({ name, filter: snap });
  setViews(views);
  fillViewSelect(name);
  toast('Ansicht gespeichert.');
}

function deleteCurrentView() {
  const name = $('viewSelect').value;
  if (!name) { toast('Keine Ansicht gewählt.'); return; }
  views = views.filter(v => v.name !== name);
  setViews(views);
  fillViewSelect('');
  toast('Ansicht gelöscht.');
}

// --- Bulk-Edit / Mehrfachauswahl ---------------------------------------

function fillBulkSelects() {
  $('bulkStatus').innerHTML = '<option value="">Status …</option>' +
    STATUS.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
  $('bulkPrio').innerHTML = '<option value="">Priorität …</option>' +
    Object.entries(PRIO).sort((a, b) => a[1].rank - b[1].rank).map(([id, p]) => `<option value="${esc(id)}">${esc(p.label)}</option>`).join('');
  $('bulkSprint').innerHTML = '<option value="">Sprint …</option><option value="__none__">(kein Sprint)</option>' +
    sprints.map(sp => `<option value="${esc(sp.id)}">${esc(sp.name) || '(ohne Name)'}</option>`).join('');
}
function updateBulkBar() {
  $('bulkCount').textContent = `${bulkSel.size} ausgewählt`;
  const ba = $('bulkArchive');
  if (ba) ba.textContent = archivMode ? 'Wiederherstellen' : 'Archivieren';
}
function setBulkMode(on) {
  bulkMode = on;
  bulkSel.clear();
  $('bulkBar').style.display = on ? '' : 'none';
  $('bulkToggle').classList.toggle('active', on);
  if (on) { fillBulkSelects(); $('bulkStatus').value = ''; $('bulkPrio').value = ''; $('bulkZust').value = ''; $('bulkSprint').value = ''; }
  updateBulkBar();
  render();
}
function toggleSelect(id) {
  if (bulkSel.has(id)) bulkSel.delete(id); else bulkSel.add(id);
  const card = $('cards').querySelector(`[data-id="${id}"]`);
  if (card) card.classList.toggle('selected', bulkSel.has(id));
  updateBulkBar();
}
async function bulkApply() {
  const ids = [...bulkSel];
  if (!ids.length) { toast('Nichts ausgewählt.'); return; }
  const status = $('bulkStatus').value, prio = $('bulkPrio').value, zust = $('bulkZust').value.trim(), sprint = $('bulkSprint').value;
  if (!status && !prio && !zust && !sprint) { toast('Keine Änderung gewählt.'); return; }
  const btn = $('bulkApply'); btn.disabled = true;
  try {
    for (const id of ids) {
      const t = await store.getTicket(id);
      if (!t) continue;
      const patch = {};
      if (prio) patch.prioritaet = prio;
      if (zust) patch.zustaendig = zust;
      if (sprint) patch.sprint_id = sprint === '__none__' ? null : sprint;
      if (Object.keys(patch).length) await store.saveTicket({ ...t, ...patch });
      if (status) await store.moveTicket(id, { status });   // Statuswechsel IMMER über moveTicket (Transition-Log)
    }
    bulkSel.clear();
    await refresh();
    updateBulkBar();
    toast(`${ids.length} Ticket(s) aktualisiert.`);
  } catch (e) { toast('Sammelaktion fehlgeschlagen.'); console.error(e); }
  finally { btn.disabled = false; }
}
async function bulkDelete() {
  const ids = [...bulkSel];
  if (!ids.length) { toast('Nichts ausgewählt.'); return; }
  if (!confirm(`${ids.length} Ticket(s) wirklich löschen? Kommentare, Worklogs und Verlauf werden mitgelöscht.`)) return;
  try {
    await withUndo(`${ids.length} Ticket(s) gelöscht.`, async () => {
      for (const id of ids) await store.deleteTicket(id);
    });
    bulkSel.clear();
    await refresh();
    updateBulkBar();
  } catch (e) { toast('Löschen fehlgeschlagen.'); console.error(e); }
}

// Bulk: Auswahl archivieren (bzw. im Archiv: wiederherstellen).
async function bulkArchive() {
  const ids = [...bulkSel];
  if (!ids.length) { toast('Nichts ausgewählt.'); return; }
  const toArch = !archivMode;
  try {
    await withUndo(`${ids.length} Ticket(s) ${toArch ? 'archiviert' : 'wiederhergestellt'}.`, async () => {
      for (const id of ids) {
        const t = await store.getTicket(id);
        if (t) await store.saveTicket({ ...t, archiviert: toArch });
      }
    });
    bulkSel.clear();
    await refresh();
    updateBulkBar();
  } catch (e) { toast('Archivieren fehlgeschlagen.'); console.error(e); }
}

// --- Aktivitätsverlauf am Ticket ---------------------------------------

// Vollständiger Aktivitäts-Verlauf: bündelt vorhandene Daten (erstellt, Statuswechsel,
// Zeitbuchungen, Kommentare, Anhänge/Fotos) chronologisch — neueste zuerst.
function renderActivity(t, kom) {
  const host = $('activityListe');
  if (!host || !t) return;
  const ev = [];
  if (t.created_at) ev.push({ at: t.created_at, ic: '✨', html: 'Ticket erstellt', by: '' });
  transitions.filter(x => x.ticket_id === t.id).forEach(tr => {
    const von = find(STATUS, tr.von), nach = find(STATUS, tr.nach);
    ev.push({ at: tr.at, ic: '🔄', html: `${pill(von.label, von.soft, von.color)} → ${pill(nach.label, nach.soft, nach.color)}`, by: tr.by || '' });
  });
  worklogs.filter(w => w.ticket_id === t.id).forEach(w =>
    ev.push({ at: w.created_at, ic: '⏱', html: `${esc(fmtDur(w.sekunden))} gebucht${w.kommentar ? ' · ' + esc(w.kommentar) : ''}`, by: w.by || '' }));
  (kom || []).forEach(k => {
    const txt = (k.text || '').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
    ev.push({ at: k.created_at, ic: '💬', html: 'Kommentar: ' + esc(txt.slice(0, 70)) + (txt.length > 70 ? '…' : ''), by: k.by || '' });
  });
  (t.anhaenge || []).forEach(a => ev.push({ at: a.at, ic: '📎', html: 'Anhang: ' + esc(a.name || ''), by: '' }));
  (t.fotos || []).forEach(f => ev.push({ at: f.at, ic: '🖼', html: 'Foto: ' + esc(f.name || ''), by: '' }));
  if (!ev.length) { host.innerHTML = '<div class="sub">Noch keine Aktivität.</div>'; return; }
  ev.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  host.innerHTML = ev.map(e =>
    `<div class="actrow"><span class="act-ic">${e.ic}</span><span class="wl-note">${e.html}</span><span class="act-meta">${e.by ? esc(e.by) + ' · ' : ''}${esc(fmtDate(e.at))}</span></div>`).join('');
}

// --- Abhängigkeiten / Blocker ------------------------------------------

function renderBlockers() {
  const t = currentTicket;
  if (!t) return;
  const bl = t.blockiert_von || [];
  $('blockerChips').innerHTML = bl.length ? bl.map(id => {
    const b = ticketMap[id];
    const lbl = b ? `${ticketKey(b, projMap)} · ${b.titel || '—'}` : '(gelöscht)';
    const done = b && b.status === 'erledigt';
    return `<span class="blockchip${done ? ' done' : ''}">${esc(lbl)}<button class="bl-del" data-id="${esc(id)}" title="Entfernen">✕</button></span>`;
  }).join('') : '<span class="sub">—</span>';
  $('f_blocker').innerHTML = '<option value="">Ticket wählen …</option>' +
    tickets.filter(x => x.id !== t.id && !bl.includes(x.id))
      .map(x => `<option value="${esc(x.id)}">${esc(ticketKey(x, projMap))} · ${esc(x.titel || '—')}</option>`).join('');
  const blocks = t.id ? tickets.filter(x => (x.blockiert_von || []).includes(t.id)) : [];
  $('blocksList').textContent = blocks.length ? 'Blockiert: ' + blocks.map(x => ticketKey(x, projMap)).join(', ') : '';
}
function addBlocker() {
  const id = $('f_blocker').value;
  if (!id || !currentTicket || id === currentTicket.id) return;
  if ((currentTicket.blockiert_von || []).includes(id)) return;
  currentTicket.blockiert_von = [...(currentTicket.blockiert_von || []), id];
  renderBlockers();
}
function removeBlocker(id) {
  if (!currentTicket) return;
  currentTicket.blockiert_von = (currentTicket.blockiert_von || []).filter(x => x !== id);
  renderBlockers();
}

// --- Board (Kanban) ----------------------------------------------------------

function boardCardHtml(t) {
  const ty = find(TYP, t.typ);
  const pr = PRIO[t.prioritaet] || PRIO.mittel;
  const labels = (t.labels || []).map(labelTag).join(' ');
  const cover = (t.fotos || []).length ? `<div class="bcard-cover"><img src="${t.fotos[0].data}" alt=""></div>` : '';
  return `<div class="bcard" data-id="${esc(t.id)}">
    ${cover}
    <div class="bcard-top">
      <span style="color:${ty.color}" title="${esc(ty.label)}">${esc(ty.icon)}</span>
      <span class="cv mono">${esc(ticketKey(t, projMap))}</span>
      <span class="pill" style="background:${pr.soft};color:${pr.color};margin-left:auto">${esc(pr.label)}</span>
    </div>
    <div class="bcard-title">${t.titel ? esc(t.titel) : '(ohne Titel)'}</div>
    ${labels ? `<div class="bcard-labels">${labels}</div>` : ''}
    <div class="bcard-foot">
      <span class="bcard-meta">${dueBadge(t)}${checklistBadge(t)}${fotoBadge(t)}${anhangBadge(t)}${recurBadge(t)}${blockBadge(t)}${staleBadge(t)}${t.betrag != null ? `<span class="bcard-betrag">${esc(fmtEuro(t.betrag))}</span>` : ''}</span>
      ${t.zustaendig ? avatar(t.zustaendig) : ''}
    </div>
  </div>`;
}

function renderBoard() {
  // Filter-Selects (Projekt + Gruppe + Spalten-Gruppierung) füllen.
  $('boardProj').innerHTML = projektOptionsHtml(projektFilter, true);
  $('boardProj').value = projektFilter;
  $('boardTeam').innerHTML = '<option value="">Alle Gruppen</option>' +
    teams.map(tm => `<option value="${esc(tm.id)}">${esc(tm.name) || '(ohne Name)'}</option>`).join('');
  $('boardTeam').value = boardTeamFilter;
  $('boardGroup').value = boardGroup;
  $('boardSwim').value = boardSwim;
  $('boardBg').value = boardBg;
  applyBoardBg();

  // Basis: Tickets nach Projekt + Gruppe.
  let base = tickets;
  if (projektFilter) base = base.filter(t => t.projekt_id === projektFilter);
  if (boardTeamFilter) base = base.filter(t => t.team_id === boardTeamFilter);

  // Modus „Bereich": Spalten = Bereiche der gewählten Gruppe (Feintriage-Board).
  if (boardGroup === 'bereich') { renderBoardBereich(base); return; }

  // Modus „Status" (Standard). Gruppe gewählt → ganze Gruppe (kein Sprint-Filter);
  // sonst projektbezogene Aktiv-Sprint-Logik.
  let act = null, boardTickets, prefix = '';
  if (boardTeamFilter) {
    boardTickets = base;
    prefix = `${teamName(boardTeamFilter)} · `;
  } else if (projektFilter) {
    const p = projMap[projektFilter];
    act = sprints.find(s => s.projekt_id === projektFilter && s.status === 'aktiv') || null;
    boardTickets = act ? base.filter(t => t.sprint_id === act.id) : base;
    prefix = `${p ? (p.key || p.name || '?') : '?'} · `;
  } else {
    act = activeSprint();
    boardTickets = act ? base.filter(t => t.sprint_id === act.id) : base;
  }
  const range = act && (act.start || act.ende) ? ` (${fmtD(act.start)} – ${fmtD(act.ende)})` : '';
  $('boardSub').textContent = prefix + (boardTeamFilter
    ? 'Alle Tickets der Gruppe'
    : (act ? `Aktiver Sprint: ${act.name || '(ohne Name)'}${range}`
           : (projektFilter ? 'Kein aktiver Sprint — alle Tickets des Projekts' : 'Kein aktiver Sprint — alle Tickets')));

  // Swimlanes: Tickets zusätzlich nach Zuständig/Kunde/Projekt in Zeilen gruppieren.
  if (boardSwim !== 'none') { renderBoardSwimlanes(boardTickets); return; }
  $('board').classList.remove('swim');

  $('board').innerHTML = STATUS.map(s => {
    const col = boardTickets
      .filter(t => t.status === s.id)
      .sort((a, b) => (a.reihenfolge - b.reihenfolge) || (a.nr - b.nr));
    const cards = col.length
      ? col.map(boardCardHtml).join('')
      : '<div class="bcol-empty">—</div>';
    // WIP-Limit (optional): Count als „n / Limit"; über Limit → rot markiert.
    const hasWip = typeof s.wip === 'number';
    const over = hasWip && col.length > s.wip;
    const countText = hasWip ? `${col.length} / ${s.wip}` : `${col.length}`;
    const countTitle = hasWip ? ` title="WIP-Limit: ${s.wip}"` : '';
    return `<div class="bcol${over ? ' over' : ''}" data-status="${esc(s.id)}">
      <div class="bcol-head">
        <span class="pill" style="background:${s.soft};color:${s.color}">${esc(s.label)}</span>
        <span class="bcol-count${over ? ' over' : ''}"${countTitle}>${countText}</span>
      </div>
      <div class="bcol-body" data-status="${esc(s.id)}">${cards}</div>
      <button class="bcol-add" type="button" data-status="${esc(s.id)}">+ Karte</button>
    </div>`;
  }).join('');
  bindBoardSortable(onDrop, true);
}

// Quick-Add (Trello-Stil): unten in der Spalte Titel tippen → Ticket direkt im
// richtigen Status/Sprint/Projekt anlegen. Enter = anlegen, Esc = abbrechen.
function openQuickAdd(btn) {
  const status = btn.dataset.status;
  const wrap = document.createElement('div');
  wrap.className = 'bcol-addform';
  wrap.innerHTML = '<input class="bcol-addinput" placeholder="Titel … (Enter)" maxlength="200">';
  btn.replaceWith(wrap);
  const inp = wrap.querySelector('input');
  inp.focus();
  inp.addEventListener('keydown', async e => {
    if (e.key === 'Escape') { renderBoard(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const titel = inp.value.trim();
    if (!titel) return;
    inp.disabled = true;
    try { await quickAddTicket(titel, status); await refresh(); }
    catch (err) { toast('Anlegen fehlgeschlagen.'); console.error(err); renderBoard(); }
  });
  inp.addEventListener('blur', () => { if (!inp.disabled && !inp.value.trim()) renderBoard(); });
}
async function quickAddTicket(titel, status) {
  // Kontext wie das Board: gewähltes Projekt bzw. aktiver Sprint bestimmen Ziel.
  let act = projektFilter
    ? (sprints.find(s => s.projekt_id === projektFilter && s.status === 'aktiv') || null)
    : activeSprint();
  let projekt_id = projektFilter || (act ? act.projekt_id : null) || (Object.values(projMap)[0] || {}).id || null;
  if (!projekt_id) { toast('Bitte zuerst ein Projekt anlegen.'); return; }
  const sprint_id = (act && act.projekt_id === projekt_id && !boardTeamFilter) ? act.id : null;
  const t = await store.saveTicket({ projekt_id, titel, sprint_id, team_id: boardTeamFilter || null });
  if (status && status !== 'backlog') await store.moveTicket(t.id, { status });   // Transition schreiben
  toast(`Ticket angelegt: ${titel}`);
}

// Swimlanes: Tickets in Zeilen nach Zuständig/Kunde/Projekt gruppieren, je Zeile die
// Status-Spalten. Drag setzt weiterhin nur den Status (Lane = Feldwert, bleibt erhalten).
const SWIM_LABEL = { zustaendig: 'Zuständig', kunde: 'Kunde', projekt: 'Projekt' };
function swimGroupKey(t) {
  if (boardSwim === 'kunde') return (kundeMap[t.kunde_id] || {}).kunde || '';
  if (boardSwim === 'projekt') { const p = projMap[t.projekt_id]; return p ? (p.key || p.name || '') : ''; }
  return t.zustaendig || '';
}
function renderBoardSwimlanes(boardTickets) {
  $('board').classList.add('swim');
  const groups = new Map();
  for (const t of boardTickets) {
    const k = swimGroupKey(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const keys = [...groups.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b, 'de')));
  if (!keys.length) {
    $('board').innerHTML = '<div class="empty"><div class="big">Keine Tickets</div></div>';
    bindBoardSortable(onDrop, true);
    return;
  }
  $('board').innerHTML = keys.map(k => {
    const lane = groups.get(k);
    const cols = STATUS.map(s => {
      const col = lane.filter(t => t.status === s.id).sort((a, b) => (a.reihenfolge - b.reihenfolge) || (a.nr - b.nr));
      const cards = col.length ? col.map(boardCardHtml).join('') : '<div class="bcol-empty">—</div>';
      return `<div class="bcol" data-status="${esc(s.id)}">
        <div class="bcol-head"><span class="pill" style="background:${s.soft};color:${s.color}">${esc(s.label)}</span><span class="bcol-count">${col.length}</span></div>
        <div class="bcol-body" data-status="${esc(s.id)}">${cards}</div></div>`;
    }).join('');
    const head = (boardSwim === 'zustaendig' && k) ? `${avatar(k)} ${esc(k)}` : esc(k || `(ohne ${SWIM_LABEL[boardSwim] || ''})`);
    return `<div class="swimlane"><div class="swim-h"><span class="swim-name">${head}</span><span class="swim-c">${lane.length}</span></div><div class="swim-cols">${cols}</div></div>`;
  }).join('');
  bindBoardSortable(onDrop, true);
}

// Bereich-Modus: Spalten = Bereiche der gewählten Gruppe; Drag setzt die Kategorie.
// Editierbar nur für Mitglieder der Gruppe (Feintriage) — sonst Lesemodus.
function renderBoardBereich(base) {
  $('board').classList.remove('swim');
  if (!boardTeamFilter) {
    $('boardSub').textContent = 'Für „Spalten: Bereich" bitte oben eine Gruppe wählen.';
    $('board').innerHTML = '<div class="empty"><div class="big">Keine Gruppe gewählt</div>Wähle eine Gruppe — ihre Bereiche werden zu Spalten.</div>';
    bindBoardSortable(onDropBereich, false);
    return;
  }
  const team = teamMap[boardTeamFilter];
  const member = isMemberOfTeam(boardTeamFilter);
  const cols = [...(team ? team.bereiche : []), ''];   // '' = (offen)
  $('boardSub').textContent = `${teamName(boardTeamFilter)} · Spalten = Bereiche${member ? '' : ' (nur lesen — kein Mitglied)'}`;
  $('board').innerHTML = cols.map(b => {
    const col = base.filter(t => (t.kategorie || '') === b).sort((a, b2) => (a.nr - b2.nr));
    const cards = col.length ? col.map(boardCardHtml).join('') : '<div class="bcol-empty">—</div>';
    const label = b || '(offen)';
    return `<div class="bcol" data-bereich="${esc(b)}">
      <div class="bcol-head">
        <span class="pill" style="background:var(--grey-soft);color:var(--grey)">${esc(label)}</span>
        <span class="bcol-count">${col.length}</span>
      </div>
      <div class="bcol-body" data-bereich="${esc(b)}">${cards}</div>
    </div>`;
  }).join('');
  bindBoardSortable(onDropBereich, member);
}

// --- Drag & Drop (SortableJS) -----------------------

let boardSortables = [];
let boardBusy = false;

// Nach jedem renderBoard neu binden (innerHTML ersetzt die Spalten-Elemente).
// onEnd = Handler je Modus; enabled=false → kein Drag (Lesemodus).
function bindBoardSortable(onEnd, enabled) {
  boardSortables.forEach(s => { try { s.destroy(); } catch { /* schon weg */ } });
  boardSortables = [];
  if (!enabled || typeof Sortable === 'undefined') return;
  document.querySelectorAll('#board .bcol-body').forEach(ul => {
    boardSortables.push(new Sortable(ul, {
      group: 'board',
      draggable: '.bcard',
      animation: 150,
      delay: 100,
      delayOnTouchOnly: true,        // Touch: erst nach kurzem Halten ziehen (Scroll bleibt möglich)
      ghostClass: 'bcard-ghost',
      chosenClass: 'bcard-chosen',
      onEnd,
    }));
  });
}

// Bereich-Modus: Karte in eine Bereich-Spalte ziehen → kategorie setzen (kein Status/Reihenfolge).
async function onDropBereich(evt) {
  if (boardBusy) return;
  boardBusy = true;
  const id = evt.item.dataset.id;
  const bereich = evt.to.dataset.bereich || '';
  try {
    const t = await store.getTicket(id);
    if (t && (t.kategorie || '') !== bereich) await store.saveTicket({ ...t, kategorie: bereich });
    await refresh();
    toast(`Bereich: ${bereich || '(offen)'}`);
  } catch (e) {
    toast('Verschieben fehlgeschlagen.');
    console.error(e);
    await refresh();
  } finally {
    boardBusy = false;
  }
}

const colIds = ul => [...ul.querySelectorAll('.bcard')].map(c => c.dataset.id);

// Persistiert die Reihenfolge einer Spalte (reihenfolge = DOM-Index). Das verschobene
// Ticket (statusChangedId) bekommt zusätzlich den neuen Status → moveTicket schreibt die
// Transition; alle anderen nur reihenfolge (kein Statuswechsel, keine Transition).
async function persistBoardOrder(status, ids, statusChangedId) {
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id === statusChangedId) await store.moveTicket(id, { status, reihenfolge: i });
    else await store.moveTicket(id, { reihenfolge: i });
  }
}

async function onDrop(evt) {
  if (boardBusy) return;
  boardBusy = true;
  const id = evt.item.dataset.id;
  const toUl = evt.to, fromUl = evt.from;
  const crossed = fromUl !== toUl;
  try {
    await persistBoardOrder(toUl.dataset.status, colIds(toUl), crossed ? id : null);
    if (crossed) await persistBoardOrder(fromUl.dataset.status, colIds(fromUl), null);
    await refresh();                                   // kanonischer Stand aus dem Store
    if (crossed) toast(`Status: ${find(STATUS, toUl.dataset.status).label}`);
  } catch (e) {
    toast('Verschieben fehlgeschlagen.');
    console.error(e);
    await refresh();                                   // Board auf echten Stand zurücksetzen
  } finally {
    boardBusy = false;
  }
}

// --- Backlog (Tickets ohne Sprint) + Sprint-Verwaltung -----------------------

function renderSprints() {
  // Sprint-Form: Projekt-Auswahl (Default = aktueller Filter oder erstes Projekt).
  const sprintDefault = projektFilter || (Object.values(projMap)[0]?.id ?? '');
  $('sprintProj').innerHTML = projektOptionsHtml(sprintDefault, false);
  const host = $('sprintList');
  const shown = projektFilter ? sprints.filter(s => s.projekt_id === projektFilter) : sprints;
  if (!shown.length) {
    host.innerHTML = '<div class="sub" style="padding:2px 0">Noch keine Sprints — lege einen an, um Tickets zu planen.</div>';
    return;
  }
  host.innerHTML = shown.map(sp => {
    const count = tickets.filter(t => t.sprint_id === sp.id).length;
    const range = (sp.start || sp.ende) ? `${fmtD(sp.start)} – ${fmtD(sp.ende)}` : '—';
    const opts = ['geplant', 'aktiv', 'abgeschlossen']
      .map(st => `<option value="${st}"${sp.status === st ? ' selected' : ''}>${st}</option>`).join('');
    return `<div class="srow${sp.status === 'aktiv' ? ' active' : ''}">
      <span class="srow-name">${esc(sp.name) || '(ohne Name)'}</span>
      <span class="srow-range">${esc(range)}</span>
      <span class="srow-count">${count} ${count === 1 ? 'Ticket' : 'Tickets'}</span>
      <select class="filter srow-status" data-id="${esc(sp.id)}" title="Sprint-Status">${opts}</select>
      <button class="linktext srow-del" data-id="${esc(sp.id)}">Löschen</button>
    </div>`;
  }).join('');
}

function backlogRowHtml(t) {
  const st = find(STATUS, t.status);
  const ty = find(TYP, t.typ);
  const pr = PRIO[t.prioritaet] || PRIO.mittel;
  const labels = (t.labels || []).map(l => `<span class="ltag">${esc(l)}</span>`).join(' ');
  return `<div class="brow" data-id="${esc(t.id)}">
    <span style="color:${ty.color}" title="${esc(ty.label)}">${esc(ty.icon)}</span>
    <span class="cv mono">${esc(ticketKey(t, projMap))}</span>
    <span class="brow-title">${t.titel ? esc(t.titel) : '(ohne Titel)'}</span>
    <span class="brow-labels">${labels}</span>
    ${pill(pr.label, pr.soft, pr.color)}
    ${pill(st.label, st.soft, st.color)}
    <span class="brow-zust">${t.zustaendig ? esc(t.zustaendig) : '—'}</span>
  </div>`;
}

function renderBacklog() {
  $('backlogProj').innerHTML = projektOptionsHtml(projektFilter, true);
  renderSprints();
  const base = projektFilter ? tickets.filter(t => t.projekt_id === projektFilter) : tickets;
  const items = sortTickets(
    base.filter(t => !t.sprint_id), projMap, backlogSort.key, backlogSort.dir);
  const host = $('backlogList');
  host.innerHTML = items.length
    ? items.map(backlogRowHtml).join('')
    : '<div class="empty"><div class="big">Backlog ist leer</div>Alle Tickets sind einem Sprint zugeordnet.</div>';
  $('backlogSub').textContent = `${items.length} ${items.length === 1 ? 'Ticket' : 'Tickets'} ohne Sprint`;
}

// --- Reports (Flow-Metriken) -------------------------------------------------

function statCard(label, value, sub) {
  return `<div class="stat">
    <div class="n">${esc(String(value))}</div>
    <div class="l">${esc(label)}</div>
    ${sub ? `<div class="l" style="text-transform:none;letter-spacing:0;margin-top:3px;font-weight:500">${esc(sub)}</div>` : ''}
  </div>`;
}

// Burndown-Chart (Inline-SVG, themefähig über CSS-Variablen; Hover = Fadenkreuz + Tooltip).
function renderBurndown() {
  const host = $('reportBurndown');
  if (!host) return;
  const act = activeSprint();
  const bd = act ? computeBurndown(act, alleTickets, transitions, todayStr()) : null;
  if (!bd) {
    host.innerHTML = '<div class="sub">Kein aktiver Sprint mit Start-Datum und Tickets — Burndown erscheint, sobald ein Sprint läuft.</div>';
    return;
  }
  const W = 640, H = 190, L = 34, R = 78, T = 12, B = 26;
  const iw = W - L - R, ih = H - T - B;
  const n = bd.days.length;
  const x = i => L + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
  const y = v => T + ih - (bd.total > 0 ? (v / bd.total) * ih : 0);
  const idealPts = bd.days.map((d, i) => `${x(i).toFixed(1)},${y(d.ideal).toFixed(1)}`).join(' ');
  const known = bd.days.filter(d => d.rest != null);
  const istPts = bd.days.map((d, i) => d.rest == null ? null : `${x(i).toFixed(1)},${y(d.rest).toFixed(1)}`).filter(Boolean).join(' ');
  const lastIdx = bd.days.findLastIndex(d => d.rest != null);
  const mid = Math.round(bd.total / 2);
  const gridY = [0, mid, bd.total].filter((v, i, a) => a.indexOf(v) === i);
  const fmtTick = iso => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}.`;
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Burndown ${esc(act.name || '')}: Start ${bd.total} Tickets, aktuell ${known.length ? known[known.length - 1].rest : '–'} offen" style="width:100%;max-width:760px;display:block">
    ${gridY.map(v => `<line x1="${L}" y1="${y(v)}" x2="${W - R}" y2="${y(v)}" stroke="var(--line-soft)" stroke-width="1"/>
      <text x="${L - 7}" y="${y(v) + 3.5}" text-anchor="end" font-size="10.5" fill="var(--ink-soft)">${v}</text>`).join('')}
    <text x="${L}" y="${H - 8}" font-size="10.5" fill="var(--ink-soft)">${fmtTick(bd.days[0].tag)}</text>
    <text x="${W - R}" y="${H - 8}" text-anchor="end" font-size="10.5" fill="var(--ink-soft)">${fmtTick(bd.days[n - 1].tag)}</text>
    <polyline points="${idealPts}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
    <text x="${W - R + 8}" y="${y(bd.days[n - 1].ideal) + 3.5}" font-size="11" fill="var(--ink-soft)">Ideal</text>
    ${istPts ? `<polyline points="${istPts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
    ${lastIdx >= 0 ? `<circle cx="${x(lastIdx)}" cy="${y(bd.days[lastIdx].rest)}" r="4" fill="var(--accent)" stroke="var(--panel)" stroke-width="2"/>
      <text x="${W - R + 8}" y="${y(bd.days[lastIdx].rest) + (Math.abs(y(bd.days[lastIdx].rest) - y(bd.days[n - 1].ideal)) < 12 ? 15 : 3.5)}" font-size="11" fill="var(--ink-soft)">Rest ${bd.days[lastIdx].rest}</text>` : ''}
    <line id="bdCross" x1="0" y1="${T}" x2="0" y2="${T + ih}" stroke="var(--ink-soft)" stroke-width="1" opacity="0"/>
    <rect id="bdHit" x="${L}" y="${T}" width="${iw}" height="${ih}" fill="transparent"/>
  </svg>`;
  host.innerHTML = `<div class="bdwrap">${svg}<div class="bd-tip" id="bdTip"></div></div>
    <div class="sub" style="margin-top:4px">${esc(act.name || 'Sprint')} · Start: ${bd.total} Tickets · ${known.length ? `aktuell offen: ${known[known.length - 1].rest}` : 'noch keine Daten'} · Soll heute: ${lastIdx >= 0 ? Math.round(bd.days[lastIdx].ideal) : '–'}</div>`;
  // Hover: nächster Tag → Fadenkreuz + Tooltip
  const wrap = host.querySelector('.bdwrap'), hit = host.querySelector('#bdHit');
  const cross = host.querySelector('#bdCross'), tip = host.querySelector('#bdTip');
  hit.addEventListener('mousemove', e => {
    const svgEl = wrap.querySelector('svg');
    const r = svgEl.getBoundingClientRect();
    const relX = (e.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round((relX - L) / (n > 1 ? iw / (n - 1) : 1))));
    const d = bd.days[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('opacity', '.45');
    tip.style.display = 'block';
    tip.style.left = Math.min(x(i) / W * r.width + 10, r.width - 150) + 'px';
    tip.textContent = `${fmtD(d.tag)} · ${d.rest != null ? 'Rest ' + d.rest : 'zukünftig'} · Ideal ${Math.round(d.ideal)}`;
  });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('opacity', '0'); tip.style.display = 'none'; });
}

function renderKundenAufwand() {
  const host = $('reportKunden');
  if (!host) return;
  const rows = computeKundenAufwand(alleTickets, worklogs, kunden);
  if (!rows.length) { host.innerHTML = '<div class="sub">Noch keine Tickets mit Kunden-Verknüpfung.</div>'; return; }
  host.innerHTML = `<div class="tablewrap"><table class="ktable"><thead><tr>
      <th>Kunde</th><th>Offen</th><th>Gesamt</th><th>Gebuchte Zeit</th>
    </tr></thead><tbody>${rows.map(r => `<tr>
      <td class="kl-name">${esc(r.kunde)}</td>
      <td class="mono">${r.offen}</td>
      <td class="mono">${r.gesamt}</td>
      <td class="mono">${esc(fmtDur(r.sekunden) || '–')}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

function renderAuslastung() {
  const host = $('reportAuslastung');
  if (!host) return;
  const rows = computeAuslastung(tickets);
  if (!rows.length) { host.innerHTML = '<div class="sub">Keine offenen Tickets. 🎉</div>'; return; }
  const max = rows[0].offen || 1;
  host.innerHTML = rows.map(r => `<div class="ausrow">
      <span class="aus-name">${r.name === '(niemand)' ? '<span style="color:var(--ink-soft)">(niemand)</span>' : avatar(r.name) + ' ' + esc(r.name)}</span>
      <span class="aus-bar"><span class="aus-fill" style="width:${Math.max(6, Math.round(r.offen / max * 100))}%"></span></span>
      <span class="aus-n mono">${r.offen}</span>
    </div>`).join('');
}

function renderReports() {
  const rep = computeReport(alleTickets, transitions);   // inkl. Archiv → Historie bleibt in den Zahlen
  const wlSum = worklogs.reduce((s, w) => s + (w.sekunden || 0), 0);

  $('reportStats').innerHTML = [
    statCard('WIP (offen)', rep.wip),
    statCard('Ø Cycle Time', fmtDurMs(rep.cycleAvgMs), `${rep.cycleN} erledigt`),
    statCard('Ø Lead Time', fmtDurMs(rep.leadAvgMs), `${rep.leadN} erledigt`),
    statCard('Erledigt', rep.doneN),
    statCard('Tickets gesamt', alleTickets.length),
    statCard('Gebuchte Zeit', fmtDur(wlSum)),
  ].join('');

  $('reportStatus').innerHTML = STATUS.map(s => {
    const n = rep.statusN[s.id] || 0;
    return `<div class="wlrow">
      <span class="wl-dur">${esc(fmtDurMs(rep.statusAvgMs[s.id] ?? null))}</span>
      <span class="wl-date">${pill(s.label, s.soft, s.color)}</span>
      <span class="wl-note">${n} abgeschlossene${n === 1 ? 'r Abschnitt' : ' Abschnitte'}</span>
    </div>`;
  }).join('');

  const done = alleTickets.filter(t => t.status === 'erledigt');
  $('reportDone').innerHTML = done.length
    ? done.map(t => {
        const trs = txOf(transitions, t.id);
        return `<div class="wlrow">
          <span class="cv mono">${esc(ticketKey(t, projMap))}</span>
          <span class="wl-note">${t.titel ? esc(t.titel) : '—'}</span>
          <span class="wl-date">Lead: ${esc(fmtDurMs(leadTimeMs(t, trs)))}</span>
          <span class="wl-dur">Cycle: ${esc(fmtDurMs(cycleTimeMs(t)))}</span>
        </div>`;
      }).join('')
    : '<div class="sub">Noch keine erledigten Tickets.</div>';

  renderBurndown();
  renderKundenAufwand();
  renderAuslastung();
}

// --- Kalender-Ansicht --------------------------------------------------

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const _kalNow = new Date();
let kalY = _kalNow.getFullYear(), kalM = _kalNow.getMonth();

function renderKalender() {
  $('kalTitle').textContent = `${MONATE[kalM]} ${kalY}`;
  const byDay = {};
  tickets.forEach(t => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.faellig || '')) return;
    const [y, m, d] = t.faellig.split('-').map(Number);
    if (y === kalY && m - 1 === kalM) (byDay[d] = byDay[d] || []).push(t);
  });
  const first = new Date(kalY, kalM, 1);
  const lead = (first.getDay() + 6) % 7;                 // Woche montagsbasiert
  const daysInMonth = new Date(kalY, kalM + 1, 0).getDate();
  const todayS = todayStr();
  let cells = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(w => `<div class="kalwd">${w}</div>`).join('');
  for (let i = 0; i < lead; i++) cells += '<div class="kalcell empty"></div>';
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${kalY}-${String(kalM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const chips = (byDay[d] || []).map(t =>
      `<div class="kalchip${isOverdue(t) ? ' over' : ''}" data-id="${esc(t.id)}" title="${esc(ticketKey(t, projMap))} · ${esc(t.titel || '')}">${esc(ticketKey(t, projMap))} ${esc((t.titel || '').slice(0, 16))}</div>`).join('');
    cells += `<div class="kalcell${ds === todayS ? ' today' : ''}"><div class="kaldate">${d}</div>${chips}</div>`;
  }
  $('kalGrid').innerHTML = cells;
  const cnt = Object.values(byDay).reduce((s, a) => s + a.length, 0);
  $('kalSub').textContent = `${cnt} ${cnt === 1 ? 'Ticket' : 'Tickets'} mit Fälligkeit in diesem Monat`;
}
function kalShift(delta) {
  kalM += delta;
  if (kalM < 0) { kalM = 11; kalY--; } else if (kalM > 11) { kalM = 0; kalY++; }
  renderKalender();
}

// --- Command-Palette ---------------------------------------------------

let cmdkItems = [], cmdkSel = 0;
function cmdkActions() {
  return [
    { label: 'Neues Ticket', sub: 'Aktion', run: () => openNew() },
    { label: 'Dashboard', sub: 'Ansicht', run: () => showView('dashboard') },
    { label: 'Tickets', sub: 'Ansicht', run: () => showView('tickets') },
    { label: 'Board', sub: 'Ansicht', run: () => showView('board') },
    { label: 'Backlog', sub: 'Ansicht', run: () => showView('backlog') },
    { label: 'Reports', sub: 'Ansicht', run: () => showView('reports') },
    { label: 'Kalender', sub: 'Ansicht', run: () => showView('kalender') },
    ...(currentUserCanSeeKunden() ? [{ label: 'Kunden', sub: 'Ansicht', run: () => showView('kunden') }] : []),
    { label: 'Kundenübersicht', sub: 'Ansicht', run: () => showView('kundenliste') },
    { label: 'Heute', sub: 'Ansicht', run: () => showView('heute') },
    { label: 'Termine', sub: 'Ansicht', run: () => showView('termine') },
    { label: 'Personen verwalten', sub: 'Aktion', run: openPerModal },
    { label: 'Teams verwalten', sub: 'Aktion', run: openTeamModal },
    { label: 'Projekte verwalten', sub: 'Aktion', run: openProjModal },
    { label: 'Vorlagen', sub: 'Aktion', run: openVorlagenModal },
    { label: 'Demo laden', sub: 'Aktion', run: demoLaden },
    { label: 'Leer starten', sub: 'Aktion', run: leerStarten },
  ];
}
function buildCmdk(q) {
  const s = q.trim().toLowerCase();
  const acts = cmdkActions().filter(a => !s || a.label.toLowerCase().includes(s));
  // Kunden mitsuchen (nur für Customer Success) — Treffer öffnet direkt die Kundenseite.
  const kds = (s && currentUserCanSeeKunden())
    ? kunden.filter(k => (k.kunde || '').toLowerCase().includes(s)).slice(0, 5)
        .map(k => ({ label: k.kunde || '(ohne Name)', sub: 'Kunde', run: () => { showView('kunden'); openKundeExtern(k.id); } }))
    : [];
  const tks = (s ? tickets.filter(t => `${ticketKey(t, projMap)} ${t.titel || ''}`.toLowerCase().includes(s)) : tickets.slice(0, 5))
    .slice(0, 8).map(t => ({ label: `${ticketKey(t, projMap)} · ${t.titel || '—'}`, sub: 'Ticket', run: () => openDetail(t.id) }));
  return [...acts, ...kds, ...tks];
}
function renderCmdk() {
  $('cmdkList').innerHTML = cmdkItems.length
    ? cmdkItems.map((it, i) => `<div class="cmdk-item${i === cmdkSel ? ' sel' : ''}" data-i="${i}"><span>${esc(it.label)}</span><span class="cmdk-sub">${esc(it.sub)}</span></div>`).join('')
    : '<div class="cmdk-item">Keine Treffer</div>';
}
function openCmdk() {
  $('cmdkInput').value = '';
  cmdkItems = buildCmdk(''); cmdkSel = 0; renderCmdk();
  $('cmdk').classList.add('show');
  $('cmdkInput').focus();
}
function closeCmdk() { $('cmdk').classList.remove('show'); }
function runCmdk(i) { const it = cmdkItems[i]; if (!it) return; closeCmdk(); it.run(); }

// Aktive Ansicht rendern.
function renderActive() {
  if (view === 'dashboard') renderDashboard();
  else if (view === 'board') renderBoard();
  else if (view === 'backlog') renderBacklog();
  else if (view === 'reports') renderReports();
  else if (view === 'kalender') renderKalender();
  else if (view === 'kunden') renderKunden();   // eigenes Modul (kunden.js)
  else if (view === 'kundenliste') renderKundenuebersicht();   // Tabellen-Reiter
  else if (view === 'heute') renderHeute();
  else if (view === 'termine') renderTermine();
  else render();
}

// --- Hash-Routing: Browser-Zurück/Vor, Lesezeichen & teilbare Links -----------
// #<ansicht> für Views, #ticket/WEB-12 und #kunde/<nr> als Deep-Links.
const HASH_VIEWS = ['dashboard', 'tickets', 'board', 'backlog', 'reports', 'kalender', 'kunden', 'kundenliste', 'heute', 'termine'];
function setHash(h) {
  if (location.hash === '#' + h) return;
  try { history.pushState(null, '', '#' + h); } catch { location.hash = h; }
}
async function applyHash(h) {
  if (!h) return;
  if ($('ov').classList.contains('show')) closeDetail();   // Navigation schließt offenes Detail
  if (h.startsWith('ticket/')) {
    const key = decodeURIComponent(h.slice(7)).toUpperCase();
    const t = Object.values(ticketMap).find(x => ticketKey(x, projMap).toUpperCase() === key);
    if (t) { if (view !== 'tickets') showView('tickets'); openDetail(t.id); }
    return;
  }
  if (h.startsWith('kunde/')) {
    const nr = decodeURIComponent(h.slice(6));
    if (!currentUserCanSeeKunden()) { showView('kundenliste'); return; }
    showView('kunden');
    await openKundeExtern(nr);
    return;
  }
  if (HASH_VIEWS.includes(h) && h !== view) showView(h);
}

function showView(v) {
  if (v === 'kunden' && !currentUserCanSeeKunden()) v = 'kundenliste';   // CS-Schutz
  view = v;
  $('view-dashboard').style.display = v === 'dashboard' ? '' : 'none';
  $('view-tickets').style.display = v === 'tickets' ? '' : 'none';
  $('view-board').style.display = v === 'board' ? '' : 'none';
  $('view-backlog').style.display = v === 'backlog' ? '' : 'none';
  $('view-reports').style.display = v === 'reports' ? '' : 'none';
  $('view-kalender').style.display = v === 'kalender' ? '' : 'none';
  $('view-kunden').style.display = v === 'kunden' ? '' : 'none';
  $('view-kundenliste').style.display = v === 'kundenliste' ? '' : 'none';
  $('view-heute').style.display = v === 'heute' ? '' : 'none';
  $('view-termine').style.display = v === 'termine' ? '' : 'none';
  $('view-kunde').style.display = 'none';   // Kunden-Detailseite: nur via Karten-Klick (kunden.js)
  document.querySelectorAll('.nav button[data-view]').forEach(b =>
    b.classList.toggle('active', b.dataset.view === v));
  setHash(v);
  renderActive();
}

// --- Detail (Slide-over) -----------------------------------------------------

function fillSelects(t) {
  $('f_typ').innerHTML = TYP.map(x => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  $('f_typ').value = t.typ;
  $('f_prio').innerHTML = Object.entries(PRIO)
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([id, p]) => `<option value="${esc(id)}">${esc(p.label)}</option>`).join('');
  $('f_prio').value = t.prioritaet;
  $('f_status').innerHTML = STATUS.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
  $('f_status').value = t.status;
  $('f_projekt').innerHTML = Object.values(projMap)
    .map(p => `<option value="${esc(p.id)}">${esc(p.key || '?')} · ${esc(p.name) || '(ohne Name)'}</option>`).join('')
    || '<option value="">— (kein Projekt)</option>';
  $('f_projekt').value = t.projekt_id || '';
  $('f_sprint').innerHTML = '<option value="">— (Backlog)</option>' +
    sprints.map(sp => `<option value="${esc(sp.id)}">${esc(sp.name) || '(ohne Name)'} · ${esc(sp.status)}</option>`).join('');
  $('f_sprint').value = t.sprint_id || '';
  $('f_kunde').innerHTML = '<option value="">— (kein Kunde)</option>' +
    kunden.map(k => `<option value="${esc(k.id)}">${esc(k.kunde) || '(ohne Name)'}</option>`).join('');
  $('f_kunde').value = t.kunde_id || '';
  renderKundeMini(t.kunde_id || '');
  $('f_team').innerHTML = '<option value="">— (keine Gruppe)</option>' +
    teams.map(tm => `<option value="${esc(tm.id)}">${esc(tm.name) || '(ohne Name)'}</option>`).join('');
  $('f_team').value = t.team_id || '';
  fillKategorie(t.team_id || '', t.kategorie || '');
  fillZustaendigList();
  applyTicketMask();
}

// Kategorie-Optionen = Bereiche des gewählten Teams; Wert nur halten, wenn er existiert.
function fillKategorie(teamId, current) {
  const team = teamMap[teamId];
  const bereiche = team ? team.bereiche : [];
  $('f_kategorie').innerHTML = '<option value="">— (offen)</option>' +
    bereiche.map(b => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
  $('f_kategorie').value = bereiche.includes(current) ? current : '';
}

// Rollenabhängige Maske: Mitglied des Ziel-Teams (oder keine Gruppe) → volle Maske;
// Nicht-Mitglied (Melder) → reduziert. Kategorie nur für Mitglieder editierbar.
function applyTicketMask() {
  const teamId = $('f_team').value;
  const team = teamMap[teamId];
  const member = !teamId || isMemberOfTeam(teamId);
  $('fld_kategorie').style.display = (team && team.bereiche.length) ? '' : 'none';
  $('f_kategorie').disabled = !member;
  for (const id of ['fld_status', 'fld_zustaendig', 'fld_labels', 'fld_projekt', 'fld_sprint']) {
    $(id).style.display = member ? '' : 'none';
  }
  const wb = $('worklogBlock'); if (wb) wb.style.display = member ? '' : 'none';
}

// Kompaktes Kunden-Mini-Profil unter der Kunde-Auswahl.
function renderKundeMini(id) {
  const el = $('kundeMini');
  const k = id ? kundeMap[id] : null;
  if (!k) { el.textContent = ''; el.style.display = 'none'; return; }
  const offen = (k.todos || []).filter(td => !td.erledigt).length;
  const bits = [`🏢 ${k.kunde || '—'}`, `offen: ${offen} ${offen === 1 ? 'Aufgabe' : 'Aufgaben'}`];
  if (k.letzter) bits.push(`letzter Kontakt: ${fmtD(k.letzter)}`);
  if (k.naechster) bits.push(`nächster Termin: ${fmtD(k.naechster)}`);
  el.textContent = bits.join('  ·  ');   // textContent → kein XSS
  el.style.display = '';
}

// Vorschläge für „Zuständig" (Combobox): aktive Personen + bereits vergebene Namen.
// Freitext bleibt erlaubt — datalist schlägt nur vor.
function fillZustaendigList() {
  const names = new Set();
  personen.filter(p => p.aktiv !== false).forEach(p => p.name && names.add(p.name));
  tickets.forEach(t => t.zustaendig && names.add(t.zustaendig));
  $('zustaendigList').innerHTML = [...names].sort((a, b) => a.localeCompare(b))
    .map(n => `<option value="${esc(n)}"></option>`).join('');
}

function renderKommentare(list) {
  const host = $('kommentarListe');
  if (!list.length) {
    host.innerHTML = '<div class="sub" style="margin-bottom:12px">Noch keine Kommentare.</div>';
    return;
  }
  host.innerHTML = list.map(k =>
    `<div style="border:1px solid var(--line);border-radius:9px;padding:10px 12px;margin-bottom:8px">
      <div style="font-size:11px;color:var(--ink-soft);margin-bottom:4px">${esc(k.by || '')} · ${esc(fmtDate(k.created_at))}</div>
      <div class="md" style="font-size:13.5px">${mdToHtml(k.text)}</div>
    </div>`).join('');
}

function renderWorklogs(list) {
  const sum = list.reduce((s, w) => s + (w.sekunden || 0), 0);
  $('worklogSum').textContent = list.length
    ? `Gesamt gebucht: ${fmtDur(sum)} (${list.length} ${list.length === 1 ? 'Buchung' : 'Buchungen'})`
    : 'Noch keine Zeit gebucht.';
  // Soll/Ist-Balken: nur wenn eine Schätzung gesetzt ist.
  const est = currentTicket && currentTicket.schaetzung_sek;
  const bar = $('schaetzBar');
  if (est) {
    const pct = Math.min(100, Math.round(sum / est * 100));
    const over = sum > est;
    bar.innerHTML = `<div class="sub" style="margin-bottom:3px">Gebucht ${esc(fmtDur(sum))} / geschätzt ${esc(fmtDur(est))}${over ? ' · über Schätzung' : ''}</div>
      <div class="estbar"><div class="estbar-fill${over ? ' over' : ''}" style="width:${pct}%"></div></div>`;
  } else { bar.innerHTML = ''; }
  $('worklogListe').innerHTML = list.map(w =>
    `<div class="wlrow">
      <span class="wl-dur">${esc(fmtDur(w.sekunden))}</span>
      <span class="wl-date">${esc(fmtD(w.started_at))}</span>
      <span class="wl-note">${w.kommentar ? esc(w.kommentar) : '—'}</span>
    </div>`).join('');
}

// --- Fotos / Anhänge ---------------------------------------------------

const FOTOS_MAX_CHARS = 4_500_000;   // grobe lokale Obergrenze (localStorage ~5–10 MB gesamt)

// Bild herunterskalieren (max. Kante) + als JPEG-Data-URL komprimieren → klein genug für localStorage.
function downscaleImage(file, maxDim = 1024, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width >= height && width > maxDim) { height = Math.round(height * maxDim / width); width = maxDim; }
      else if (height > width && height > maxDim) { width = Math.round(width * maxDim / height); height = maxDim; }
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      c.getContext('2d').drawImage(img, 0, 0, width, height);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bild konnte nicht gelesen werden.')); };
    img.src = url;
  });
}

function renderFotos(list) {
  $('fotosSum').textContent = list.length ? `${list.length} Foto${list.length === 1 ? '' : 's'}` : 'Keine Fotos.';
  $('fotosGrid').innerHTML = list.map(f =>
    `<div class="foto">
      <img class="foto-thumb" src="${dataUrl(f.data)}" alt="${esc(f.name || 'Foto')}" data-id="${esc(f.id)}">
      <button class="foto-del" data-id="${esc(f.id)}" title="Entfernen">✕</button>
    </div>`).join('');
}

async function addFotos(files) {
  if (!currentTicket || !currentTicket.id || !files || !files.length) return;
  const btn = $('addFotoBtn'); btn.disabled = true;
  let added = 0;
  try {
    for (const f of files) {
      if (!f.type || !f.type.startsWith('image/')) { toast('Nur Bilddateien.'); continue; }
      let dataUrl;
      try { dataUrl = await downscaleImage(f); }
      catch (e) { toast('Bild konnte nicht verarbeitet werden.'); console.error(e); continue; }
      const fotos = [...(currentTicket.fotos || []), { id: uiId(), name: f.name || 'Foto', data: dataUrl, at: new Date().toISOString() }];
      if (JSON.stringify(fotos).length > FOTOS_MAX_CHARS) {
        toast('Lokales Foto-Limit erreicht — bitte ältere Dateien entfernen.');
        break;
      }
      try {
        currentTicket = await store.saveTicket({ ...currentTicket, fotos });
        added++;
      } catch (e) {
        toast(e && e.code === 'QUOTA' ? 'Speicher voll — Foto nicht gespeichert.' : 'Speichern fehlgeschlagen.');
        console.error(e);
        break;
      }
    }
    renderFotos(currentTicket.fotos || []);
    if (added) { await refresh(); toast(`${added} Foto${added === 1 ? '' : 's'} hinzugefügt.`); }
  } finally {
    btn.disabled = false;
  }
}

async function deleteFoto(id) {
  if (!currentTicket || !currentTicket.id) return;
  try {
    currentTicket = await store.saveTicket({ ...currentTicket, fotos: (currentTicket.fotos || []).filter(f => f.id !== id) });
    renderFotos(currentTicket.fotos || []);
    await refresh();
  } catch (e) { toast('Löschen fehlgeschlagen.'); console.error(e); }
}

function openLightbox(id) {
  const f = (currentTicket.fotos || []).find(x => x.id === id);
  if (!f) return;
  $('fotoLightboxImg').src = /^data:/i.test(f.data || '') ? f.data : '';
  $('fotoLightbox').classList.add('show');
}
function closeLightbox() { $('fotoLightbox').classList.remove('show'); $('fotoLightboxImg').src = ''; }

// --- Datei-Anhänge (beliebige Dateien, herunterladbar) -----------------------
const ANH_MAX_CHARS = 4_500_000;   // grobe lokale Obergrenze (localStorage)
const ANH_WARN_BYTES = 1_500_000;  // ab hier Hinweis (base64 bläht localStorage stark)
function fmtBytes(n) {
  if (n == null) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('Datei konnte nicht gelesen werden.'));
    r.readAsDataURL(file);
  });
}
function anhIcon(a) {
  if (!a) return '📎';
  const n = (a.name || '').toLowerCase(), ty = a.type || '';
  if (ty.startsWith('image/')) return '🖼';
  if (/\.(xlsx?|csv|ods)$/.test(n) || ty.includes('sheet') || ty.includes('excel')) return '📊';
  if (/\.(docx?|odt|rtf)$/.test(n) || ty.includes('word')) return '📝';
  if (/\.pdf$/.test(n) || ty.includes('pdf')) return '📕';
  if (/\.(zip|rar|7z|tar|gz)$/.test(n)) return '🗜';
  if (/\.(txt|md|log)$/.test(n) || ty.startsWith('text/')) return '📄';
  return '📎';
}
function renderAnhaenge(list) {
  const items = (list || []).filter(a => a && a.id);   // Null-/Müll-Elemente (Fremd-Import) überspringen
  $('anhSum').textContent = items.length ? `${items.length} Datei${items.length === 1 ? '' : 'en'}` : 'Keine Anhänge.';
  $('anhList').innerHTML = items.map(a =>
    `<div class="anh-row">
      <span class="anh-ic">${anhIcon(a)}</span>
      <span class="anh-name" title="${esc(a.name || '')}">${esc(a.name || 'Datei')}</span>
      <span class="anh-size">${esc(fmtBytes(a.size))}</span>
      <a class="anh-dl" href="${dataUrl(a.data)}" download="${esc(a.name || 'datei')}" title="Herunterladen">⬇</a>
      <button class="anh-del" data-id="${esc(a.id)}" title="Entfernen">✕</button>
    </div>`).join('');
}
async function addAnhaenge(files) {
  if (!currentTicket || !currentTicket.id || !files || !files.length) return;
  const btn = $('addAnhBtn'); btn.disabled = true;
  let added = 0;
  try {
    for (const f of files) {
      if (f.size > ANH_WARN_BYTES) toast(`„${f.name}" ist groß (${fmtBytes(f.size)}) — lokal nur begrenzt möglich.`);
      let dataUrl;
      try { dataUrl = await fileToDataUrl(f); }
      catch (e) { toast('Datei konnte nicht gelesen werden.'); console.error(e); continue; }
      const anhaenge = [...(currentTicket.anhaenge || []), { id: uiId(), name: f.name || 'Datei', type: f.type || '', size: f.size || 0, data: dataUrl, at: new Date().toISOString() }];
      if (JSON.stringify(anhaenge).length > ANH_MAX_CHARS) { toast('Lokales Anhang-Limit erreicht — bitte ältere Dateien entfernen.'); break; }
      try { currentTicket = await store.saveTicket({ ...currentTicket, anhaenge }); added++; }
      catch (e) { toast(e && e.code === 'QUOTA' ? 'Speicher voll — Anhang nicht gespeichert.' : 'Speichern fehlgeschlagen.'); console.error(e); break; }
    }
    renderAnhaenge(currentTicket.anhaenge || []);
    if (added) { await refresh(); toast(`${added} Datei${added === 1 ? '' : 'en'} angehängt.`); }
  } finally { btn.disabled = false; }
}
async function deleteAnhang(id) {
  if (!currentTicket || !currentTicket.id) return;
  try {
    currentTicket = await store.saveTicket({ ...currentTicket, anhaenge: (currentTicket.anhaenge || []).filter(a => a.id !== id) });
    renderAnhaenge(currentTicket.anhaenge || []);
    await refresh();
  } catch (e) { toast('Löschen fehlgeschlagen.'); console.error(e); }
}
function anhangBadge(t) {
  const n = (t.anhaenge || []).length;
  return n ? `<span class="ckbadge" title="${n} Anhang/Anhänge">📎 ${n}</span>` : '';
}

// Foto-Anzahl-Badge für Karten.
function fotoBadge(t) {
  const n = (t.fotos || []).length;
  return n ? `<span class="ckbadge" title="${n} Foto(s)">🖼 ${n}</span>` : '';
}
// Wiederkehr-Badge.
const WIEDERKEHR_LABEL = { woechentlich: 'wöchentlich', monatlich: 'monatlich', quartalsweise: 'quartalsweise', jaehrlich: 'jährlich' };
function recurBadge(t) {
  return t.wiederkehr ? `<span class="ckbadge" title="Wiederkehrend: ${esc(WIEDERKEHR_LABEL[t.wiederkehr] || t.wiederkehr)}">🔁</span>` : '';
}
// Blockiert = mindestens ein noch nicht erledigter Blocker.
function isBlocked(t) {
  return (t.blockiert_von || []).some(id => { const b = ticketMap[id]; return b && b.status !== 'erledigt'; });
}
function blockBadge(t) { return isBlocked(t) ? '<span class="due over">⛔ blockiert</span>' : ''; }

// --- Checkliste / Subtasks ---------------------------------------------

function renderCheckliste(list) {
  const done = list.filter(i => i.erledigt).length;
  $('checklisteSum').textContent = list.length ? `${done}/${list.length} erledigt` : 'Noch keine Schritte.';
  $('checklisteListe').innerHTML = list.map(i =>
    `<div class="ckrow2">
      <input type="checkbox" class="ck-toggle" data-id="${esc(i.id)}"${i.erledigt ? ' checked' : ''}>
      <span class="ck-text${i.erledigt ? ' done' : ''}">${esc(i.text)}</span>
      <button class="linktext ck-del" data-id="${esc(i.id)}" title="Entfernen">✕</button>
    </div>`).join('');
}

// Checkliste sofort persistieren (wie Trello) — Ticket neu schreiben, Karten-Fortschritt aktualisieren.
async function persistChecklist(newList) {
  currentTicket = await store.saveTicket({ ...currentTicket, checkliste: newList });
  renderCheckliste(currentTicket.checkliste);
  await refresh();
}
async function addCheckItem() {
  if (!currentTicket || !currentTicket.id) return;
  const text = $('f_checkitem').value.trim();
  if (!text) { $('f_checkitem').focus(); return; }
  $('f_checkitem').value = '';
  try {
    await persistChecklist([...(currentTicket.checkliste || []), { id: uiId(), text, erledigt: false }]);
  } catch (e) { toast('Speichern fehlgeschlagen.'); console.error(e); }
}
async function toggleCheckItem(id) {
  try {
    await persistChecklist((currentTicket.checkliste || []).map(i => i.id === id ? { ...i, erledigt: !i.erledigt } : i));
  } catch (e) { toast('Speichern fehlgeschlagen.'); console.error(e); }
}
async function deleteCheckItem(id) {
  try {
    await persistChecklist((currentTicket.checkliste || []).filter(i => i.id !== id));
  } catch (e) { toast('Löschen fehlgeschlagen.'); console.error(e); }
}

async function openDetail(id) {
  try {
    const t = await store.getTicket(id);
    if (!t) return;
    currentTicket = t;

    $('f_titel').value = t.titel || '';
    $('f_titel').classList.remove('invalid');
    $('f_beschreibung').value = t.beschreibung || '';
    updateDescPreview();
    $('f_zustaendig').value = t.zustaendig || '';
    $('f_labels').value = (t.labels || []).join(', ');
    $('f_faellig').value = t.faellig || '';
    $('f_betrag').value = betragFeld(t.betrag);
    $('f_wiederkehr').value = t.wiederkehr || '';
    fillSelects(t);
    $('f_status').disabled = false;           // Bearbeiten: Statuswechsel erlaubt (→ moveTicket)
    $('mDelete').style.visibility = 'visible'; // Löschen nur für bestehende Tickets
    $('mTemplate').style.visibility = 'visible';
    { const ab = $('mArchive'); ab.style.visibility = 'visible'; ab.textContent = t.archiviert ? 'Wiederherstellen' : 'Archivieren'; }
    // Teilbarer Deep-Link (ersetzt still, erzeugt keinen History-Eintrag)
    try { history.replaceState(null, '', '#ticket/' + encodeURIComponent(ticketKey(t, projMap))); } catch { /* egal */ }
    $('detailExtras').style.display = '';      // Zeiterfassung/Kommentare anzeigen

    const key = ticketKey(t, projMap);
    $('mTitle').textContent = key;
    $('mKey').textContent = key;

    { const kom = await store.listKommentare(id); renderKommentare(kom); renderActivity(t, kom); }
    $('f_kommentar').value = '';
    $('f_kommentar').classList.remove('invalid');

    renderWorklogs(await store.listWorklogs(id));
    $('f_schaetzung').value = t.schaetzung_sek ? String(t.schaetzung_sek / 3600) : '';
    renderBlockers();
    renderCheckliste(t.checkliste || []);
    renderFotos(t.fotos || []);
    renderAnhaenge(t.anhaenge || []);
    // Aktivitäts-Verlauf wird oben (mit geladenen Kommentaren) gerendert — kein zweiter Aufruf hier,
    // sonst würde er den Feed ohne Kommentare überschreiben.
    $('f_checkitem').value = '';
    $('f_wl_dauer').value = '';
    $('f_wl_dauer').classList.remove('invalid');
    $('f_wl_notiz').value = '';
    $('f_wl_datum').value = todayStr();

    $('ov').classList.add('show');
    $('f_titel').focus();
  } catch (e) {
    toast('Ticket konnte nicht geladen werden.');
    console.error(e);
  }
}

// Neues Ticket anlegen: leeres Formular mit Defaults. Status startet im Backlog
// (Feld gesperrt) — spätere Statuswechsel laufen über moveTicket und erzeugen so
// Transitions. Zeiterfassung/Kommentare brauchen ein gespeichertes Ticket → erst
// nach dem Anlegen verfügbar.
function openNew(preset = {}) {
  currentTicket = {
    typ: DEFAULTS.typ, status: DEFAULTS.status, prioritaet: DEFAULTS.prioritaet,
    titel: '', beschreibung: '', zustaendig: '', labels: [],
    projekt_id: Object.values(projMap)[0]?.id ?? null,
    sprint_id: null, kunde_id: null,
    ...preset,                                 // z. B. kunde_id beim Anlegen vom Kunden aus
  };
  const c = currentTicket;
  $('f_titel').value = c.titel || '';        // aus Vorlage/Preset vorbelegt (sonst leer)
  $('f_titel').classList.remove('invalid');
  $('f_beschreibung').value = c.beschreibung || '';
  updateDescPreview();
  $('f_zustaendig').value = c.zustaendig || '';
  $('f_labels').value = (c.labels || []).join(', ');
  $('f_faellig').value = c.faellig || '';
  $('f_betrag').value = betragFeld(c.betrag);
  $('f_wiederkehr').value = c.wiederkehr || '';
  $('f_schaetzung').value = c.schaetzung_sek ? String(c.schaetzung_sek / 3600) : '';
  fillSelects(c);
  renderBlockers();
  $('f_status').disabled = true;             // neue Tickets starten im Backlog
  $('mDelete').style.visibility = 'hidden';
  $('mTemplate').style.visibility = 'hidden';
  $('mArchive').style.visibility = 'hidden';
  $('detailExtras').style.display = 'none';
  $('mTitle').textContent = 'Neues Ticket';
  $('mKey').textContent = '';
  $('ov').classList.add('show');
  $('f_titel').focus();
}

async function deleteCurrentTicket() {
  if (!currentTicket || !currentTicket.id) return;
  const key = ticketKey(currentTicket, projMap);
  if (!confirm(`Ticket ${key} wirklich löschen? Kommentare, Worklogs und der Status-Verlauf werden mitgelöscht.`)) return;
  const btn = $('mDelete');
  btn.disabled = true;
  try {
    const id = currentTicket.id;
    await withUndo(`Ticket ${key} gelöscht.`, () => store.deleteTicket(id));
    closeDetail();
    await refresh();
  } catch (e) {
    toast('Löschen fehlgeschlagen.');
    console.error(e);
  } finally {
    btn.disabled = false;
  }
}

// Ticket archivieren/wiederherstellen (aus dem Detail).
async function toggleArchiveCurrent() {
  if (!currentTicket || !currentTicket.id) return;
  const t = currentTicket, toArch = !t.archiviert;
  const btn = $('mArchive');
  btn.disabled = true;
  try {
    await withUndo(toArch ? `Ticket ${ticketKey(t, projMap)} archiviert.` : `Ticket ${ticketKey(t, projMap)} wiederhergestellt.`,
      () => store.saveTicket({ ...t, archiviert: toArch }));
    closeDetail();
    await refresh();
  } catch (e) { toast('Aktion fehlgeschlagen.'); console.error(e); }
  finally { btn.disabled = false; }
}

function closeDetail() {
  $('ov').classList.remove('show');
  $('f_status').disabled = false;   // Sperre des Anlegen-Modus zurücknehmen
  currentTicket = null;
  try { history.replaceState(null, '', '#' + view); } catch { /* egal */ }
}

async function saveDetail() {
  if (!currentTicket) return;
  const titel = $('f_titel').value.trim();
  if (!titel) {
    $('f_titel').classList.add('invalid');
    $('f_titel').focus();
    toast('Titel darf nicht leer sein.');
    return;
  }
  const btn = $('mSave');
  btn.disabled = true;
  const isNew = !currentTicket.id;
  try {
    // Vollständiges Objekt als Basis; bei bestehenden
    // Tickets bleibt der Status unverändert — Wechsel läuft über moveTicket, nicht über
    // saveTicket. Neue Tickets werden mit dem Default-Status (Backlog) angelegt.
    await store.saveTicket({
      ...currentTicket,
      titel,
      beschreibung: $('f_beschreibung').value.trim(),
      typ: $('f_typ').value,
      prioritaet: $('f_prio').value,
      zustaendig: $('f_zustaendig').value.trim(),
      labels: $('f_labels').value.split(',').map(s => s.trim()).filter(Boolean),
      projekt_id: $('f_projekt').value || null,
      sprint_id: $('f_sprint').value || null,
      kunde_id: $('f_kunde').value || null,
      team_id: $('f_team').value || null,
      kategorie: $('f_kategorie').value || '',
      faellig: $('f_faellig').value || '',
      betrag: parseBetrag($('f_betrag').value),
      wiederkehr: $('f_wiederkehr').value || '',
      schaetzung_sek: parseSchaetzung($('f_schaetzung').value),
    });
    closeDetail();
    await refresh();
    toast(isNew ? 'Ticket angelegt.' : 'Gespeichert.');
  } catch (e) {
    toast('Fehler beim Speichern.');
    console.error(e);
  } finally {
    btn.disabled = false;
  }
}

async function addComment() {
  if (!currentTicket) return;
  const text = $('f_kommentar').value.trim();
  if (!text) {
    $('f_kommentar').classList.add('invalid');
    $('f_kommentar').focus();
    toast('Kommentar darf nicht leer sein.');
    return;
  }
  const btn = $('addKommentarBtn');
  btn.disabled = true;
  try {
    await store.addKommentar(currentTicket.id, { text });
    $('f_kommentar').value = '';
    $('f_kommentar').classList.remove('invalid');
    { const kom = await store.listKommentare(currentTicket.id); renderKommentare(kom); renderActivity(currentTicket, kom); }
    toast('Kommentar hinzugefügt.');
  } catch (e) {
    toast('Fehler beim Speichern des Kommentars.');
    console.error(e);
  } finally {
    btn.disabled = false;
  }
}

async function addWorklogEntry() {
  if (!currentTicket) return;
  const raw = ($('f_wl_dauer').value || '').replace(',', '.').trim();
  const h = parseFloat(raw);
  if (!Number.isFinite(h) || h <= 0 || Math.round(h * 3600) <= 0) {
    $('f_wl_dauer').classList.add('invalid');
    $('f_wl_dauer').focus();
    toast('Dauer in Stunden (> 0) angeben.');
    return;
  }
  const btn = $('addWorklogBtn');
  btn.disabled = true;
  try {
    await store.addWorklog(currentTicket.id, {
      sekunden: Math.round(h * 3600),
      started_at: $('f_wl_datum').value || undefined,
      kommentar: $('f_wl_notiz').value,
    });
    $('f_wl_dauer').value = '';
    $('f_wl_dauer').classList.remove('invalid');
    $('f_wl_notiz').value = '';
    renderWorklogs(await store.listWorklogs(currentTicket.id));
    await refresh();   // globales worklogs-Array aktuell halten (Reports), Modal bleibt offen
    toast('Zeit gebucht.');
  } catch (e) {
    toast('Buchung fehlgeschlagen.');
    console.error(e);
  } finally {
    btn.disabled = false;
  }
}

// Statuswechsel läuft über moveTicket:
// nur so entsteht die status_transition. NICHT über saveTicket/saveDetail.
async function changeStatus(newStatus) {
  if (!currentTicket || newStatus === currentTicket.status) return;
  if (!currentTicket.id) { currentTicket.status = newStatus; return; }  // neues Ticket: nur lokal
  const sel = $('f_status');
  // Weiche Warnung: erledigen trotz offener Blocker
  if (newStatus === 'erledigt' && isBlocked(currentTicket)
      && !confirm('Dieses Ticket hat noch offene Blocker. Trotzdem als erledigt markieren?')) {
    sel.value = currentTicket.status;
    return;
  }
  sel.disabled = true;
  try {
    currentTicket = await store.moveTicket(currentTicket.id, { status: newStatus });
    await refresh();                       // Karte hinter dem Modal aktualisieren
    toast(newStatus === 'erledigt' && currentTicket.wiederkehr
      ? 'Erledigt — Folgeticket angelegt.'
      : `Status: ${find(STATUS, currentTicket.status).label}`);
  } catch (e) {
    sel.value = currentTicket.status;      // bei Fehler Auswahl zurücksetzen
    toast('Statuswechsel fehlgeschlagen.');
    console.error(e);
  } finally {
    sel.disabled = false;
  }
}

// --- Sprint-Verwaltung (Handler) ---------------------------------------------

async function saveNewSprint() {
  const name = $('sprintName').value.trim();
  if (!name) {
    $('sprintName').classList.add('invalid');
    $('sprintName').focus();
    toast('Sprint-Name darf nicht leer sein.');
    return;
  }
  const pid = $('sprintProj').value || Object.values(projMap)[0]?.id || null;   // gewähltes Projekt
  const btn = $('sprintSave');
  btn.disabled = true;
  try {
    await store.saveSprint({ projekt_id: pid, name, start: $('sprintStart').value, ende: $('sprintEnde').value, status: 'geplant' });
    $('sprintName').value = ''; $('sprintStart').value = ''; $('sprintEnde').value = '';
    $('sprintName').classList.remove('invalid');
    $('sprintForm').style.display = 'none';
    await refresh();
    toast('Sprint angelegt.');
  } catch (e) {
    toast('Sprint konnte nicht angelegt werden.');
    console.error(e);
  } finally {
    btn.disabled = false;
  }
}

async function changeSprintStatus(id, status) {
  try {
    await store.saveSprint({ id, status });   // Store erzwingt: max. 1 aktiver Sprint/Projekt
    await refresh();
    toast(`Sprint: ${status}`);
  } catch (e) {
    toast('Statuswechsel fehlgeschlagen.');
    console.error(e);
    await refresh();
  }
}

async function removeSprint(id) {
  try {
    await store.deleteSprint(id);   // gibt zugeordnete Tickets frei (zurück in den Backlog)
    await refresh();
    toast('Sprint gelöscht — Tickets zurück im Backlog.');
  } catch (e) {
    toast('Löschen fehlgeschlagen.');
    console.error(e);
  }
}

// --- Projekt-Verwaltung (minimal: anlegen + umbenennen) ----------------------

function renderProjList() {
  const host = $('projList');
  const list = Object.values(projMap);
  host.innerHTML = list.length ? list.map(p => {
    const count = tickets.filter(t => t.projekt_id === p.id).length;
    return `<div class="srow">
      <input class="filter proj-key" data-id="${esc(p.id)}" value="${esc(p.key || '')}" maxlength="8" title="Key" style="max-width:90px">
      <input class="filter proj-name" data-id="${esc(p.id)}" value="${esc(p.name || '')}" title="Name" style="flex:1">
      <span class="srow-count">${count} ${count === 1 ? 'Ticket' : 'Tickets'}</span>
      <button class="btn ghost proj-save" data-id="${esc(p.id)}">Speichern</button>
    </div>`;
  }).join('') : '<div class="sub" style="margin-bottom:8px">Noch keine Projekte.</div>';
}

function openProjModal() {
  renderProjList();
  $('pf_key').value = ''; $('pf_name').value = '';
  $('pf_key').classList.remove('invalid');
  $('pov').classList.add('show');
}
function closeProjModal() { $('pov').classList.remove('show'); }

// Key (Anzeige-Präfix) muss vorhanden & eindeutig sein (case-insensitiv).
function keyTaken(key, exceptId) {
  return Object.values(projMap).some(p => p.id !== exceptId && (p.key || '').toLowerCase() === key.toLowerCase());
}

async function addProject() {
  const key = $('pf_key').value.trim();
  const name = $('pf_name').value.trim();
  if (!key) { $('pf_key').classList.add('invalid'); $('pf_key').focus(); toast('Key darf nicht leer sein.'); return; }
  if (keyTaken(key, null)) { $('pf_key').classList.add('invalid'); $('pf_key').focus(); toast('Key ist bereits vergeben.'); return; }
  const btn = $('pf_add'); btn.disabled = true;
  try {
    await store.saveProjekt({ key, name });
    await refresh();
    renderProjList();
    $('pf_key').value = ''; $('pf_name').value = ''; $('pf_key').classList.remove('invalid');
    toast('Projekt angelegt.');
  } catch (e) { toast('Anlegen fehlgeschlagen.'); console.error(e); }
  finally { btn.disabled = false; }
}

async function saveProjectRow(id) {
  const keyEl = document.querySelector(`.proj-key[data-id="${id}"]`);
  const nameEl = document.querySelector(`.proj-name[data-id="${id}"]`);
  if (!keyEl || !nameEl) return;
  const key = keyEl.value.trim();
  const name = nameEl.value.trim();
  if (!key) { keyEl.classList.add('invalid'); keyEl.focus(); toast('Key darf nicht leer sein.'); return; }
  if (keyTaken(key, id)) { keyEl.classList.add('invalid'); keyEl.focus(); toast('Key ist bereits vergeben.'); return; }
  try {
    await store.saveProjekt({ id, key, name });
    await refresh();
    renderProjList();
    toast('Projekt gespeichert.');
  } catch (e) { toast('Speichern fehlgeschlagen.'); console.error(e); }
}

// --- Personen-/Team-Verwaltung (Zuständig-Combobox; Vorstufe Accounts) --------

function renderPerList() {
  const host = $('perList');
  host.innerHTML = personen.length ? personen.map(p => {
    const used = tickets.filter(t => t.zustaendig === p.name).length;
    const memberTeams = Array.isArray(p.teams) ? p.teams : [];
    const teamChecks = teams.length
      ? teams.map(t => `<label class="teamchk"><input type="checkbox" class="per-team" data-pid="${esc(p.id)}" value="${esc(t.id)}"${memberTeams.includes(t.id) ? ' checked' : ''}> ${esc(t.name) || '(ohne Name)'}</label>`).join('')
      : '<span class="sub">Noch keine Teams angelegt.</span>';
    return `<div class="srow" style="flex-wrap:wrap">
      <input class="filter per-name" data-id="${esc(p.id)}" value="${esc(p.name || '')}" title="Name" style="flex:1;min-width:120px">
      <input class="filter per-email" data-id="${esc(p.id)}" value="${esc(p.email || '')}" placeholder="E-Mail" title="E-Mail" style="flex:1;min-width:120px">
      <span class="srow-count">${used} ${used === 1 ? 'Ticket' : 'Tickets'}</span>
      <button class="btn ghost per-save" data-id="${esc(p.id)}">Speichern</button>
      <button class="linktext per-del" data-id="${esc(p.id)}">Löschen</button>
      <div class="teamchks" style="flex-basis:100%;display:flex;flex-wrap:wrap;gap:12px;padding:2px 2px 0">${teamChecks}</div>
    </div>`;
  }).join('') : '<div class="sub" style="margin-bottom:8px">Noch keine Personen.</div>';
}

function openPerModal() {
  renderPerList();
  $('perf_name').value = ''; $('perf_email').value = '';
  $('perf_name').classList.remove('invalid');
  $('perov').classList.add('show');
}
function closePerModal() { $('perov').classList.remove('show'); }

async function addPerson() {
  const name = $('perf_name').value.trim();
  if (!name) { $('perf_name').classList.add('invalid'); $('perf_name').focus(); toast('Name darf nicht leer sein.'); return; }
  const btn = $('perf_add'); btn.disabled = true;
  try {
    await store.savePerson({ name, email: $('perf_email').value.trim() });
    await refresh();
    renderPerList();
    $('perf_name').value = ''; $('perf_email').value = ''; $('perf_name').classList.remove('invalid');
    toast('Person hinzugefügt.');
  } catch (e) { toast('Hinzufügen fehlgeschlagen.'); console.error(e); }
  finally { btn.disabled = false; }
}

async function savePersonRow(id) {
  const nameEl = document.querySelector(`.per-name[data-id="${id}"]`);
  const emailEl = document.querySelector(`.per-email[data-id="${id}"]`);
  if (!nameEl) return;
  const name = nameEl.value.trim();
  if (!name) { nameEl.classList.add('invalid'); nameEl.focus(); toast('Name darf nicht leer sein.'); return; }
  const teamIds = [...document.querySelectorAll(`.per-team[data-pid="${id}"]:checked`)].map(c => c.value);
  try {
    await store.savePerson({ id, name, email: emailEl ? emailEl.value.trim() : '', teams: teamIds });
    await refresh();
    renderPerList();
    toast('Person gespeichert.');
  } catch (e) { toast('Speichern fehlgeschlagen.'); console.error(e); }
}

async function deletePersonRow(id) {
  const p = personen.find(x => x.id === id);
  if (!confirm(`Person „${p ? p.name : ''}" löschen? Bestehende Ticket-Zuweisungen (Name) bleiben erhalten.`)) return;
  try {
    await store.deletePerson(id);
    await refresh();
    renderPerList();
    toast('Person gelöscht.');
  } catch (e) { toast('Löschen fehlgeschlagen.'); console.error(e); }
}

// --- Teams-/Gruppen-Verwaltung (Routing-Ziele + Bereiche für Feintriage) ------

const parseBereiche = s => s.split(',').map(x => x.trim()).filter(Boolean);

function renderTeamList() {
  const host = $('teamList');
  host.innerHTML = teams.length ? teams.map(t => {
    const used = tickets.filter(tk => tk.team_id === t.id).length;
    return `<div class="srow" style="flex-wrap:wrap">
      <input class="filter team-name" data-id="${esc(t.id)}" value="${esc(t.name || '')}" title="Name" style="flex:1;min-width:120px">
      <input class="filter team-ber" data-id="${esc(t.id)}" value="${esc((t.bereiche || []).join(', '))}" placeholder="Bereiche, kommagetrennt" title="Bereiche" style="flex:2;min-width:160px">
      <span class="srow-count">${used} ${used === 1 ? 'Ticket' : 'Tickets'}</span>
      <label class="team-cs-lbl" title="Darf Kundendaten/-notizen sehen (Customer Success)" style="display:inline-flex;align-items:center;gap:5px;font-size:13px;white-space:nowrap">
        <input type="checkbox" class="team-cs-cb" data-id="${esc(t.id)}" ${t.kundenzugriff ? 'checked' : ''}> Kunden-Zugriff
      </label>
      <button class="btn ghost team-save" data-id="${esc(t.id)}">Speichern</button>
      <button class="linktext team-del" data-id="${esc(t.id)}">Löschen</button>
    </div>`;
  }).join('') : '<div class="sub" style="margin-bottom:8px">Noch keine Teams.</div>';
}

function openTeamModal() {
  renderTeamList();
  $('teamf_name').value = ''; $('teamf_bereiche').value = '';
  if ($('teamf_cs')) $('teamf_cs').checked = false;
  $('teamf_name').classList.remove('invalid');
  $('teamov').classList.add('show');
}
function closeTeamModal() { $('teamov').classList.remove('show'); }

function teamNameTaken(name, exceptId) {
  return teams.some(t => t.id !== exceptId && (t.name || '').toLowerCase() === name.toLowerCase());
}

async function addTeam() {
  const name = $('teamf_name').value.trim();
  if (!name) { $('teamf_name').classList.add('invalid'); $('teamf_name').focus(); toast('Name darf nicht leer sein.'); return; }
  if (teamNameTaken(name, null)) { $('teamf_name').classList.add('invalid'); $('teamf_name').focus(); toast('Team-Name ist bereits vergeben.'); return; }
  const btn = $('teamf_add'); btn.disabled = true;
  try {
    await store.saveTeam({ name, bereiche: parseBereiche($('teamf_bereiche').value), kundenzugriff: !!($('teamf_cs') && $('teamf_cs').checked) });
    await refresh();
    renderTeamList();
    $('teamf_name').value = ''; $('teamf_bereiche').value = ''; if ($('teamf_cs')) $('teamf_cs').checked = false; $('teamf_name').classList.remove('invalid');
    toast('Team hinzugefügt.');
  } catch (e) { toast('Hinzufügen fehlgeschlagen.'); console.error(e); }
  finally { btn.disabled = false; }
}

async function saveTeamRow(id) {
  const nameEl = document.querySelector(`.team-name[data-id="${id}"]`);
  const berEl = document.querySelector(`.team-ber[data-id="${id}"]`);
  if (!nameEl) return;
  const name = nameEl.value.trim();
  if (!name) { nameEl.classList.add('invalid'); nameEl.focus(); toast('Name darf nicht leer sein.'); return; }
  if (teamNameTaken(name, id)) { nameEl.classList.add('invalid'); nameEl.focus(); toast('Team-Name ist bereits vergeben.'); return; }
  const csEl = document.querySelector(`.team-cs-cb[data-id="${id}"]`);
  try {
    await store.saveTeam({ id, name, bereiche: parseBereiche(berEl ? berEl.value : ''), kundenzugriff: !!(csEl && csEl.checked) });
    await refresh();
    renderTeamList();
    toast('Team gespeichert.');
  } catch (e) { toast('Speichern fehlgeschlagen.'); console.error(e); }
}

async function deleteTeamRow(id) {
  const t = teams.find(x => x.id === id);
  const used = tickets.filter(tk => tk.team_id === id).length;
  if (!confirm(`Team „${t ? t.name : ''}" löschen?${used ? ` ${used} Ticket(s) verlieren Gruppe & Kategorie.` : ''} Mitgliedschaften werden entfernt.`)) return;
  try {
    await store.deleteTeam(id);
    await refresh();
    renderTeamList();
    toast('Team gelöscht.');
  } catch (e) { toast('Löschen fehlgeschlagen.'); console.error(e); }
}

// --- Ticket-Vorlagen ---------------------------------------------------

function renderVorlagenList() {
  const host = $('vorlList');
  host.innerHTML = vorlagen.length ? vorlagen.map(v => {
    const vl = v.vorlage || {};
    const meta = [vl.typ && find(TYP, vl.typ).label, vl.prioritaet && (PRIO[vl.prioritaet] || {}).label,
      vl.team_id && teamMap[vl.team_id] && teamMap[vl.team_id].name].filter(Boolean).join(' · ');
    return `<div class="srow">
      <span class="srow-name">${esc(v.name) || '(ohne Name)'}</span>
      <span class="srow-range">${esc(meta)}</span>
      <button class="btn ghost vorl-use" data-id="${esc(v.id)}">+ Neues Ticket</button>
      <button class="linktext vorl-del" data-id="${esc(v.id)}">Löschen</button>
    </div>`;
  }).join('') : '<div class="sub">Noch keine Vorlagen. Öffne ein Ticket und klicke „★ Als Vorlage".</div>';
}
function openVorlagenModal() { renderVorlagenList(); $('vorlov').classList.add('show'); }
function closeVorlagenModal() { $('vorlov').classList.remove('show'); }

function createFromVorlage(id) {
  const v = vorlagen.find(x => x.id === id);
  if (!v) return;
  const vl = v.vorlage || {};
  closeVorlagenModal();
  openNew({ ...vl, checkliste: (vl.checkliste || []).map(i => ({ id: uiId(), text: i.text || '', erledigt: false })) });
}

async function deleteVorlageRow(id) {
  const v = vorlagen.find(x => x.id === id);
  if (!confirm(`Vorlage „${v ? v.name : ''}" löschen?`)) return;
  try {
    await store.deleteVorlage(id);
    await refresh();
    renderVorlagenList();
    toast('Vorlage gelöscht.');
  } catch (e) { toast('Löschen fehlgeschlagen.'); console.error(e); }
}

// Aktuelles Ticket-Formular als Vorlage sichern (Felder-Snapshot, ohne Fotos/Status/Zeit).
async function saveAsVorlage() {
  if (!currentTicket) return;
  const titel = $('f_titel').value.trim();
  const name = (prompt('Name der Vorlage:', titel || '') || '').trim();
  if (!name) return;
  const vorlage = {
    titel,
    beschreibung: $('f_beschreibung').value.trim(),
    typ: $('f_typ').value,
    prioritaet: $('f_prio').value,
    zustaendig: $('f_zustaendig').value.trim(),
    labels: $('f_labels').value.split(',').map(s => s.trim()).filter(Boolean),
    team_id: $('f_team').value || null,
    kategorie: $('f_kategorie').value || '',
    betrag: parseBetrag($('f_betrag').value),
    wiederkehr: $('f_wiederkehr').value || '',
    checkliste: (currentTicket.checkliste || []).map(i => ({ text: i.text })),
  };
  try {
    await store.saveVorlage({ name, vorlage });
    await refresh();
    toast('Vorlage gespeichert.');
  } catch (e) { toast('Speichern fehlgeschlagen.'); console.error(e); }
}

// --- Laden / Wiring ----------------------------------------------------------

// --- Export / Import / CSV --------------------------------------------

function download(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// JSON-Backup: kompletter Bestand (Tickets + Kunden + Transitions/Worklogs/Kommentare/Sprints/Projekte).
async function backupJson() {
  try {
    const data = await store.exportAll();
    download(`ticketsystem-backup-${todayStr()}.json`,
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    setLastBackup(new Date().toISOString());
    toast('Backup heruntergeladen.');
  } catch (e) { toast('Backup fehlgeschlagen.'); console.error(e); }
}

// A11y: Selects/Inputs/Icon-Knöpfe ohne sichtbaren Namen bekommen ein aria-label
// (aus Feld-Label, title, Placeholder oder erster Option). Einmalig nach dem Füllen.
function applyA11yLabels() {
  document.querySelectorAll('select, input, button').forEach(el => {
    if (el.getAttribute('aria-label')) return;
    if (el.id && document.querySelector(`label[for="${el.id}"]`)) return;
    if (el.tagName === 'BUTTON' && /[a-zäöü]/i.test(el.textContent)) return;   // hat lesbaren Text
    const fieldLbl = el.closest('.field') && el.closest('.field').querySelector('label');
    const lbl = (fieldLbl && fieldLbl.textContent) || el.title || el.placeholder
      || (el.tagName === 'SELECT' && el.options.length ? el.options[0].text : '');
    if (lbl) el.setAttribute('aria-label', String(lbl).trim());
  });
}

// --- Beispieldaten (Demo) ----------------------------------------------------
// Ein frischer Browser startet mit Beispieldaten; „Demo laden" holt sie jederzeit frisch,
// „Leer starten" räumt alles weg. Beides fragt nach und lässt sich rückgängig machen.

const demoTicket = () => alleTickets.find(t => ticketKey(t, projMap) === store.DEMO_VOLL.ticket);
const demoKunde = () => kunden.find(k => String(k.nr) === store.DEMO_VOLL.kunde);

function renderDemoBar() {
  $('demoBar').style.display = store.isDemo() && !isDemoBarClosed() ? '' : 'none';
  $('demoTicketBtn').style.display = demoTicket() ? '' : 'none';
  $('demoKundeBtn').style.display = demoKunde() && currentUserCanSeeKunden() ? '' : 'none';
}

// Beispiel-Ansichten ergänzen bzw. wieder entfernen; eigene Ansichten bleiben unberührt.
function demoAnsichten(an) {
  const namen = store.DEMO_ANSICHTEN.map(v => v.name);
  views = views.filter(v => !namen.includes(v.name)).concat(an ? store.DEMO_ANSICHTEN : []);
  setViews(views);
  fillViewSelect('');
}

// Filter zeigen auf IDs des alten Bestands (Projekt, Kunde, Sprint) → alles zurücksetzen.
function resetAnsicht() {
  FILTER_KEYS.forEach(k => { filter[k] = ''; });
  $('search').value = '';
  projektFilter = ''; boardTeamFilter = ''; boardGroup = 'status'; boardSwim = 'none';
  archivMode = false;
  if (bulkMode) setBulkMode(false);
}

async function demoLaden() {
  const eigene = !store.isDemo() && (alleTickets.length + kunden.length) > 0;
  if (!confirm(eigene
    ? 'Demo laden? Deine eigenen Daten werden durch die Beispieldaten ersetzt. Sichere sie vorher mit „Backup (JSON)".'
    : 'Demo laden? Du bekommst einen frischen, voll ausgefüllten Beispielbestand.')) return;
  try {
    await withUndo('Beispieldaten geladen.', async () => {
      await store.loadDemo();
      setDemoBarClosed(false);
      demoAnsichten(true);
      resetAnsicht();
      await refresh();
    });
    showView('dashboard');
  } catch (e) { toast('Demo konnte nicht geladen werden.'); console.error(e); }
}

async function leerStarten() {
  if (!confirm(store.isDemo()
    ? 'Leer starten? Alle Beispieldaten werden entfernt.'
    : 'Leer starten? ALLE deine Daten werden entfernt. Sichere sie vorher mit „Backup (JSON)".')) return;
  try {
    await withUndo('Alles leer, du kannst loslegen.', async () => {
      await store.clearAll();
      demoAnsichten(false);
      resetAnsicht();
      await refresh();
    });
    showView('tickets');
  } catch (e) { toast('Leeren fehlgeschlagen.'); console.error(e); }
}

// Backup-Erinnerung: localStorage ist flüchtig — nach 14 Tagen ohne Backup dezent erinnern
// (max. 1× pro Tag). „Jetzt sichern" löst direkt den JSON-Export aus.
function maybeBackupHint() {
  try {
    const today = todayStr();
    if (store.isDemo()) return;   // Beispieldaten muss niemand sichern
    if (getBackupHintDay() === today) return;
    if ((alleTickets.length + kunden.length) === 0) return;
    const last = getLastBackup();
    const days = last ? Math.floor((Date.now() - Date.parse(last)) / 864e5) : null;
    if (days != null && days < 14) return;
    setBackupHintDay(today);
    setTimeout(() => toastAction(
      days == null ? 'Tipp: Noch kein Backup erstellt — Datenbestand sichern?' : `Letztes Backup vor ${days} Tagen.`,
      'Jetzt sichern', backupJson), 1500);
  } catch { /* Hinweis ist optional */ }
}

function restoreJson(file) {
  const r = new FileReader();
  r.onload = async () => {
    try {
      const imp = JSON.parse(r.result);
      if (!imp || typeof imp !== 'object' || (!Array.isArray(imp.tickets) && !Array.isArray(imp.kunden))) {
        throw new Error('kein gültiges Backup');
      }
      if (!confirm('Backup einlesen? Der AKTUELLE Datenbestand (Tickets, Kunden, Sprints, Worklogs …) wird überschrieben.')) return;
      await store.importAll(imp);
      store.setDemo(false);   // ab jetzt eigene Daten
      await refresh();
      setLastBackup(new Date().toISOString());   // frisch eingelesen = Stand liegt als Datei vor
      toast('Backup eingelesen.');
    } catch (e) { toast('Datei konnte nicht gelesen werden.'); console.error(e); }
  };
  r.readAsText(file);
}

const csvCell = v => {
  v = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;            // CSV-Formel-Injection entschärfen
  return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
};
function ticketsCsv() {
  const head = ['Nr', 'Typ', 'Titel', 'Status', 'Priorität', 'Zuständig', 'Sprint', 'Kunde', 'Labels', 'Erstellt', 'Aktualisiert'];
  const sprintName = id => (sprints.find(s => s.id === id) || {}).name || '';
  const rows = sortByKey(tickets, projMap).map(t => [
    ticketKey(t, projMap),
    find(TYP, t.typ).label,
    t.titel || '',
    find(STATUS, t.status).label,
    (PRIO[t.prioritaet] || PRIO.mittel).label,
    t.zustaendig || '',
    sprintName(t.sprint_id),
    (kundeMap[t.kunde_id] || {}).kunde || '',
    (t.labels || []).join(', '),
    (t.created_at || '').slice(0, 10),
    (t.updated_at || '').slice(0, 10),
  ]);
  return [head, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n');
}
function exportCsv() {
  download(`tickets-${todayStr()}.csv`, new Blob(['﻿' + ticketsCsv()], { type: 'text/csv;charset=utf-8' }));
  toast('CSV exportiert.');
}

async function load() {
  const [tk, projekte, sp, dump] = await Promise.all([
    store.listTickets(), store.listProjekte(), store.listSprints(), store.exportAll(),
  ]);
  projMap = Object.fromEntries(projekte.map(p => [p.id, p]));
  const tkSorted = sortByKey(tk, projMap);
  alleTickets = tkSorted;
  archivTickets = tkSorted.filter(t => t.archiviert);
  tickets = tkSorted.filter(t => !t.archiviert);   // Arbeitsansichten sehen nur Aktives
  ticketMap = Object.fromEntries(tkSorted.map(t => [t.id, t]));
  sprints = sp;
  transitions = dump.transitions;
  worklogs = dump.worklogs;
  kunden = dump.kunden || [];
  kundeMap = Object.fromEntries(kunden.map(k => [k.id, k]));
  personen = dump.personen || [];
  teams = dump.teams || [];
  teamMap = Object.fromEntries(teams.map(t => [t.id, t]));
  vorlagen = dump.vorlagen || [];
  // „angemeldet als" validieren — fällt auf erste aktive Person zurück, falls leer/gelöscht.
  currentUserId = getCurrentUserId();
  if (!personen.some(p => p.id === currentUserId)) {
    currentUserId = (personen.find(p => p.aktiv !== false) || personen[0] || {}).id || '';
    setCurrentUserId(currentUserId);
  }
}

// Aktuell „angemeldete" Person + Team-Mitgliedschaft (lokaler Auth-Platzhalter).
function currentUser() { return personen.find(p => p.id === currentUserId) || null; }
function isMemberOfTeam(teamId) {
  const u = currentUser();
  return !!(u && Array.isArray(u.teams) && u.teams.includes(teamId));
}
function teamName(id) { const t = teams.find(x => x.id === id); return t ? t.name : ''; }

// Customer-Success-Zugriff: Darf der „angemeldete" Nutzer Kunden(-notizen) sehen?
// CS = Mitglied eines Teams mit Flag `kundenzugriff`. Fail-open, wenn KEIN Team das Flag
// gesetzt hat (sonst sperrt man sich bei un-konfigurierten Daten komplett aus).
// HINWEIS: lokaler UI-Schutz, KEINE harte Sicherheit — echte Durchsetzung erst mit einem Backend.
function csTeams() { return teams.filter(t => t && t.kundenzugriff); }
function currentUserCanSeeKunden() {
  const cs = csTeams();
  if (!cs.length) return true;            // nichts konfiguriert → niemanden aussperren
  const u = currentUser();
  if (!u || !Array.isArray(u.teams)) return false;
  return cs.some(t => u.teams.includes(t.id));
}
// Reiter „Kunden" + Kundennotizen je nach CS-Zugriff ein-/ausblenden (auf Nutzerwechsel aufrufen).
function applyKundenGating() {
  const canSee = currentUserCanSeeKunden();
  const btn = document.querySelector('.nav button[data-view="kunden"]');
  if (btn) btn.style.display = canSee ? '' : 'none';
  setKundenZugriff(canSee);   // kunden.js: Notizen-Spalte der Übersicht + Detailzugriff
  setCurrentUserName((currentUser() || {}).name || '');   // Heute/Termine = nur eigene Kunden
  if (!canSee && view === 'kunden') showView('kundenliste');   // aus gesperrtem View wegnavigieren
}

function fillCurrentUserSelect() {
  const sel = $('currentUser');
  const list = personen.filter(p => p.aktiv !== false);
  sel.innerHTML = (list.length ? '' : '<option value="">— keine Personen —</option>') +
    list.map(p => `<option value="${esc(p.id)}">${esc(p.name) || '(ohne Name)'}</option>`).join('');
  sel.value = currentUserId;
}

// Der (erste) aktive Sprint — Basis fürs Board. null, wenn keiner aktiv ist.
function activeSprint() {
  return sprints.find(s => s.status === 'aktiv') || null;
}

// Datum nur (TT.MM.JJJJ) — leer bei fehlendem Wert.
const fmtD = d => {
  if (!d) return '';
  const x = new Date(d);
  return isNaN(x) ? '' : x.toLocaleDateString('de-DE');
};

async function refresh() {
  await load();
  fillFilters();
  fillCurrentUserSelect();
  applyKundenGating();   // CS-Zugriff nach (evtl.) Nutzer-/Team-Wechsel neu anwenden
  renderDemoBar();
  renderActive();
  rerenderDetailIfOpen();   // offene Kunden-Detailseite aktuell halten (Cross-View-Frische)
}

function wire() {
  // Beispieldaten: Knöpfe in Seitenleiste, Hinweisleiste und im leeren Zustand
  $('demoBtn').addEventListener('click', demoLaden);
  $('leerBtn').addEventListener('click', leerStarten);
  $('demoLeerBtn').addEventListener('click', leerStarten);
  $('demoTicketBtn').addEventListener('click', () => { const t = demoTicket(); if (t) openDetail(t.id); });
  $('demoKundeBtn').addEventListener('click', () => { const k = demoKunde(); if (k) { showView('kunden'); openKundeExtern(k.id); } });
  $('demoZuBtn').addEventListener('click', () => { setDemoBarClosed(true); renderDemoBar(); });
  document.addEventListener('click', e => { if (e.target.closest('.js-demo-laden')) demoLaden(); });

  $('search').addEventListener('input',  e => { filter.q = e.target.value; render(); });
  $('fStatus').addEventListener('change', e => { filter.status = e.target.value; render(); });
  $('fTyp').addEventListener('change',    e => { filter.typ = e.target.value; render(); });
  $('fPrio').addEventListener('change',   e => { filter.prio = e.target.value; render(); });
  $('fZust').addEventListener('change',   e => { filter.zust = e.target.value; render(); });
  $('fLabel').addEventListener('change',  e => { filter.label = e.target.value; render(); });
  $('fKunde').addEventListener('change',  e => { filter.kunde = e.target.value; render(); });
  $('fSprint').addEventListener('change', e => { filter.sprint = e.target.value; render(); });
  $('fFaellig').addEventListener('change', e => { filter.faellig = e.target.value; render(); });

  // Gespeicherte Ansichten
  $('viewSelect').addEventListener('change', e => { if (e.target.value) applyView(e.target.value); });
  $('viewSave').addEventListener('click', saveCurrentView);
  $('viewDelete').addEventListener('click', deleteCurrentView);

  // Bulk-Edit
  $('bulkToggle').addEventListener('click', () => setBulkMode(!bulkMode));
  $('bulkApply').addEventListener('click', bulkApply);
  $('bulkDelete').addEventListener('click', bulkDelete);
  $('bulkArchive').addEventListener('click', bulkArchive);
  $('archivToggle').addEventListener('click', () => {
    archivMode = !archivMode;
    if (bulkMode) setBulkMode(false);
    render();
  });
  $('bulkCancel').addEventListener('click', () => setBulkMode(false));

  $('cards').addEventListener('click', e => {
    const card = e.target.closest('.card, .lrow');
    if (!card) return;
    if (bulkMode) toggleSelect(card.dataset.id);   // im Auswahl-Modus: selektieren statt öffnen
    else openDetail(card.dataset.id);
  });
  // Karten ↔ Liste umschalten (Kompakt-Liste)
  applyTicketLayoutBtns();
  $('ticketLayoutToggle').querySelectorAll('button[data-layout]').forEach(b => b.onclick = () => {
    ticketLayout = b.dataset.layout === 'list' ? 'list' : 'cards';
    setTicketLayout(ticketLayout);
    applyTicketLayoutBtns();
    render();
  });
  // Bento-Dashboard: Ticket-Kachel öffnet Detail, Panel-Kopf führt zur vollen Ansicht
  $('dashboardBody').addEventListener('click', e => {
    const mini = e.target.closest('.bmini');
    if (mini) { openDetail(mini.dataset.id); return; }
    const h = e.target.closest('.bp-h[data-goto]');
    if (h) showView(h.dataset.goto);
  });

  $('board').addEventListener('click', e => {
    const add = e.target.closest('.bcol-add');
    if (add) { openQuickAdd(add); return; }
    const card = e.target.closest('.bcard');
    if (card) openDetail(card.dataset.id);
  });

  $('backlogList').addEventListener('click', e => {
    const row = e.target.closest('.brow');
    if (row) openDetail(row.dataset.id);
  });
  $('boardProj').addEventListener('change', e => { projektFilter = e.target.value; renderBoard(); });
  $('boardTeam').addEventListener('change', e => { boardTeamFilter = e.target.value; renderBoard(); });
  $('boardGroup').addEventListener('change', e => { boardGroup = e.target.value; renderBoard(); });
  $('boardSwim').addEventListener('change', e => { boardSwim = e.target.value; renderBoard(); });
  $('boardBg').addEventListener('change', e => { boardBg = e.target.value; setBoardBg(boardBg); renderBoard(); });
  $('backlogProj').addEventListener('change', e => { projektFilter = e.target.value; renderBacklog(); });
  $('backlogSort').addEventListener('change', e => { backlogSort.key = e.target.value; renderBacklog(); });
  $('backlogDir').addEventListener('click', () => {
    backlogSort.dir = backlogSort.dir === 'asc' ? 'desc' : 'asc';
    $('backlogDir').textContent = backlogSort.dir === 'asc' ? '↑' : '↓';
    renderBacklog();
  });

  // Sprint-Verwaltung
  $('newSprintBtn').addEventListener('click', () => {
    const f = $('sprintForm');
    const show = f.style.display === 'none';
    f.style.display = show ? '' : 'none';
    if (show) $('sprintName').focus();
  });
  $('sprintCancel').addEventListener('click', () => {
    $('sprintForm').style.display = 'none';
    $('sprintName').value = ''; $('sprintStart').value = ''; $('sprintEnde').value = '';
    $('sprintName').classList.remove('invalid');
  });
  $('sprintSave').addEventListener('click', saveNewSprint);
  $('sprintList').addEventListener('change', e => {
    const sel = e.target.closest('.srow-status');
    if (sel) changeSprintStatus(sel.dataset.id, sel.value);
  });
  $('sprintList').addEventListener('click', e => {
    const del = e.target.closest('.srow-del');
    if (del) removeSprint(del.dataset.id);
  });

  document.querySelectorAll('.nav button[data-view]').forEach(b =>
    b.addEventListener('click', () => showView(b.dataset.view)));

  // Kalender
  $('kalPrev').addEventListener('click', () => kalShift(-1));
  $('kalNext').addEventListener('click', () => kalShift(1));
  $('kalToday').addEventListener('click', () => { kalY = new Date().getFullYear(); kalM = new Date().getMonth(); renderKalender(); });
  $('kalGrid').addEventListener('click', e => { const c = e.target.closest('.kalchip'); if (c) openDetail(c.dataset.id); });

  // Command-Palette
  $('cmdkInput').addEventListener('input', e => { cmdkItems = buildCmdk(e.target.value); cmdkSel = 0; renderCmdk(); });
  $('cmdkInput').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); cmdkSel = Math.min(cmdkSel + 1, cmdkItems.length - 1); renderCmdk(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cmdkSel = Math.max(cmdkSel - 1, 0); renderCmdk(); }
    else if (e.key === 'Enter') { e.preventDefault(); runCmdk(cmdkSel); }
  });
  $('cmdkList').addEventListener('click', e => { const it = e.target.closest('.cmdk-item'); if (it && it.dataset.i != null) runCmdk(+it.dataset.i); });
  $('cmdk').addEventListener('click', e => { if (e.target === $('cmdk')) closeCmdk(); });

  // Export / Import / CSV (Sidebar-Foot)
  $('exportBtn').addEventListener('click', backupJson);
  $('csvBtn').addEventListener('click', exportCsv);
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', e => { const f = e.target.files[0]; if (f) restoreJson(f); e.target.value = ''; });

  $('newTicketBtn').addEventListener('click', () => openNew());
  $('managePeopleBtn').addEventListener('click', openPerModal);
  $('perClose').addEventListener('click', closePerModal);
  $('perDone').addEventListener('click', closePerModal);
  $('perov').addEventListener('click', e => { if (e.target === $('perov')) closePerModal(); });
  $('perf_add').addEventListener('click', addPerson);
  $('perList').addEventListener('click', e => {
    const s = e.target.closest('.per-save'); if (s) return savePersonRow(s.dataset.id);
    const d = e.target.closest('.per-del'); if (d) return deletePersonRow(d.dataset.id);
  });
  $('manageVorlagenBtn').addEventListener('click', openVorlagenModal);
  $('vorlClose').addEventListener('click', closeVorlagenModal);
  $('vorlDone').addEventListener('click', closeVorlagenModal);
  $('vorlov').addEventListener('click', e => { if (e.target === $('vorlov')) closeVorlagenModal(); });
  $('vorlList').addEventListener('click', e => {
    const u = e.target.closest('.vorl-use'); if (u) return createFromVorlage(u.dataset.id);
    const d = e.target.closest('.vorl-del'); if (d) return deleteVorlageRow(d.dataset.id);
  });
  $('mTemplate').addEventListener('click', saveAsVorlage);
  $('manageTeamsBtn').addEventListener('click', openTeamModal);
  $('teamClose').addEventListener('click', closeTeamModal);
  $('teamDone').addEventListener('click', closeTeamModal);
  $('teamov').addEventListener('click', e => { if (e.target === $('teamov')) closeTeamModal(); });
  $('teamf_add').addEventListener('click', addTeam);
  $('teamList').addEventListener('click', e => {
    const s = e.target.closest('.team-save'); if (s) return saveTeamRow(s.dataset.id);
    const d = e.target.closest('.team-del'); if (d) return deleteTeamRow(d.dataset.id);
  });
  $('currentUser').addEventListener('change', e => { currentUserId = e.target.value; setCurrentUserId(currentUserId); refresh(); });
  $('manageProjBtn').addEventListener('click', openProjModal);
  $('pClose').addEventListener('click', closeProjModal);
  $('pDone').addEventListener('click', closeProjModal);
  $('pov').addEventListener('click', e => { if (e.target === $('pov')) closeProjModal(); });
  $('pf_add').addEventListener('click', addProject);
  $('projList').addEventListener('click', e => {
    const b = e.target.closest('.proj-save');
    if (b) saveProjectRow(b.dataset.id);
  });
  $('mDelete').addEventListener('click', deleteCurrentTicket);
  $('mArchive').addEventListener('click', toggleArchiveCurrent);
  $('f_team').addEventListener('change', () => {
    fillKategorie($('f_team').value, '');   // anderes Team → andere Bereiche, Kategorie zurücksetzen
    applyTicketMask();
  });
  $('f_kunde').addEventListener('change', e => renderKundeMini(e.target.value));
  $('addBlockerBtn').addEventListener('click', addBlocker);
  $('blockerChips').addEventListener('click', e => { const d = e.target.closest('.bl-del'); if (d) removeBlocker(d.dataset.id); });
  $('f_status').addEventListener('change', e => changeStatus(e.target.value));
  $('mSave').addEventListener('click', saveDetail);
  $('addKommentarBtn').addEventListener('click', addComment);
  $('addWorklogBtn').addEventListener('click', addWorklogEntry);
  $('addFotoBtn').addEventListener('click', () => $('f_fotos').click());
  $('f_fotos').addEventListener('change', e => { addFotos([...e.target.files]); e.target.value = ''; });
  $('fotosGrid').addEventListener('click', e => {
    const del = e.target.closest('.foto-del'); if (del) return deleteFoto(del.dataset.id);
    const thumb = e.target.closest('.foto-thumb'); if (thumb) return openLightbox(thumb.dataset.id);
  });
  $('fotoLightbox').addEventListener('click', closeLightbox);
  // Datei-Anhänge (Download-Link funktioniert nativ über <a download>)
  $('addAnhBtn').addEventListener('click', () => $('f_anh').click());
  $('f_anh').addEventListener('change', e => { addAnhaenge([...e.target.files]); e.target.value = ''; });
  $('anhList').addEventListener('click', e => { const del = e.target.closest('.anh-del'); if (del) deleteAnhang(del.dataset.id); });
  $('f_beschreibung').addEventListener('input', updateDescPreview);
  $('addCheckBtn').addEventListener('click', addCheckItem);
  $('f_checkitem').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCheckItem(); } });
  $('checklisteListe').addEventListener('change', e => { const c = e.target.closest('.ck-toggle'); if (c) toggleCheckItem(c.dataset.id); });
  $('checklisteListe').addEventListener('click', e => { const d = e.target.closest('.ck-del'); if (d) deleteCheckItem(d.dataset.id); });
  $('mClose').addEventListener('click', closeDetail);
  $('mCancel').addEventListener('click', closeDetail);
  $('ov').addEventListener('click', e => { if (e.target === $('ov')) closeDetail(); });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openCmdk(); return; }
    if (e.key !== 'Escape') return;
    if ($('cmdk').classList.contains('show')) { closeCmdk(); return; }
    if ($('fotoLightbox').classList.contains('show')) { closeLightbox(); return; }
    if ($('ov').classList.contains('show')) closeDetail();
    else if ($('pov').classList.contains('show')) closeProjModal();
    else if ($('perov').classList.contains('show')) closePerModal();
    else if ($('teamov').classList.contains('show')) closeTeamModal();
    else if ($('vorlov').classList.contains('show')) closeVorlagenModal();
  });
}

async function init() {
  initThemes();
  // Robustheit: Ein Fehler beim Laden/Teil-Init darf NICHT die Klick-Verdrahtung (wire())
  // verhindern — sonst ist die ganze App „tot" (nichts anklickbar). Daher gekapselt.
  try {
    await load();
    await initKunden();   // Kunden-Modul: Filter-Optionen + Events einmalig verdrahten
    setTicketOpener(openDetail);   // Kunde-Seite kann Ticket-Detail öffnen
    setUndoRunner(withUndo);       // Kunden-Löschen bekommt denselben Rückgängig-Toast
    setTicketCreator(kundeId => openNew({ kunde_id: kundeId }));   // Schnell-Ticket beim Kunden
    fillFilters();
    fillZustaendigList();   // Zuständig-Vorschläge auch für Bulk-Feld ab Start verfügbar
    fillCurrentUserSelect();
    if (store.isDemo() && !hasViews()) demoAnsichten(true);   // allererster Start
    fillViewSelect('');
    renderDemoBar();
    applyA11yLabels();
    maybeBackupHint();
  } catch (e) {
    console.error('Init teilweise fehlgeschlagen — App bleibt bedienbar:', e);
    try { toast('Initialisierung unvollständig — bitte Seite neu laden (Strg+F5).'); } catch {}
  }
  wire();   // IMMER verdrahten → App bleibt in jedem Fall bedienbar
  try { applyKundenGating(); } catch (e) { console.error(e); }   // CS-Reiter/-Notizen je nach Nutzer
  // Start-Ansicht aus dem Hash (Deep-Link/Lesezeichen), sonst Tickets.
  try {
    const h = decodeURIComponent(location.hash.slice(1));
    showView(HASH_VIEWS.includes(h) ? h : 'tickets');
    if (h.startsWith('ticket/') || h.startsWith('kunde/')) await applyHash(h);
  } catch (e) { console.error(e); }
  window.addEventListener('hashchange', () => { applyHash(decodeURIComponent(location.hash.slice(1))).catch(console.error); });
}

init();
