// app.js — UI. Kennt NUR die Store-Fassade (nie direkt localStorage).
// Meilenstein 2.1: Ticket-Liste als Karten mit Suche + Status/Zuständig/Label-Filter.
// Detail/Bearbeiten (M2.2) und Statuswechsel (M2.3) folgen.

import * as store from './store/index.js';
import { STATUS, PRIO, TYP, find } from './schema.js';
import { filterTickets, sortByKey, ticketKey } from './ticketfilter.js';
import { initThemes } from './theme.js';

const $ = id => document.getElementById(id);

// Escaped JEDEN Freitext vor innerHTML (XSS-Schutz, Lesson „nutzereingaben-vor-innerhtml-escapen").
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let tickets = [];                 // alle Tickets (normalisiert, sortiert)
let projMap = {};                 // projekt_id -> Projekt
const filter = { q: '', status: '', zust: '', label: '' };

function pill(label, soft, color) {
  return `<span class="pill" style="background:${soft};color:${color}">${esc(label)}</span>`;
}

function cardHtml(t) {
  const st = find(STATUS, t.status);
  const ty = find(TYP, t.typ);
  const pr = PRIO[t.prioritaet] || PRIO.mittel;
  const labels = (t.labels || []).length
    ? t.labels.map(l => `<span class="ltag">${esc(l)}</span>`).join(' ')
    : '<span class="cv" style="color:var(--ink-soft)">—</span>';

  return `<div class="card" data-id="${esc(t.id)}">
    <div class="crow1">
      <span class="pill" style="background:${ty.soft};color:${ty.color}">${esc(ty.icon)} ${esc(ty.label)}</span>
      <span class="cv mono">${esc(ticketKey(t, projMap))}</span>
      <span class="pill" style="background:${st.soft};color:${st.color}">${esc(st.label)}</span>
    </div>
    <div class="cname">${t.titel ? esc(t.titel) : '<span style="color:var(--ink-soft)">(ohne Titel)</span>'}</div>
    <div class="csub">${t.beschreibung ? esc(t.beschreibung) : '—'}</div>
    <div class="cfacts">
      <div><div class="cl">Priorität</div><div class="cv">${pill(pr.label, pr.soft, pr.color)}</div></div>
      <div><div class="cl">Zuständig</div><div class="cv">${t.zustaendig ? esc(t.zustaendig) : '—'}</div></div>
      <div class="cfull"><div class="cl">Labels</div><div class="cv" style="display:flex;gap:6px;flex-wrap:wrap">${labels}</div></div>
    </div>
  </div>`;
}

function render() {
  const shown = sortByKey(filterTickets(tickets, projMap, filter), projMap);
  const host = $('cards');

  if (!tickets.length) {
    host.innerHTML = '<div class="empty"><div class="big">Noch keine Tickets</div>Lege ein Ticket an, um zu starten.</div>';
  } else if (!shown.length) {
    host.innerHTML = '<div class="empty"><div class="big">Keine Treffer</div>Kein Ticket passt zu Suche &amp; Filter.</div>';
  } else {
    host.innerHTML = shown.map(cardHtml).join('');
  }

  $('ticketSub').textContent = shown.length === tickets.length
    ? `${tickets.length} ${tickets.length === 1 ? 'Ticket' : 'Tickets'}`
    : `${shown.length} von ${tickets.length} Tickets`;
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
}

function wire() {
  $('search').addEventListener('input',  e => { filter.q = e.target.value; render(); });
  $('fStatus').addEventListener('change', e => { filter.status = e.target.value; render(); });
  $('fZust').addEventListener('change',   e => { filter.zust = e.target.value; render(); });
  $('fLabel').addEventListener('change',  e => { filter.label = e.target.value; render(); });
}

async function init() {
  initThemes();
  const [tk, projekte] = await Promise.all([store.listTickets(), store.listProjekte()]);
  projMap = Object.fromEntries(projekte.map(p => [p.id, p]));
  tickets = sortByKey(tk, projMap);
  fillFilters();
  wire();
  render();
}

init();
