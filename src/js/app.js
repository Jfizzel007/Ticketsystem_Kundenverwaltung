// UI: Rendering und Events. Kennt NUR die Store-Fassade — nie direkt localStorage/Supabase.
import * as store from './store/index.js';
import { COLS, FIELDS, DEFAULTS, STATUS, SW, PROG, PRIO, find } from './schema.js';
import { initThemes } from './theme.js';

// Farb-Theme früh setzen und Wähler rendern.
initThemes();

// Sidebar ein-/ausklappen (UI-Präferenz, eigener localStorage-Key — keine Kundendaten).
const SIDEBAR_KEY = 'werkbank_sidebar';
function applySidebar(collapsed) {
  document.getElementById('app').classList.toggle('collapsed', collapsed);
  localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
}
applySidebar(localStorage.getItem(SIDEBAR_KEY) === '1');
document.getElementById('collapseBtn').onclick = () =>
  applySidebar(!document.getElementById('app').classList.contains('collapsed'));

// Lokale Arbeitskopie der Kundenliste; via refresh() aus dem Store befüllt.
let kunden = [];

// Felder, die in der aufklappbaren Detailzeile voll lesbar gezeigt werden.
const LONG_FIELDS = ['notizen', 'userstory', 'lagerort'];
// IDs der aktuell aufgeklappten Zeilen (bleibt über Re-Render erhalten).
const expanded = new Set();

// Ausgeblendete Spalten (UI-Präferenz, eigener Key). NR/Kunde nie ausblendbar.
// Standardmäßig nur Kernspalten sichtbar -> aufgeräumte Übersicht statt 17-Spalten-
// "Excel". Die übrigen Felder bleiben per "Spalten" zuschaltbar und im Detail-Panel
// voll sichtbar. Greift nur beim ersten Start; eine eigene Spalten-Wahl bleibt erhalten.
const COL_KEY = 'werkbank_cols';
const DEFAULT_HIDDEN = ['ap', 'kanal', 'letzter', 'importer', 'bpmn', 'lagerort', 'erp', 'land', 'notizen', 'userstory'];
let hiddenCols;
const savedCols = localStorage.getItem(COL_KEY);
if (savedCols === null) {
  hiddenCols = new Set(DEFAULT_HIDDEN);
} else {
  hiddenCols = new Set();
  try { const a = JSON.parse(savedCols); if (Array.isArray(a)) hiddenCols = new Set(a); } catch {}
}
hiddenCols.delete('nr'); hiddenCols.delete('kunde');
const visibleCols = () => COLS.filter(c => !hiddenCols.has(c.k));

// --- Hilfen ---
const $ = id => document.getElementById(id);
function esc(s) {
  return (s == null ? '' : String(s)).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function fmtD(d) {
  if (!d) return '';
  const [y, m, dd] = d.split('-');
  return `${dd}.${m}.${y.slice(2)}`;
}
const today = () => new Date().toISOString().slice(0, 10);
function toast(m) {
  const t = $('toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2200);
}

// --- Navigation ---
document.querySelectorAll('.nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.nav button').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  const v = b.dataset.view;
  $('view-kunden').style.display = v === 'kunden' ? '' : 'none';
  $('view-termine').style.display = v === 'termine' ? '' : 'none';
  if (v === 'termine') renderTermine();
});

// --- Suche & Filter: bei Eingabe Tabelle neu rendern ---
['search', 'fStatus', 'fVer', 'fLand'].forEach(id => $(id).addEventListener('input', renderTable));

