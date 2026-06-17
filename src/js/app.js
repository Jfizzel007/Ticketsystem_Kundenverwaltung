// app.js — Gerüst-Boot (Meilenstein 0).
//
// Zweck dieses minimalen Standes: beweisen, dass das Datenmodell (schema.js) und
// das wiederverwendbare Theme-System laden und die Sets korrekt durchreichen.
// Die echten Views (Ticket-Liste/Detail, Kanban-Board, Backlog/Sprints, Reports)
// folgen ab Meilenstein 2; der Store wird in Meilenstein 1 auf Tickets umgestellt.
// Bewusst KEIN Store-Import hier — bis M1 gibt es noch keine Ticket-Daten.

import * as store from './store/index.js';
import { STATUS, PRIO, TYP, find } from './schema.js';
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

// Liest die (Demo-)Daten über die Store-Fassade und zeigt sie als kompakte Liste.
// Bewusst minimal & read-only — die echte Ticket-Liste/Filter kommt in M2.1; dies
// macht „frischer Start zeigt Demo" sichtbar und prüft die Store-Anbindung im Browser.
async function renderDemo() {
  const host = document.getElementById('demo');
  if (!host) return;

  const [projekte, tickets, dump] = await Promise.all([
    store.listProjekte(), store.listTickets(), store.exportAll(),
  ]);

  if (!tickets.length) {
    host.innerHTML = '<div class="sect">Bestand</div><div class="sub">Noch keine Tickets.</div>';
    return;
  }

  const proj = projekte[0];
  const sprint = dump.sprints[0];
  const stunden = (dump.worklogs.reduce((s, w) => s + (w.sekunden || 0), 0) / 3600).toFixed(1);

  const rows = tickets.map(t => {
    const s = find(STATUS, t.status);
    const ty = find(TYP, t.typ);
    return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid var(--line,transparent)">
      <span style="color:${ty.color}" title="${ty.label}">${ty.icon}</span>
      <span style="font-weight:600;min-width:54px">${proj.key}-${t.nr}</span>
      <span style="flex:1">${t.titel}</span>
      ${pill(s.label, s.soft, s.color)}
    </div>`;
  }).join('');

  host.innerHTML =
    `<div class="sect">Demo-Bestand — ${proj.name}</div>` +
    `<div class="sub">${tickets.length} Tickets · Sprint „${sprint ? sprint.name : '–'}" · ` +
    `${dump.transitions.length} Status-Übergänge · ${stunden} h gebucht</div>` +
    `<div style="margin-top:10px">${rows}</div>`;
}

initThemes();
renderScaffold();
renderDemo();
