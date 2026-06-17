// app.js — Gerüst-Boot (Meilenstein 0).
//
// Zweck dieses minimalen Standes: beweisen, dass das Datenmodell (schema.js) und
// das wiederverwendbare Theme-System laden und die Sets korrekt durchreichen.
// Die echten Views (Ticket-Liste/Detail, Kanban-Board, Backlog/Sprints, Reports)
// folgen ab Meilenstein 2; der Store wird in Meilenstein 1 auf Tickets umgestellt.
// Bewusst KEIN Store-Import hier — bis M1 gibt es noch keine Ticket-Daten.

import { STATUS, PRIO, TYP } from './schema.js';
import { initThemes } from './theme.js';

// Eine Pill im Look der App (styles.css .pill), eingefärbt aus dem jeweiligen Set.
function pill(label, soft, color) {
  return `<span class="pill" style="background:${soft};color:${color}">${label}</span>`;
}

function row(pills) {
  return `<div style="display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 18px">${pills}</div>`;
}

// Macht sichtbar, dass die Sets aus schema.js geladen wurden (Gate M0.2).
function renderScaffold() {
  const host = document.getElementById('scaffold');
  if (!host) return;

  const status = STATUS.map(s => pill(s.label, s.soft, s.color)).join('');
  const typen  = TYP.map(t => pill(`${t.icon} ${t.label}`, t.soft, t.color)).join('');
  const prios  = Object.values(PRIO)
    .sort((a, b) => a.rank - b.rank)
    .map(p => pill(p.label, p.soft, p.color))
    .join('');

  host.innerHTML =
    `<div class="sect">Status-Workflow</div>${row(status)}` +
    `<div class="sect">Ticket-Typen</div>${row(typen)}` +
    `<div class="sect">Prioritäten</div>${row(prios)}`;
}

initThemes();
renderScaffold();