// --- Statistik-Leiste ---
function renderStats() {
  const aktiv = kunden.filter(x => ['onboarding', 'umsetzung', 'test'].includes(x.status)).length;
  const live = kunden.filter(x => x.status === 'live').length;
  const fehler = kunden.filter(x => x.sw === 'fehler').length;
  const t = today();
  const term = kunden.filter(x => x.naechster && x.naechster >= t).length;
  const s = [
    ['Kunden', kunden.length, 'var(--accent)'],
    ['Aktiv', aktiv, 'var(--amber)'],
    ['Live', live, 'var(--green)'],
    ['SW-Fehler', fehler, fehler > 0 ? 'var(--red)' : 'var(--green)'],
    ['Offene Termine', term, 'var(--blue)'],
  ];
  $('stats').innerHTML = s.map(([l, n, c]) => `<div class="stat" style="--stat-accent:${c}"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
}

// --- Pills ---
function pill(arr, id) {
  const o = find(arr, id);
  return `<span class="pill" style="background:${o.soft};color:${o.color}"><span class="pd" style="background:${o.color}"></span>${o.label}</span>`;
}
function prioPill(id) {
  const o = PRIO[id] || PRIO.mittel;
  return `<span class="pill" style="background:${o.soft};color:${o.color}">${o.label}</span>`;
}

// --- Filter dynamisch (Verantwortliche / Länder aus den Daten) ---
function refreshFilters() {
  const vers = [...new Set(kunden.map(k => k.verantwortlich).filter(Boolean))].sort();
  const lands = [...new Set(kunden.map(k => k.land).filter(Boolean))].sort();
  const fv = $('fVer'), fl = $('fLand');
  const keepV = fv.value, keepL = fl.value;
  fv.innerHTML = '<option value="">Alle Verantwortlichen</option>' + vers.map(v => `<option>${esc(v)}</option>`).join('');
  fl.innerHTML = '<option value="">Alle Länder</option>' + lands.map(v => `<option>${esc(v)}</option>`).join('');
  fv.value = keepV; fl.value = keepL;
}

// Status-Filter einmalig aus dem Schema befüllen.
$('fStatus').innerHTML = '<option value="">Alle Status</option>' + STATUS.map(s => `<option value="${s.id}">${s.label}</option>`).join('');

// --- Sortierung ---
let sortKey = 'nr', sortDir = 1;
function sortRows(rows) {
  return rows.sort((a, b) => {
    let x = a[sortKey] ?? '', y = b[sortKey] ?? '';
    if (sortKey === 'nr') { x = parseInt(x) || 0; y = parseInt(y) || 0; return (x - y) * sortDir; }
    if (sortKey === 'prio') { return ((PRIO[a.prio]?.rank ?? 9) - (PRIO[b.prio]?.rank ?? 9)) * sortDir; }
    return String(x).localeCompare(String(y), 'de') * sortDir;
  });
}

// --- Tabelle ---
function renderTable() {
  refreshFilters();
  const cols = visibleCols();
  $('thead').innerHTML = '<tr>' + cols.map(c => `<th class="${c.s || ''}" data-k="${c.k}">${c.l}<span class="ar">${sortKey === c.k ? (sortDir > 0 ? '▲' : '▼') : '↕'}</span></th>`).join('') + '</tr>';
  $('thead').querySelectorAll('th').forEach(th => th.onclick = () => {
    const k = th.dataset.k;
    if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = 1; }
    renderTable();
  });

  const q = $('search').value.trim().toLowerCase();
  const fs = $('fStatus').value, fv = $('fVer').value, fl = $('fLand').value;
  let rows = kunden.filter(k => {
    if (fs && k.status !== fs) return false;
    if (fv && k.verantwortlich !== fv) return false;
    if (fl && k.land !== fl) return false;
    if (!q) return true;
    return Object.values(k).join(' ').toLowerCase().includes(q);
  });
  sortRows(rows);

  const tbody = $('tbody');
  if (!rows.length) {
    const leer = !kunden.length;
    tbody.innerHTML = `<tr><td colspan="${cols.length}"><div class="empty"><div class="big">${leer ? 'Noch keine Kunden' : 'Keine Treffer'}</div><div>${leer ? 'Lege deinen ersten Kunden an.' : 'Filter anpassen.'}</div></div></td></tr>`;
    return;
  }

  const t = today();
  tbody.innerHTML = rows.map(k => {
    const hasLong = LONG_FIELDS.some(f => k[f]);
    const open = expanded.has(k.id);
    const tr = '<tr data-id="' + k.id + '">' + cols.map(c => {
      const v = k[c.k];
      if (c.k === 'nr') {
        const arrow = hasLong
          ? `<button class="exp ${open ? 'open' : ''}" data-exp="${k.id}" title="Details ein-/ausklappen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="9 6 15 12 9 18"/></svg></button>`
          : '<span class="exp ph"></span>';
        return `<td class="nr ${c.s || ''}"><span class="nrwrap">${arrow}${esc(v)}</span></td>`;
      }
      if (c.pill) return `<td class="${c.s || ''}">${pill(c.pill, v)}</td>`;
      if (c.prio) return `<td class="${c.s || ''}">${prioPill(v)}</td>`;
      if (c.date) {
        const over = c.dead && v && v < t && k.status !== 'live';
        return `<td class="date ${over ? 'over' : ''} ${c.s || ''}">${fmtD(v)}</td>`;
      }
      const cls = [c.cls, c.s, c.trunc ? 'trunc' : ''].filter(Boolean).join(' ');
      return `<td class="${cls}" ${c.trunc ? `title="${esc(v)}"` : ''}>${esc(v) || '<span style="color:var(--muted)">–</span>'}</td>`;
    }).join('') + '</tr>';
    if (!open || !hasLong) return tr;
    const detail = LONG_FIELDS.filter(f => k[f]).map(f => {
      const label = COLS.find(c => c.k === f).l;
      return `<div class="dfield"><div class="dlabel">${label}</div><div class="dval">${esc(k[f])}</div></div>`;
    }).join('');
    return tr + `<tr class="detail" data-detail="${k.id}"><td colspan="${cols.length}"><div class="detail-box">${detail}</div></td></tr>`;
  }).join('');

  // Klick auf Zeile öffnet Modal; Klick auf den Pfeil klappt nur Details auf.
  tbody.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => openModal(tr.dataset.id));
  tbody.querySelectorAll('.exp[data-exp]').forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    const id = btn.dataset.exp;
    if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
    renderTable();
  });
}

