// UI: Rendering und Events. Kennt NUR die Store-Fassade — nie direkt localStorage/Supabase.
import * as store from './store/index.js';
import { COLS, STATUS, SW, PROG, PRIO, find } from './schema.js';

// Lokale Arbeitskopie der Kundenliste; via refresh() aus dem Store befüllt.
let kunden = [];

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

// --- Navigation ---
document.querySelectorAll('.nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.nav button').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  const v = b.dataset.view;
  $('view-kunden').style.display = v === 'kunden' ? '' : 'none';
  $('view-termine').style.display = v === 'termine' ? '' : 'none';
  if (v === 'termine') renderTermine();
});

// --- Statistik-Leiste ---
function renderStats() {
  const aktiv = kunden.filter(x => ['onboarding', 'umsetzung', 'test'].includes(x.status)).length;
  const live = kunden.filter(x => x.status === 'live').length;
  const fehler = kunden.filter(x => x.sw === 'fehler').length;
  const t = today();
  const term = kunden.filter(x => x.naechster && x.naechster >= t).length;
  const s = [['Kunden', kunden.length], ['Aktiv', aktiv], ['Live', live], ['SW-Fehler', fehler], ['Offene Termine', term]];
  $('stats').innerHTML = s.map(([l, n]) => `<div class="stat"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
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

// --- Tabelle ---
function renderTable() {
  $('thead').innerHTML = '<tr>' + COLS.map(c => `<th class="${c.s || ''}" data-k="${c.k}">${c.l}</th>`).join('') + '</tr>';

  const rows = kunden.slice().sort((a, b) => (parseInt(a.nr) || 0) - (parseInt(b.nr) || 0));
  const tbody = $('tbody');

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="${COLS.length}"><div class="empty"><div class="big">Noch keine Kunden</div><div>Lege deinen ersten Kunden an.</div></div></td></tr>`;
    return;
  }

  const t = today();
  tbody.innerHTML = rows.map(k => '<tr data-id="' + k.id + '">' + COLS.map(c => {
    const v = k[c.k];
    if (c.pill) return `<td class="${c.s || ''}">${pill(c.pill, v)}</td>`;
    if (c.prio) return `<td class="${c.s || ''}">${prioPill(v)}</td>`;
    if (c.date) {
      const over = c.dead && v && v < t && k.status !== 'live';
      return `<td class="date ${over ? 'over' : ''} ${c.s || ''}">${fmtD(v)}</td>`;
    }
    const cls = [c.cls, c.s, c.trunc ? 'trunc' : ''].filter(Boolean).join(' ');
    return `<td class="${cls}" ${c.trunc ? `title="${esc(v)}"` : ''}>${esc(v) || '<span style="color:#bbb">–</span>'}</td>`;
  }).join('') + '</tr>').join('');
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
}

// --- Daten laden & alles neu rendern ---
async function refresh() {
  kunden = await store.listKunden();
  renderStats();
  renderTable();
  if ($('view-termine').style.display !== 'none') renderTermine();
}

refresh();