// --- Termine ---
function renderTermine() {
  const t = today();
  const list = kunden.filter(k => k.naechster).sort((a, b) => a.naechster.localeCompare(b.naechster));
  const el = $('termList');
  if (!list.length) {
    el.innerHTML = `<div class="empty"><div class="big">Keine Termine</div><div>Trag bei einem Kunden „Nächster Termin" ein.</div></div>`;
    return;
  }
  const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  el.innerHTML = list.map(k => {
    const [, m, d] = k.naechster.split('-');
    const over = k.naechster < t && k.status !== 'live';
    return `<div class="trow ${over ? 'over' : ''}" data-id="${k.id}">
      <div class="dt ${over ? 'over' : ''}"><div class="d">${d}</div><div class="m">${MON[+m - 1]}</div></div>
      <div class="bd"><div class="ti">${esc(k.kunde || '—')}${over ? ' · überfällig' : ''}</div>
      <div class="in">${esc(find(STATUS, k.status).label)}${k.verantwortlich ? ' · ' + esc(k.verantwortlich) : ''}${k.userstory ? ' · ' + esc(k.userstory) : ''}</div></div>
    </div>`;
  }).join('');
  el.querySelectorAll('.trow').forEach(r => r.onclick = () => openModal(r.dataset.id));
}

// --- Detailmaske (Modal) ---
const F = id => $('f_' + id);

// Status-Selects aus dem Schema befüllen (Prio steht statisch im HTML).
function fillSelect(el, arr, sel) {
  el.innerHTML = arr.map(o => `<option value="${o.id}">${o.label}</option>`).join('');
  if (sel) el.value = sel;
}
fillSelect(F('status'), STATUS, DEFAULTS.status);
fillSelect(F('sw'), SW, DEFAULTS.sw);
fillSelect(F('importer'), PROG, DEFAULTS.importer);
fillSelect(F('bpmn'), PROG, DEFAULTS.bpmn);

// NR-Vorschlag fürs Anlegen (der Store zählt beim Speichern verbindlich hoch).
function nextNr() {
  return kunden.reduce((m, k) => Math.max(m, parseInt(k.nr) || 0), 0) + 1;
}

function openModal(id) {
  const k = id ? kunden.find(x => x.id === id) : null;
  $('mTitle').textContent = k ? 'Kunde bearbeiten' : 'Neuer Kunde';
  F('id').value = k ? k.id : '';
  FIELDS.forEach(f => {
    const def = DEFAULTS[f] ?? '';
    F(f).value = k ? (k[f] ?? def) : (f === 'nr' ? nextNr() : def);
    F(f).classList.remove('invalid');
  });
  F('delete').style.visibility = k ? 'visible' : 'hidden';
  $('ov').classList.add('show');
  setTimeout(() => F('kunde').focus(), 50);
}

$('addBtn').onclick = () => openModal(null);

function markInvalid(field) {
  const el = F(field);
  el.classList.add('invalid');
  el.addEventListener('input', () => el.classList.remove('invalid'), { once: true });
}

$('f_save').onclick = async () => {
  const id = F('id').value;
  const o = id ? { id } : {};
  FIELDS.forEach(f => { o[f] = F(f).value.trim ? F(f).value.trim() : F(f).value; });

  // Validierung: Pflichtfeld + Datums-Plausibilität.
  if (!o.kunde) {
    markInvalid('kunde');
    F('kunde').focus();
    toast('Bitte einen Kundennamen angeben');
    return;
  }
  if (o.letzter && o.naechster && o.naechster < o.letzter) {
    markInvalid('letzter');
    markInvalid('naechster');
    toast('„Nächster Termin" darf nicht vor „Letzter Kontakt" liegen');
    return;
  }

  await store.saveKunde(o);
  $('ov').classList.remove('show');
  await refresh();
  toast(id ? 'Gespeichert' : 'Kunde angelegt');
};

$('f_delete').onclick = async () => {
  const id = F('id').value;
  if (!confirm('Diesen Kunden wirklich löschen?')) return;
  await store.deleteKunde(id);
  $('ov').classList.remove('show');
  await refresh();
  toast('Gelöscht');
};

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $('ov').classList.remove('show'));
$('ov').addEventListener('click', e => { if (e.target === $('ov')) $('ov').classList.remove('show'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('ov').classList.remove('show'); });

// --- Export / Import (über die Store-Fassade) ---
function download(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// JSON-Backup: kompletter Datenbestand aus dem Store.
$('exportBtn').onclick = async () => {
  const data = await store.exportAll();
  download('werkbank-backup-' + today() + '.json', new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  toast('Backup heruntergeladen');
};

// JSON-Restore: Datei einlesen, über den Store importieren.
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = async () => {
    try {
      const imp = JSON.parse(r.result);
      if (!imp || !Array.isArray(imp.kunden)) throw new Error('kein gültiges Backup');
      if (!confirm('Backup einlesen? Aktuelle Daten werden überschrieben.')) return;
      await store.importAll(imp);
      await refresh();
      toast('Backup eingelesen');
    } catch {
      toast('Datei konnte nicht gelesen werden');
    }
  };
  r.readAsText(file);
  e.target.value = '';
};

// CSV-Export (Excel-kompatibel: Semikolon + UTF-8-BOM). Pill-Werte als Labels.
$('csvBtn').onclick = async () => {
  const { kunden: rows } = await store.exportAll();
  const head = COLS.map(c => c.l);
  const lines = [head.join(';')];
  rows.slice().sort((a, b) => (parseInt(a.nr) || 0) - (parseInt(b.nr) || 0)).forEach(k => {
    const row = COLS.map(c => {
      let v = k[c.k] ?? '';
      if (c.pill) v = find(c.pill, k[c.k]).label;
      if (c.prio) v = (PRIO[k.prio] || PRIO.mittel).label;
      v = String(v);
      if (/[";\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
      return v;
    });
    lines.push(row.join(';'));
  });
  download('kunden-' + today() + '.csv', new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  toast('CSV exportiert');
};

// --- Dichte-Umschalter (kompakt/komfortabel; UI-Präferenz, eigener Key) ---
const DENSITY_KEY = 'werkbank_density';
function applyDensity(dense) {
  $('app').classList.toggle('dense', dense);
  $('densityBtn').classList.toggle('on', dense);
  localStorage.setItem(DENSITY_KEY, dense ? '1' : '0');
}
applyDensity(localStorage.getItem(DENSITY_KEY) === '1');
$('densityBtn').onclick = () => applyDensity(!$('app').classList.contains('dense'));

// --- Spalten ein-/ausblenden (Popover mit Checkboxen) ---
function renderColMenu() {
  $('colPop').innerHTML = COLS.map(c => {
    const fixed = c.k === 'nr' || c.k === 'kunde';
    const checked = !hiddenCols.has(c.k);
    return `<label class="colitem ${fixed ? 'fixed' : ''}"><input type="checkbox" data-col="${c.k}" ${checked ? 'checked' : ''} ${fixed ? 'disabled' : ''}>${c.l}</label>`;
  }).join('');
  $('colPop').querySelectorAll('input[data-col]').forEach(cb => cb.onchange = () => {
    if (cb.checked) hiddenCols.delete(cb.dataset.col); else hiddenCols.add(cb.dataset.col);
    localStorage.setItem(COL_KEY, JSON.stringify([...hiddenCols]));
    renderTable();
  });
}
renderColMenu();
$('colBtn').onclick = () => { $('colPop').hidden = !$('colPop').hidden; };
document.addEventListener('click', e => { if (!e.target.closest('.colmenu')) $('colPop').hidden = true; });

// --- Daten laden & alles neu rendern ---
async function refresh() {
  kunden = await store.listKunden();
  renderStats();
  renderTable();
  if ($('view-termine').style.display !== 'none') renderTermine();
}

refresh();
